import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../shared/utils/api';

interface Theme {
  id: number;
  name: string;
}

interface QuizConfig {
  bg_image?: string;
  bg_effect?: 'none' | 'snow' | 'confetti' | 'stars' | 'notes';
  bg_music?: string;
  bg_music_title?: string;
  bg_music_source?: 'upload' | 'library';
  bg_music_volume?: number;
  victory_fanfare?: string;
  victory_media?: string;
  victory_media_type?: 'image' | 'video';
}

interface MusicTrackOption {
  id: number;
  title: string;
  artist: string;
  full_track_path?: string | null;
}

interface QuizSession {
  id: number;
  name: string;
  type: 'music' | 'movie';
  status: string;
  config?: QuizConfig;
  rounds?: any[];
}

interface BankQuestion {
  id: number;
  question_text: string;
  answer_text: string;
  track_title?: string;
  track_artist?: string;
  movie_title?: string;
  movie_director?: string;
  theme_ids?: number[];
}

export default function QuizBuilderPage() {
  const navigate = useNavigate();
  const [quizType, setQuizType] = useState<'music' | 'movie'>('music');
  const [sessions, setSessions] = useState<QuizSession[]>([]);
  const [themes, setThemes] = useState<Theme[]>([]);
  const [libraryTracks, setLibraryTracks] = useState<MusicTrackOption[]>([]);
  const [activeSession, setActiveSession] = useState<QuizSession | null>(null);
  const [loading, setLoading] = useState(true);

  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);

  const [selectedThemeIds, setSelectedThemeIds] = useState<number[]>([]);
  const [roundsCount, setRoundsCount] = useState(3);
  const [questionsPerRound, setQuestionsPerRound] = useState(5);
  const [generating, setGenerating] = useState(false);

  const [uploadingBg, setUploadingBg] = useState(false);
  const [uploadingBgMusic, setUploadingBgMusic] = useState(false);
  const [uploadingVictory, setUploadingVictory] = useState(false);

  const [pickerRound, setPickerRound] = useState<any | null>(null);
  const [bankQuestions, setBankQuestions] = useState<BankQuestion[]>([]);
  const [loadingBank, setLoadingBank] = useState(false);
  const [bankSearch, setBankSearch] = useState('');
  const [bankThemeFilter, setBankThemeFilter] = useState<number | 'all'>('all');
  const [addingQuestionId, setAddingQuestionId] = useState<number | null>(null);

  const loadInitial = async (targetType: 'music' | 'movie' = quizType) => {
    setLoading(true);
    try {
      const [sessRes, themesRes, tracksRes] = await Promise.all([
        api.get<any>(`/quiz-sessions?type=${targetType}`),
        api.get<any>(`/themes?category=${targetType}`),
        api.get<any>('/music-tracks'),
      ]);
      setSessions(sessRes.data || []);
      setThemes(themesRes.data || []);
      const tracksWithAudio = (tracksRes.data || []).filter((t: MusicTrackOption) => Boolean(t.full_track_path));
      setLibraryTracks(tracksWithAudio);
    } catch {
      alert('Ошибка загрузки данных квиза');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setActiveSession(null);
    setBankQuestions([]);
    setPickerRound(null);
    setSelectedThemeIds([]);
    loadInitial(quizType);
  }, [quizType]);


  const loadSessionDetails = async (id: number) => {
    try {
      const res = await api.get<any>(`/quiz-sessions/${id}`);
      setActiveSession(res.data);
    } catch {
      alert('Ошибка загрузки деталей квиза');
    }
  };

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const res = await api.post<any>('/quiz-sessions', {
        name: newName.trim(),
        type: quizType,
        config: { bg_effect: 'none' },
      });
      setNewName('');
      await loadInitial(quizType);
      if (res.data?.id) {
        await loadSessionDetails(res.data.id);
      }
    } catch (err: any) {
      alert(err.message || 'Ошибка создания квиза');
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteSession = async (id: number) => {
    if (!confirm('Удалить этот пакет квиза?')) return;
    try {
      await api.delete(`/quiz-sessions/${id}`);
      if (activeSession?.id === id) setActiveSession(null);
      setSessions((prev) => prev.filter((s) => s.id !== id));
    } catch (err: any) {
      alert(err.message || 'Ошибка удаления');
    }
  };

  const toggleTheme = (id: number) => {
    setSelectedThemeIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleAutoGenerate = async () => {
    if (!activeSession) return;
    if (selectedThemeIds.length === 0) {
      alert('Выберите хотя бы одну тематику');
      return;
    }
    setGenerating(true);
    try {
      const res = await api.post<any>(`/quiz-sessions/${activeSession.id}/auto-generate`, {
        theme_ids: selectedThemeIds,
        rounds: roundsCount,
        questions_per_round: questionsPerRound,
      });
      setActiveSession(res.data);
      await loadInitial(quizType);
    } catch (err: any) {
      alert(err.message || 'Ошибка автогенерации');
    } finally {
      setGenerating(false);
    }
  };
  const handleRemoveRoundQuestion = async (sessionQuestionId: number) => {
    if (!activeSession) return;
    if (!confirm('Убрать этот вопрос из раунда?')) return;
    try {
      await api.delete(`/quiz-session-questions/${sessionQuestionId}`);
      await loadSessionDetails(activeSession.id);
    } catch (err: any) {
      alert(err.message || 'Ошибка удаления вопроса из раунда');
    }
  };

  const openQuestionPicker = async (round: any) => {
    setPickerRound(round);
    setBankSearch('');
    setBankThemeFilter('all');
    setLoadingBank(true);
    try {
      const targetType = activeSession?.type === 'movie' ? 'movie' : 'music';
      const res = await api.get<any>(`/quiz-questions?type=${targetType}`);
      setBankQuestions(res.data || []);
    } catch {
      alert('Не удалось загрузить базу вопросов');
    } finally {
      setLoadingBank(false);
    }
  };

  const handleAddQuestionToRound = async (sourceQuestionId: number) => {
    if (!activeSession || !pickerRound) return;
    setAddingQuestionId(sourceQuestionId);
    try {
      await api.post<any>(`/quiz-session-rounds/${pickerRound.id}/questions`, {
        source_question_id: sourceQuestionId,
      });
      await loadSessionDetails(activeSession.id);
    } catch (err: any) {
      alert(err.message || 'Ошибка добавления вопроса');
    } finally {
      setAddingQuestionId(null);
    }
  };

  const handleUploadBg = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeSession) return;

    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = async () => {
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      URL.revokeObjectURL(objectUrl);

      if (h < 1080) {
        alert(`Высота изображения (${h}px) меньше минимальной 1080px!`);
        return;
      }

      const ratio = w / h;
      const is16x9 = Math.abs(ratio - 16 / 9) <= 0.04;
      const is16x10 = Math.abs(ratio - 16 / 10) <= 0.04;

      if (!is16x9 && !is16x10) {
        alert(`Неверное соотношение сторон (${w}x${h}). Требуется строго 16:9 или 16:10!`);
        return;
      }

      setUploadingBg(true);
      try {
        const res = await api.upload<any>(`/quiz-sessions/${activeSession.id}/upload-bg`, file);
        setActiveSession((prev) => (prev ? { ...prev, config: res.data.config } : prev));
      } catch (err: any) {
        alert(err.message || 'Ошибка загрузки фона');
      } finally {
        setUploadingBg(false);
      }
    };
    img.src = objectUrl;
  };

  const handleChangeEffect = async (effect: QuizConfig['bg_effect']) => {
    if (!activeSession) return;
    const newConfig = { ...(activeSession.config || {}), bg_effect: effect };
    try {
      await api.put<any>(`/quiz-sessions/${activeSession.id}`, { config: newConfig });
      setActiveSession((prev) => (prev ? { ...prev, config: newConfig } : prev));
    } catch (err: any) {
      alert(err.message || 'Ошибка сохранения эффекта');
    }
  };

  const handleUploadVictory = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeSession) return;
    setUploadingVictory(true);
    try {
      const res = await api.upload<any>(`/quiz-sessions/${activeSession.id}/upload-victory`, file);
      setActiveSession((prev) => (prev ? { ...prev, config: res.data.config } : prev));
    } catch (err: any) {
      alert(err.message || 'Ошибка загрузки файла финала');
    } finally {
      setUploadingVictory(false);
    }
  };

  const handleUploadBgMusic = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeSession) return;
    setUploadingBgMusic(true);
    try {
      const res = await api.upload<any>(`/quiz-sessions/${activeSession.id}/upload-bg-music`, file);
      setActiveSession((prev) => (prev ? { ...prev, config: res.data.config } : prev));
    } catch (err: any) {
      alert(err.message || 'Ошибка загрузки фоновой музыки');
    } finally {
      setUploadingBgMusic(false);
      e.target.value = '';
    }
  };

  const handleSelectLibraryBgMusic = async (trackIdStr: string) => {
    if (!activeSession || !trackIdStr) return;
    const track = libraryTracks.find((t) => String(t.id) === trackIdStr);
    if (!track || !track.full_track_path) return;

    try {
      if (activeSession.config?.bg_music && activeSession.config.bg_music_source === 'upload') {
        await api.delete(`/quiz-sessions/${activeSession.id}/bg-music`);
      }
      const newConfig: QuizConfig = {
        ...(activeSession.config || {}),
        bg_music: track.full_track_path,
        bg_music_title: `${track.artist} — ${track.title}`,
        bg_music_source: 'library',
        bg_music_volume: activeSession.config?.bg_music_volume ?? 0.35,
      };
      await api.put<any>(`/quiz-sessions/${activeSession.id}`, { config: newConfig });
      setActiveSession((prev) => (prev ? { ...prev, config: newConfig } : prev));
    } catch (err: any) {
      alert(err.message || 'Ошибка выбора трека');
    }
  };

  const handleRemoveBgMusic = async () => {
    if (!activeSession) return;
    try {
      const res = await api.delete<any>(`/quiz-sessions/${activeSession.id}/bg-music`);
      setActiveSession((prev) => (prev ? { ...prev, config: res.data.config } : prev));
    } catch (err: any) {
      alert(err.message || 'Ошибка удаления фоновой музыки');
    }
  };

  const handleChangeBgMusicVolume = async (vol: number) => {
    if (!activeSession) return;
    const newConfig: QuizConfig = { ...(activeSession.config || {}), bg_music_volume: vol };
    setActiveSession((prev) => (prev ? { ...prev, config: newConfig } : prev));
    try {
      await api.put<any>(`/quiz-sessions/${activeSession.id}`, { config: newConfig });
    } catch {
      // Тихое сохранение
    }
  };

  const handleStartGame = async () => {
    if (!activeSession) return;
    try {
      const res = await api.post<any>('/game-sessions', {
        game_type: 'quiz',
        source_id: activeSession.id,
        teams: [],
      });
      const key = res.data?.session_key;
      if (key) {
        navigate(`/game/quiz/${key}?quizId=${activeSession.id}`);
      }
    } catch (err: any) {
      alert(err.message || 'Не удалось создать игровую комнату');
    }
  };

  const cfg = activeSession?.config || {};

  const totalBlankQuestions = (activeSession?.rounds || []).reduce(
    (sum: number, r: any) => sum + (r.questions?.length || 0),
    0
  );
  const blankLayout: 'a5' | 'a4' = totalBlankQuestions <= 35 ? 'a5' : 'a4';
  const blankCardsCount = blankLayout === 'a5' ? 2 : 1;



  const usedSourceQuestionIds = new Set<number>();
  (activeSession?.rounds || []).forEach((r: any) => {
    (r.questions || []).forEach((q: any) => {
      usedSourceQuestionIds.add(Number(q.source_question_id));
    });
  });

  const filteredBankQuestions = bankQuestions.filter((bq) => {
    if (usedSourceQuestionIds.has(Number(bq.id))) return false;
    if (bankThemeFilter !== 'all' && !(bq.theme_ids || []).includes(bankThemeFilter)) {
      return false;
    }
    if (bankSearch.trim()) {
      const s = bankSearch.toLowerCase();
      const hay = `${bq.question_text} ${bq.answer_text} ${bq.track_artist || ''} ${bq.track_title || ''} ${bq.movie_title || ''} ${bq.movie_director || ''}`.toLowerCase();
      if (!hay.includes(s)) return false;
    }
    return true;
  });


  return (
    <div className="space-y-6">
      {/* Скрытая область для печати бланков (А6 / А5 / А4 в зависимости от числа вопросов) */}
      {activeSession && activeSession.rounds && (
        <div className={`hidden print-quiz-blanks layout-${blankLayout}`}>
          {Array.from({ length: blankCardsCount }, (_, i) => i + 1).map((cardIdx) => (
            <div key={cardIdx} className="quiz-blank-card">
              <div>
                <div className="team-name">Команда: ___________________ №: ___</div>
                <div style={{ fontSize: '8.5pt', marginBottom: '1.5mm', color: '#555' }}>
                  {activeSession.name}
                </div>
              </div>
              <div className="rounds-container">
                {activeSession.rounds!.map((round: any) => (
                  <div key={round.id} className="round-section">
                    <div className="round-title">
                      Раунд {round.round_number}: {round.round_name}
                    </div>
                    {(round.questions || []).map((_: any, qIdx: number) => (
                      <div key={qIdx} className="answer-line">
                        <span className="number">{qIdx + 1}.</span>
                        <span className="line"></span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Модальное окно выбора вопроса из базы */}
      {pickerRound && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 print:hidden">
          <div className="bg-white rounded-2xl shadow-xl max-w-3xl w-full max-h-[85vh] flex flex-col">
            <div className="p-5 border-b flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-gray-900">
                  Добавить вопрос в Раунд {pickerRound.round_number} ({pickerRound.round_name})
                </h3>
                <p className="text-xs text-gray-500">
                  Показаны вопросы, которых ещё нет в этом квизе
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPickerRound(null)}
                className="text-gray-400 hover:text-gray-700 text-xl px-2"
              >
                ✕
              </button>
            </div>

            <div className="p-4 border-b bg-gray-50 grid grid-cols-1 md:grid-cols-2 gap-3">
              <input
                type="text"
                className="input bg-white"
                placeholder={
                  quizType === 'movie'
                    ? 'Поиск по вопросу, ответу, фильму...'
                    : 'Поиск по вопросу, ответу, треку...'
                }
                value={bankSearch}
                onChange={(e) => setBankSearch(e.target.value)}
              />
              <select
                className="select bg-white"
                value={bankThemeFilter}
                onChange={(e) =>
                  setBankThemeFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))
                }
              >
                <option value="all">Все тематики</option>
                {themes.map((th) => (
                  <option key={th.id} value={th.id}>
                    {th.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="p-4 overflow-y-auto flex-1 space-y-2">
              {loadingBank ? (
                <div className="text-center py-8 text-gray-500">Загрузка вопросов...</div>
              ) : filteredBankQuestions.length === 0 ? (
                <div className="text-center py-8 text-gray-500">
                  Подходящих доступных вопросов не найдено.
                </div>
              ) : (
                filteredBankQuestions.map((bq) => (
                  <div
                    key={bq.id}
                    className="p-3 border rounded-xl hover:bg-blue-50/40 flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-gray-900 text-sm">{bq.question_text}</div>
                      <div className="text-xs text-gray-500 mt-0.5">
                        {quizType === 'movie'
                          ? `Фильм: ${bq.movie_title || '—'}${bq.movie_director ? ` (${bq.movie_director})` : ''}`
                          : `Трек: ${bq.track_artist || '—'} — ${bq.track_title || '—'}`}{' '}
                        | <span className="text-green-700 font-medium">Ответ: {bq.answer_text}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={addingQuestionId === bq.id}
                      onClick={() => handleAddQuestionToRound(bq.id)}
                      className="btn-primary text-xs shrink-0"
                    >
                      {addingQuestionId === bq.id ? '...' : '+ Добавить'}
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      <div className="print:hidden space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">
              {quizType === 'movie' ? '🎬 Киноквиз — Сборщик' : '🎵 Музыкальный квиз — Сборщик'}
            </h1>
            <p className="text-sm text-gray-500">
              Формирование раундов, оформление экрана, печать бланков А6 и запуск
            </p>
          </div>

          <div className="inline-flex rounded-xl bg-gray-200 p-1">
            <button
              type="button"
              onClick={() => setQuizType('music')}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition ${
                quizType === 'music'
                  ? 'bg-white text-blue-700 shadow-sm'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              🎵 Музыкальный квиз
            </button>
            <button
              type="button"
              onClick={() => setQuizType('movie')}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition ${
                quizType === 'movie'
                  ? 'bg-white text-blue-700 shadow-sm'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              🎬 Киноквиз
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Левая колонка: список пакетов */}
          <div className="card p-4 space-y-4 self-start">
            <h2 className="font-semibold text-gray-800">
              {quizType === 'movie' ? 'Пакеты киноквизов' : 'Пакеты музыкальных квизов'}
            </h2>
            <form onSubmit={handleCreateSession} className="flex gap-2">
              <input
                type="text"
                className="input"
                placeholder="Название нового квиза..."
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                required
              />
              <button type="submit" disabled={creating} className="btn-primary shrink-0">+</button>
            </form>

            {loading ? (
              <div className="text-sm text-gray-500">Загрузка...</div>
            ) : sessions.length === 0 ? (
              <div className="text-sm text-gray-500">Нет созданных квизов</div>
            ) : (
              <div className="space-y-2">
                {sessions.map((s) => (
                  <div
                    key={s.id}
                    onClick={() => loadSessionDetails(s.id)}
                    className={`p-3 rounded-lg border cursor-pointer flex justify-between items-center transition ${
                      activeSession?.id === s.id
                        ? 'bg-blue-50 border-blue-500'
                        : 'hover:bg-gray-50 border-gray-200'
                    }`}
                  >
                    <div>
                      <div className="font-medium text-gray-900">{s.name}</div>
                      <div className="text-xs text-gray-500">Статус: {s.status}</div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteSession(s.id);
                      }}
                      className="text-red-500 hover:text-red-700 text-sm px-2"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Правая колонка */}
          <div className="lg:col-span-2 space-y-6">
            {!activeSession ? (
              <div className="card p-8 text-center text-gray-500">
                Выберите квиз слева или создайте новый.
              </div>
            ) : (
              <>
                <div className="card p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
                    <h2 className="text-xl font-bold text-gray-900">{activeSession.name}</h2>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => window.print()}
                        disabled={!activeSession.rounds?.length}
                        className="btn-secondary"
                      >
                        🖨 Печать бланков ({blankLayout.toUpperCase()})
                      </button>
                      <button
                        type="button"
                        onClick={handleStartGame}
                        disabled={!activeSession.rounds?.length}
                        className="btn-success"
                      >
                        ▶ Запустить игру
                      </button>
                    </div>
                  </div>

                  {/* Оформление и анимации */}
                  <div className="bg-gray-50 p-4 rounded-xl border space-y-4">
                    <h3 className="font-semibold text-gray-800">Оформление экрана и финала</h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="label">Фон экрана (16:9 / 16:10, от 1080p)</label>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="input text-sm bg-white"
                          disabled={uploadingBg}
                          onChange={handleUploadBg}
                        />
                        {cfg.bg_image && (
                          <img src={cfg.bg_image} alt="Фон" className="mt-2 h-20 rounded border object-cover" />
                        )}
                      </div>

                      <div>
                        <label className="label">Анимированный эффект поверх фона</label>
                        <select
                          className="select"
                          value={cfg.bg_effect || 'none'}
                          onChange={(e) => handleChangeEffect(e.target.value as any)}
                        >
                          <option value="none">Без анимации</option>
                          <option value="snow">❄️ Падающие снежинки</option>
                          <option value="confetti">🎉 Разноцветное конфетти</option>
                          <option value="stars">✨ Мерцающие звёзды</option>
                          <option value="notes">🎵 Летающие ноты</option>
                        </select>
                      </div>

                      <div>
                        <label className="label">Фанфары победы (.mp3 / .wav)</label>
                        <input
                          type="file"
                          accept=".mp3,.wav,.ogg,audio/*"
                          className="input text-sm bg-white"
                          disabled={uploadingVictory}
                          onChange={handleUploadVictory}
                        />
                        {cfg.victory_fanfare && (
                          <audio controls src={cfg.victory_fanfare} className="mt-2 w-full h-8" />
                        )}
                      </div>

                      <div>
                        <label className="label">Анимация победы (.gif / .mp4 / .webp)</label>
                        <input
                          type="file"
                          accept=".gif,.mp4,.webm,.webp"
                          className="input text-sm bg-white"
                          disabled={uploadingVictory}
                          onChange={handleUploadVictory}
                        />
                        {cfg.victory_media && (
                          <div className="mt-1 text-xs text-green-700 font-medium">
                            ✓ Загружено ({cfg.victory_media_type})
                          </div>
                        )}
                      </div>
                    </div>
                    {/* Фоновая музыка квиза */}
                    <div className="pt-3 border-t border-gray-200 space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="font-medium text-sm text-gray-800">
                          🎶 Фоновая музыка (лобби, размышление над вопросами без звука, разбор ответов)
                        </h4>
                        {cfg.bg_music && (
                          <button
                            type="button"
                            onClick={handleRemoveBgMusic}
                            className="text-xs text-red-600 hover:text-red-800 font-medium"
                          >
                            ✕ Убрать музыку
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="label">Загрузить аудиофайл (.mp3 / .wav / .ogg)</label>
                          <input
                            type="file"
                            accept=".mp3,.wav,.ogg,audio/*"
                            className="input text-sm bg-white"
                            disabled={uploadingBgMusic}
                            onChange={handleUploadBgMusic}
                          />
                        </div>

                        <div>
                          <label className="label">Или выбрать трек из медиатеки</label>
                          <select
                            className="select bg-white"
                            value=""
                            onChange={(e) => handleSelectLibraryBgMusic(e.target.value)}
                          >
                            <option value="">— Выберите трек из базы ({libraryTracks.length}) —</option>
                            {libraryTracks.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.artist} — {t.title}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {cfg.bg_music && (
                        <div className="bg-white p-3 rounded-lg border flex flex-col md:flex-row md:items-center gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-blue-700 truncate mb-1">
                              🎵 {cfg.bg_music_title || 'Фоновая дорожка'}
                            </div>
                            <audio controls src={cfg.bg_music} className="w-full h-8" />
                          </div>
                          <div className="w-full md:w-44 shrink-0">
                            <label className="block text-xs text-gray-600 mb-1">
                              Громкость в игре: {Math.round((cfg.bg_music_volume ?? 0.35) * 100)}%
                            </label>
                            <input
                              type="range"
                              min={0.05}
                              max={1}
                              step={0.05}
                              value={cfg.bg_music_volume ?? 0.35}
                              onChange={(e) => handleChangeBgMusicVolume(Number(e.target.value))}
                              className="w-full"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Генератор раундов */}
                  <div className="space-y-3 pt-2">
                    <h3 className="font-semibold text-gray-800">Автоподбор вопросов по тематикам</h3>
                    <div className="flex flex-wrap gap-2">
                      {themes.map((th) => {
                        const active = selectedThemeIds.includes(th.id);
                        return (
                          <button
                            key={th.id}
                            type="button"
                            onClick={() => toggleTheme(th.id)}
                            className={`px-3 py-1 rounded-full text-xs font-medium border ${
                              active
                                ? 'bg-blue-600 text-white border-blue-600'
                                : 'bg-white text-gray-700 border-gray-300'
                            }`}
                          >
                            {th.name}
                          </button>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
                      <div>
                        <label className="label">Количество раундов</label>
                        <input
                          type="number"
                          min={1}
                          max={10}
                          className="input"
                          value={roundsCount}
                          onChange={(e) => setRoundsCount(Number(e.target.value))}
                        />
                      </div>
                      <div>
                        <label className="label">Вопросов в раунде</label>
                        <input
                          type="number"
                          min={1}
                          max={20}
                          className="input"
                          value={questionsPerRound}
                          onChange={(e) => setQuestionsPerRound(Number(e.target.value))}
                        />
                      </div>
                      <div className="flex items-end">
                        <button
                          type="button"
                          onClick={handleAutoGenerate}
                          disabled={generating}
                          className="btn-primary w-full"
                        >
                          {generating ? 'Сборка...' : 'Сгенерировать раунды'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Просмотр и редактирование собранных раундов */}
                {activeSession.rounds && activeSession.rounds.length > 0 && (
                  <div className="space-y-4">
                    {activeSession.rounds.map((round: any) => (
                      <div key={round.id} className="card p-6 space-y-3">
                        <div className="flex items-center justify-between gap-3">
                          <h3 className="font-bold text-lg text-gray-800">
                            Раунд {round.round_number}: {round.round_name}
                          </h3>
                          <button
                            type="button"
                            onClick={() => openQuestionPicker(round)}
                            className="btn-secondary text-xs"
                          >
                            + Добавить вопрос
                          </button>
                        </div>
                        {!round.questions || round.questions.length === 0 ? (
                          <div className="text-sm text-amber-600">
                            В этом раунде пока нет вопросов. Нажмите «+ Добавить вопрос».
                          </div>
                        ) : (
                          <div className="divide-y">
                            {round.questions.map((q: any, idx: number) => (
                              <div key={q.id} className="py-3 flex items-center justify-between gap-4">
                                <div className="min-w-0">
                                  <div className="font-medium text-gray-900">
                                    {idx + 1}. {q.details?.question_text}
                                  </div>
                                  <div className="text-xs text-gray-500">
                                    {quizType === 'movie'
                                      ? `Фильм: ${q.details?.title || '—'}${q.details?.director ? ` (${q.details.director})` : ''}`
                                      : `Трек: ${q.details?.artist || '—'} — ${q.details?.title || '—'}`}
                                  </div>
                                </div>
                                <div className="flex items-center gap-3 shrink-0">
                                  <span className="text-sm font-semibold text-green-700">
                                    {q.details?.answer_text}
                                  </span>
                                  <button
                                    type="button"
                                    title="Удалить вопрос из раунда"
                                    onClick={() => handleRemoveRoundQuestion(q.id)}
                                    className="text-red-500 hover:text-red-700 text-sm px-2 py-1 rounded hover:bg-red-50"
                                  >
                                    ✕
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
