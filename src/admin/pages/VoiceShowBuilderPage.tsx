/**
 * VoiceShowBuilderPage — конструктор сессий «Шоу Голос» в админ-панели.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { api } from '../../shared/utils/api';
import {
  VoiceSession,
  VoiceSessionConfig,
  VoicePerformance,
  VoiceGameState,
} from '../../shared/types/voice';
import VoiceTrackPickerModal, {
  VoiceTrackItem,
} from '../components/Voice/VoiceTrackPickerModal';


const DEFAULT_CONFIG: VoiceSessionConfig = {
  ai_weight: 1.0,
  jury_weight: 1.0,
  max_jury_score: 10,
  enable_live_mic: true,
  show_lyrics: true,
  backing_mode: 'minus',
};

export default function VoiceShowBuilderPage() {
  const [sessions, setSessions] = useState<VoiceSession[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [currentSession, setCurrentSession] = useState<VoiceSession | null>(null);
  const [tracks, setTracks] = useState<VoiceTrackItem[]>([]);
  const [isTrackPickerOpen, setIsTrackPickerOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Поля редактирования сессии
  const [name, setName] = useState('');
  const [juryPin, setJuryPin] = useState('');
  const [juryCount, setJuryCount] = useState(3);
  const [config, setConfig] = useState<VoiceSessionConfig>(DEFAULT_CONFIG);

  // Форма добавления участника
  const [newParticipant, setNewParticipant] = useState('');
  const [newTrackId, setNewTrackId] = useState<number>(0);
  const [newLyrics, setNewLyrics] = useState('');
  const [addingPerf, setAddingPerf] = useState(false);

  // Модальное редактирование текста суфлёра у выступления
  const [editingLyricsPerf, setEditingLyricsPerf] = useState<VoicePerformance | null>(null);
  const [lyricsDraft, setLyricsDraft] = useState('');

  // Загрузка тестового WAV
  const wavInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadingPerfId, setUploadingPerfId] = useState<number | null>(null);

  const loadSessionsAndTracks = useCallback(async () => {
    try {
      setLoading(true);
      const [sessionsRes, tracksRes] = await Promise.all([
        api.get<VoiceSession[]>('/voice-sessions'),
        api.get<VoiceTrackItem[]>('/music-tracks?voice_ready=1&per_page=1000'),
      ]);
      const list = Array.isArray(sessionsRes.data) ? sessionsRes.data : [];
      setSessions(list);
      const trackList = Array.isArray(tracksRes.data) ? tracksRes.data : [];
      setTracks(trackList);
      if (trackList.length > 0 && newTrackId === 0) {
        setNewTrackId(trackList[0].id);
      }
      if (list.length > 0 && selectedId === null) {
        setSelectedId(list[0].id);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Ошибка загрузки данных');
    } finally {
      setLoading(false);
    }
  }, [newTrackId, selectedId]);

  const loadSessionDetail = useCallback(async (id: number) => {
    try {
      const res = await api.get<VoiceSession>(`/voice-sessions/${id}`);
      const detail = res.data;
      if (!detail) return;
      setCurrentSession(detail);
      setName(detail.name);
      setJuryPin(detail.jury_pin || '');
      setJuryCount(detail.jury_count || 3);
      setConfig({ ...DEFAULT_CONFIG, ...(detail.config || {}) });
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Не удалось загрузить сессию');
    }
  }, []);

  useEffect(() => {
    loadSessionsAndTracks();
  }, [loadSessionsAndTracks]);

  useEffect(() => {
    if (selectedId !== null) {
      loadSessionDetail(selectedId);
    } else {
      setCurrentSession(null);
    }
  }, [selectedId, loadSessionDetail]);
  // Polling фоновой оценки ИИ для выступлений в статусе 'scoring'
  useEffect(() => {
    const scoringPerf = currentSession?.performances?.find((p) => p.status === 'scoring');
    if (!scoringPerf || selectedId === null) return;

    const timer = window.setInterval(async () => {
      try {
        const res = await api.get<VoicePerformance>(
          `/voice-performances/${scoringPerf.id}/score-status`
        );
        if (res.data && res.data.status !== 'scoring') {
          loadSessionDetail(selectedId);
        }
      } catch {
        // Игнорируем разовую сетевую ошибку polling
      }
    }, 2500);

    return () => window.clearInterval(timer);
  }, [currentSession, selectedId, loadSessionDetail]);

  const showTempNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 3500);
  };

  const handleCreateSession = async () => {
    try {
      setSaving(true);
      setError(null);
      const pin = String(Math.floor(1000 + Math.random() * 9000));
      const res = await api.post<VoiceSession>('/voice-sessions', {
        name: `Шоу Голос #${sessions.length + 1}`,
        jury_pin: pin,
        jury_count: 3,
        config: DEFAULT_CONFIG,
      });
      await loadSessionsAndTracks();
      if (res.data?.id) {
        setSelectedId(res.data.id);
      }
      showTempNotice('Новая сессия создана');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Ошибка создания сессии');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSession = async () => {
    if (!currentSession) return;
    try {
      setSaving(true);
      setError(null);
      await api.put(`/voice-sessions/${currentSession.id}`, {
        name: name.trim() || currentSession.name,
        jury_pin: juryPin.trim(),
        jury_count: juryCount,
        config,
      });
      await loadSessionsAndTracks();
      await loadSessionDetail(currentSession.id);
      showTempNotice('Настройки сессии сохранены');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Ошибка сохранения');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSession = async (id: number) => {
    if (!window.confirm('Удалить эту сессию «Шоу Голос» вместе со всеми выступлениями?')) return;
    try {
      await api.delete(`/voice-sessions/${id}`);
      const remaining = sessions.filter((s) => s.id !== id);
      setSessions(remaining);
      setSelectedId(remaining.length > 0 ? remaining[0].id : null);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Ошибка удаления');
    }
  };

  const handleAddPerformance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentSession || !newParticipant.trim() || !newTrackId) return;
    try {
      setAddingPerf(true);
      setError(null);
      await api.post(`/voice-sessions/${currentSession.id}/performances`, {
        participant_name: newParticipant.trim(),
        music_track_id: newTrackId,
        lyrics_text: newLyrics.trim() || null,
      });
      setNewParticipant('');
      setNewLyrics('');
      await loadSessionDetail(currentSession.id);
      showTempNotice('Участник добавлен в программу');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Не удалось добавить участника');
    } finally {
      setAddingPerf(false);
    }
  };

  const handleMovePerformance = async (index: number, direction: -1 | 1) => {
    if (!currentSession?.performances) return;
    const list = [...currentSession.performances];
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= list.length) return;

    const current = list[index];
    const target = list[targetIdx];
    try {
      await Promise.all([
        api.put(`/voice-performances/${current.id}`, { performance_order: targetIdx + 1 }),
        api.put(`/voice-performances/${target.id}`, { performance_order: index + 1 }),
      ]);
      await loadSessionDetail(currentSession.id);
    } catch {
      setError('Ошибка изменения порядка');
    }
  };
  const handleDeletePerformance = async (perfId: number) => {
    if (!currentSession || !window.confirm('Удалить выступление участника?')) return;
    try {
      await api.delete(`/voice-performances/${perfId}`);
      await loadSessionDetail(currentSession.id);
    } catch {
      setError('Ошибка удаления выступления');
    }
  };

  const handleSaveLyrics = async () => {
    if (!editingLyricsPerf || !currentSession) return;
    try {
      await api.put(`/voice-performances/${editingLyricsPerf.id}`, {
        lyrics_text: lyricsDraft,
      });
      setEditingLyricsPerf(null);
      await loadSessionDetail(currentSession.id);
      showTempNotice('Текст суфлёра сохранён');
    } catch {
      setError('Не удалось сохранить текст песни');
    }
  };

  const handleWavFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !uploadingPerfId || !currentSession) return;

    try {
      setError(null);
      await api.upload(`/voice-performances/${uploadingPerfId}/upload-audio`, file);
      await loadSessionDetail(currentSession.id);
      showTempNotice('WAV загружен, запущена оценка вокала ИИ...');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки WAV');
    } finally {
      setUploadingPerfId(null);
    }
  };

  const handleLaunchGame = async () => {
    if (!currentSession) return;
    const perfs = currentSession.performances || [];
    if (perfs.length === 0) {
      setError('Добавьте хотя бы одного участника перед запуском игры');
      return;
    }

    try {
      setLaunching(true);
      setError(null);
      const res = await api.post<{ session_key: string }>('/game-sessions', {
        game_type: 'voice_show',
        source_id: currentSession.id,
      });
      const sessionKey = res.data?.session_key;
      if (!sessionKey) {
        throw new Error('Не получен ключ игровой сессии');
      }

      const initialState: VoiceGameState = {
        phase: 'lobby',
        current_performance_id: perfs[0].id,
        is_playing: false,
        playback_started_at: null,
        playback_position_sec: 0,
        backing_mode: config.backing_mode || 'minus',
        mic_signal: null,
      };

      await api.put(`/game-sessions/${sessionKey}/state`, {
        state: initialState,
        current_step: 0,
      });
      await api.put(`/game-sessions/${sessionKey}/status`, {
        status: 'active',
      });

      window.open(`/game/voice/${sessionKey}`, '_blank', 'noopener,noreferrer');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Не удалось запустить игру');
    } finally {
      setLaunching(false);
    }
  };


  if (loading) {
    return <div className="p-8 text-center text-gray-500">Загрузка «Шоу Голос»...</div>;
  }

  const performances = currentSession?.performances || [];
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">🎤 Шоу Голос</h1>
          <p className="text-sm text-gray-500">
            Настройка вокального конкурса, суфлёра, Live-микрофона и оценок жюри со смартфонов
          </p>
        </div>
        <button onClick={handleCreateSession} disabled={saving} className="btn-primary">
          + Новая сессия
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3 rounded-lg bg-green-50 border border-green-200 text-green-700 text-sm">
          {notice}
        </div>
      )}

      <input
        ref={wavInputRef}
        type="file"
        accept=".wav,audio/wav"
        className="hidden"
        onChange={handleWavFileSelected}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 space-y-2">
          {sessions.length === 0 ? (
            <div className="card p-6 text-center text-gray-500 text-sm">
              Сессий пока нет. Нажмите «+ Новая сессия».
            </div>
          ) : (
            sessions.map((s) => (
              <div
                key={s.id}
                onClick={() => setSelectedId(s.id)}
                className={`card p-4 cursor-pointer transition border-2 ${
                  selectedId === s.id
                    ? 'border-blue-600 bg-blue-50/40'
                    : 'border-transparent hover:border-gray-200'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-gray-900">{s.name}</div>
                    <div className="text-xs text-gray-500 mt-1">
                      Жюри: {s.jury_count} чел. • PIN: {s.jury_pin || '—'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteSession(s.id);
                    }}
                    className="text-gray-400 hover:text-red-600 px-1"
                    title="Удалить сессию"
                  >
                    ✕
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="lg:col-span-8 space-y-6">
          {!currentSession ? (
            <div className="card p-10 text-center text-gray-500">
              Выберите сессию слева или создайте новую
            </div>
          ) : (
            <>
              <div className="card p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-lg font-bold text-gray-900">Настройки сессии</h2>
                  <button
                    type="button"
                    onClick={handleLaunchGame}
                    disabled={launching || performances.length === 0}
                    className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold shadow-sm"
                  >
                    {launching ? 'Запуск...' : '🚀 Запустить игру на проекторе'}
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="md:col-span-2">
                    <label className="block text-xs font-medium text-gray-700 mb-1">
                      Название шоу
                    </label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="input w-full"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">
                      PIN-код жюри (4 цифры)
                    </label>
                    <div className="flex gap-1">
                      <input
                        type="text"
                        maxLength={4}
                        value={juryPin}
                        onChange={(e) => setJuryPin(e.target.value.replace(/\D/g, ''))}
                        className="input w-full font-mono text-center tracking-widest"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setJuryPin(String(Math.floor(1000 + Math.random() * 9000)))
                        }
                        className="px-2.5 py-2 border rounded-lg text-xs hover:bg-gray-50"
                        title="Сгенерировать новый PIN"
                      >
                        🎲
                      </button>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">
                      Членов жюри
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={juryCount}
                      onChange={(e) => setJuryCount(Number(e.target.value) || 3)}
                      className="input w-full"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">
                      Вес оценки ИИ
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min={0}
                      max={10}
                      value={config.ai_weight ?? 1}
                      onChange={(e) =>
                        setConfig({ ...config, ai_weight: parseFloat(e.target.value) || 0 })
                      }
                      className="input w-full"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">
                      Вес оценок жюри
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min={0}
                      max={10}
                      value={config.jury_weight ?? 1}
                      onChange={(e) =>
                        setConfig({ ...config, jury_weight: parseFloat(e.target.value) || 0 })
                      }
                      className="input w-full"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">
                      Фонограмма
                    </label>
                    <select
                      value={config.backing_mode || 'minus'}
                      onChange={(e) =>
                        setConfig({
                          ...config,
                          backing_mode: e.target.value as 'minus' | 'full' | 'video',
                        })
                      }
                      className="input w-full"
                    >
                      <option value="minus">Минусовка</option>
                      <option value="full">Оригинал (плюс)</option>
                      <option value="video">Видеоклип</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t">
                  <div className="flex flex-wrap gap-6 text-sm">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.enable_live_mic ?? true}
                        onChange={(e) =>
                          setConfig({ ...config, enable_live_mic: e.target.checked })
                        }
                      />
                      <span>📱 Live-микрофон со смартфона (QR)</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.show_lyrics ?? true}
                        onChange={(e) =>
                          setConfig({ ...config, show_lyrics: e.target.checked })
                        }
                      />
                      <span>📜 Караоке-суфлёр с текстом</span>
                    </label>
                  </div>
                  <button
                    type="button"
                    onClick={handleSaveSession}
                    disabled={saving}
                    className="btn-primary"
                  >
                    {saving ? 'Сохранение...' : 'Сохранить настройки'}
                  </button>
                </div>
              </div>

              <form onSubmit={handleAddPerformance} className="card p-6 space-y-4">
                <h3 className="text-base font-bold text-gray-900">Добавить участника</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">
                      Имя участника / дуэта
                    </label>
                    <input
                      type="text"
                      placeholder="Например: Анна Смирнова"
                      value={newParticipant}
                      onChange={(e) => setNewParticipant(e.target.value)}
                      className="input w-full"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">
                      Песня для исполнения
                    </label>
                    {(() => {
                      const chosen = tracks.find((t) => t.id === newTrackId);
                      return (
                        <div className="flex items-center justify-between gap-2 p-2 rounded-lg border bg-gray-50">
                          <div className="min-w-0">
                            {chosen ? (
                              <>
                                <div className="text-sm font-semibold text-gray-900 truncate">
                                  {chosen.artist} — {chosen.title}
                                </div>
                                <div className="text-[11px] text-gray-500">
                                  {chosen.video_clip_path ? '🎬 Видео ' : ''}
                                  {chosen.minus_path ? '🎶 Минус ' : ''}
                                  {chosen.midi_full_path ? '🎹 MIDI ' : ''}
                                  {chosen.subtitle_path ? '📜 Суфлёр' : ''}
                                  {chosen.vk_video_url && !chosen.video_clip_path
                                    ? '🎬 VK Видео (онлайн / скачивается)'
                                    : ''}
                                </div>
                              </>
                            ) : (
                              <span className="text-xs text-gray-400">Песня не выбрана</span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => setIsTrackPickerOpen(true)}
                            className="btn-secondary btn-sm shrink-0"
                          >
                            🎵 Выбрать песню
                          </button>
                        </div>
                      );
                    })()}
                  </div>

                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Текст песни / субтитры для суфлёра (опционально, поддерживается LRC [00:15.00])
                  </label>
                  <textarea
                    rows={3}
                    placeholder="Вставьте текст песни или LRC-разметку..."
                    value={newLyrics}
                    onChange={(e) => setNewLyrics(e.target.value)}
                    className="input w-full text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={addingPerf || !newParticipant.trim()}
                  className="btn-primary"
                >
                  {addingPerf ? 'Добавление...' : '+ Добавить в очередь выступлений'}
                </button>
              </form>

              <div className="card p-6 space-y-4">
                <h3 className="text-base font-bold text-gray-900">
                  Порядок выступлений ({performances.length})
                </h3>
                {performances.length === 0 ? (
                  <p className="text-sm text-gray-500">Пока ни одного участника не добавлено.</p>
                ) : (
                  <div className="divide-y">
                    {performances.map((perf, idx) => (
                      <div
                        key={perf.id}
                        className="py-3 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-7 h-7 rounded-full bg-blue-100 text-blue-700 font-bold text-sm flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <div className="min-w-0">
                            <div className="font-semibold text-gray-900 truncate">
                              {perf.participant_name}
                            </div>
                            <div className="text-xs text-gray-500 truncate">
                              {perf.track
                                ? `${perf.track.artist} — ${perf.track.title}`
                                : `Трек #${perf.music_track_id}`}
                              {perf.track?.midi_full_path ? ' • 🎹 MIDI' : ' • ⚠️ Нет MIDI для ИИ'}
                            </div>
                            <div className="flex flex-wrap gap-2 mt-1 text-xs">
                              {perf.status === 'scoring' && (
                                <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800">
                                  ⏳ ИИ оценивает вокал...
                                </span>
                              )}
                              {perf.ai_score !== null && (
                                <span className="px-2 py-0.5 rounded bg-purple-100 text-purple-800 font-medium">
                                  🤖 ИИ: {perf.ai_score}
                                </span>
                              )}
                              <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 font-medium">
                                👨‍⚖️ Жюри: {perf.jury_total_score}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">
                                🏆 Итого: {perf.total_score}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleMovePerformance(idx, -1)}
                            disabled={idx === 0}
                            className="px-2 py-1 border rounded text-xs disabled:opacity-30"
                            title="Выше"
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMovePerformance(idx, 1)}
                            disabled={idx === performances.length - 1}
                            className="px-2 py-1 border rounded text-xs disabled:opacity-30"
                            title="Ниже"
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingLyricsPerf(perf);
                              setLyricsDraft(perf.lyrics_text || '');
                            }}
                            className="px-2.5 py-1 border rounded text-xs hover:bg-gray-50"
                          >
                            📜 Текст
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setUploadingPerfId(perf.id);
                              wavInputRef.current?.click();
                            }}
                            className="px-2.5 py-1 border rounded text-xs hover:bg-gray-50"
                            title="Загрузить WAV для тестовой оценки ИИ"
                          >
                            🎙️ WAV
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeletePerformance(perf.id)}
                            className="px-2 py-1 text-red-600 hover:bg-red-50 rounded text-xs"
                          >
                            ✕
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {editingLyricsPerf && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl max-w-xl w-full p-6 space-y-4 shadow-xl">
            <h3 className="text-lg font-bold text-gray-900">
              Текст песни / суфлёр: {editingLyricsPerf.participant_name}
            </h3>
            <textarea
              rows={12}
              value={lyricsDraft}
              onChange={(e) => setLyricsDraft(e.target.value)}
              className="input w-full font-mono text-sm"
              placeholder="[00:12.50] Первая строчка песни..."
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingLyricsPerf(null)}
                className="px-4 py-2 border rounded-lg text-sm"
              >
                Отмена
              </button>
              <button type="button" onClick={handleSaveLyrics} className="btn-primary">
                Сохранить текст
              </button>
            </div>
          </div>
        </div>
      )}
        <VoiceTrackPickerModal
        isOpen={isTrackPickerOpen}
        tracks={tracks}
        selectedTrackId={newTrackId}
        onSelect={(track) => {
          // Трек, созданный из VK Видео, ещё не в списке фонотеки — добавляем его на лету
          setTracks((prev) => (prev.some((t) => t.id === track.id) ? prev : [...prev, track]));
          setNewTrackId(track.id);
        }}
        onClose={() => setIsTrackPickerOpen(false)}
      />

    </div>
  );
}
