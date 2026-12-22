/**
 * VoiceKaraokeEditor — загрузка минусовки, MIDI и визуальный таймкод-редактор субтитров (.lrc/.srt/.kar).
 */

import { useState, useRef, useEffect } from 'react';
import { api } from '../../../shared/utils/api';
import {
  LrcLine,
  formatLrcTag,
  parseEnhancedLrc,
  serializeEnhancedLrc,
} from '../../../shared/utils/lrcParser';

interface VoiceKaraokeEditorProps {
  trackId: number;
  trackTitle?: string;
  trackArtist?: string;
  canEdit: boolean;
  isHost: boolean;
  fullTrackPath: string | null;
  minusPath: string | null;
  vocalsPath: string | null;
  videoClipPath: string | null;
  midiFullPath: string | null;
  subtitlePath: string | null;
  initialSubtitleContent: string | null;
  onUpdated: () => void;
}

export default function VoiceKaraokeEditor({
  trackId,
  trackTitle,
  trackArtist,
  canEdit,
  isHost,
  fullTrackPath,
  minusPath,
  vocalsPath,
  midiFullPath,
  subtitlePath,
  videoClipPath,
  initialSubtitleContent,
  onUpdated,
}: VoiceKaraokeEditorProps) {
  const [uploadingMinus, setUploadingMinus] = useState(false);
  const [uploadingMidi, setUploadingMidi] = useState(false);
  const [uploadingSub, setUploadingSub] = useState(false);
  const [savingLrc, setSavingLrc] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [separating, setSeparating] = useState(false);
  const [aligning, setAligning] = useState(false);
  const [extractedVocalsUrl, setExtractedVocalsUrl] = useState<string | null>(null);

  const detectDefaultLang = (t?: string, a?: string): 'ru' | 'en' => {
    const combined = `${t || ''} ${a || ''}`;
    return /[а-яА-ЯёЁ]/.test(combined) ? 'ru' : 'en';
  };

  const [alignLang, setAlignLang] = useState<'ru' | 'en'>(() =>
    detectDefaultLang(trackTitle, trackArtist)
  );

  useEffect(() => {
    setAlignLang(detectDefaultLang(trackTitle, trackArtist));
  }, [trackTitle, trackArtist]);

  const effectiveVocalsUrl = extractedVocalsUrl || vocalsPath;


  const [rawTextMode, setRawTextMode] = useState(false);
  const [rawDraft, setRawDraft] = useState(initialSubtitleContent || '');
  const [lines, setLines] = useState<LrcLine[]>(() => parseEnhancedLrc(initialSubtitleContent));
  const [activeCursor, setActiveCursor] = useState(0);
  const [currentPlaySec, setCurrentPlaySec] = useState(0);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const previewSrc = minusPath || fullTrackPath;

  useEffect(() => {
    setRawDraft(initialSubtitleContent || '');
    setLines(parseEnhancedLrc(initialSubtitleContent));
    setActiveCursor(0);
  }, [initialSubtitleContent]);

  const handleUploadVideo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingVideo(true);
    try {
      await api.upload(`/music-tracks/${trackId}/upload/video`, file);
      onUpdated();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Ошибка загрузки караоке-видео');
    } finally {
      setUploadingVideo(false);
    }
  };
  const handleAutoSeparate = async () => {
    if (!fullTrackPath) return;
    if (
      !confirm(
        'Разделить загруженный MP3 на минусовку и а-капеллу и сгенерировать MIDI-эталон? Это займёт около 20–40 секунд.'
      )
    ) {
      return;
    }

    setSeparating(true);
    try {
      const startRes = await api.post<{ job_id: string }>(`/music-tracks/${trackId}/separate-vocal`, {});
      const jobId = startRes.data?.job_id;
      if (!jobId) throw new Error('Сервер не вернул ID задачи');

      await new Promise<void>((resolve, reject) => {
        const timer = window.setInterval(async () => {
          try {
            const stRes = await api.get<{
              status: 'processing' | 'done' | 'error';
              vocals_url?: string;
              note_count?: number;
              error?: string;
            }>(`/music-tracks/${trackId}/separate-status`, { job_id: jobId });

            const st = stRes.data?.status;
            if (st === 'done') {
              window.clearInterval(timer);
              if (stRes.data?.vocals_url) {
                setExtractedVocalsUrl(stRes.data.vocals_url);
              }
              resolve();
            } else if (st === 'error') {
              window.clearInterval(timer);
              reject(new Error(stRes.data?.error || 'Ошибка разделения трека'));
            }
          } catch (err) {
            window.clearInterval(timer);
            reject(err);
          }
        }, 2500);
      });

      onUpdated();
      alert('Готово! Минусовка (если отсутствовала), а-капелла и MIDI-эталон успешно созданы.');
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Ошибка автоматического разделения трека');
    } finally {
      setSeparating(false);
    }
  };

  const handleAlignLyrics = async () => {
    if (!effectiveVocalsUrl && !fullTrackPath) return;
    if (
      !confirm(
        'Запустить пословную синхронизацию текста песни по а-капелле через ИИ (stable-ts)? Если текст уже введён — он будет привязан по словам; если пуст — распознается автоматически.'
      )
    ) {
      return;
    }

    setAligning(true);
    try {
      const currentText = rawTextMode
        ? rawDraft
        : lines.length > 0
          ? serializeEnhancedLrc(lines)
          : rawDraft;

      const startRes = await api.post<{ job_id: string }>(`/music-tracks/${trackId}/align-lyrics`, {
        lyrics_text: currentText,
        language: alignLang,
      });

      const jobId = startRes.data?.job_id;
      if (!jobId) throw new Error('Сервер не вернул ID задачи синхронизации');

      const resultData = await new Promise<{ subtitle_content?: string; word_count?: number }>(
        (resolve, reject) => {
          const timer = window.setInterval(async () => {
            try {
              const stRes = await api.get<{
                status: 'processing' | 'done' | 'error';
                subtitle_content?: string;
                word_count?: number;
                error?: string;
              }>(`/music-tracks/${trackId}/align-status`, { job_id: jobId });

              const st = stRes.data?.status;
              if (st === 'done') {
                window.clearInterval(timer);
                resolve(stRes.data || {});
              } else if (st === 'error') {
                window.clearInterval(timer);
                reject(new Error(stRes.data?.error || 'Ошибка пословной синхронизации'));
              }
            } catch (err) {
              window.clearInterval(timer);
              reject(err);
            }
          }, 2000);
        }
      );

      if (resultData.subtitle_content) {
        setRawDraft(resultData.subtitle_content);
        setLines(parseEnhancedLrc(resultData.subtitle_content));
        setRawTextMode(false);
      }
      onUpdated();
      alert(`Готово! Пословно синхронизировано слов: ${resultData.word_count || 0} (Enhanced LRC).`);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Ошибка пословной синхронизации');
    } finally {
      setAligning(false);
    }
  };
  const handleUploadMinus = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (isHost && file.size > 2 * 1024 * 1024) {
      alert('Для ведущего максимальный размер аудиофайла — 2 МБ');
      return;
    }
    setUploadingMinus(true);
    try {
      await api.upload(`/music-tracks/${trackId}/upload/minus`, file);
      onUpdated();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Ошибка загрузки минусовки');
    } finally {
      setUploadingMinus(false);
    }
  };

  const handleUploadMidi = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingMidi(true);
    try {
      await api.upload(`/music-tracks/${trackId}/upload/midi`, file);
      onUpdated();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Ошибка загрузки MIDI');
    } finally {
      setUploadingMidi(false);
    }
  };

  const [generatingMidi, setGeneratingMidi] = useState(false);

  const handleGenerateMidiFromVocals = async () => {
    if (!effectiveVocalsUrl) return;
    setGeneratingMidi(true);
    try {
      const res = await api.post<{ note_count?: number }>(
        `/music-tracks/${trackId}/midi/from-vocals`,
        {}
      );
      onUpdated();
      alert(`MIDI-эталон перегенерирован из а-капеллы! Извлечено нот: ${res.data?.note_count || 0}.`);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Ошибка генерации MIDI из а-капеллы');
    } finally {
      setGeneratingMidi(false);
    }
  };


  const handleUploadSubtitleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingSub(true);
    try {
      const res = await api.upload<{ subtitle_content?: string }>(
        `/music-tracks/${trackId}/upload/subtitles`,
        file
      );
      if (res.data?.subtitle_content !== undefined) {
        setRawDraft(res.data.subtitle_content);
        setLines(parseEnhancedLrc(res.data.subtitle_content));
      }
      onUpdated();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Ошибка загрузки файла субтитров');
    } finally {
      setUploadingSub(false);
    }
  };

  const applyRawTextToLines = () => {
    const parsed = parseEnhancedLrc(rawDraft);
    setLines(parsed);
    setActiveCursor(0);
    setRawTextMode(false);
  };

  const handleStampCurrentLine = () => {
    if (lines.length === 0) return;
    const now = audioRef.current ? audioRef.current.currentTime : currentPlaySec;
    const rounded = Math.round(now * 100) / 100;

    setLines((prev) =>
      prev.map((item, idx) =>
        idx === activeCursor ? { ...item, timeSec: rounded, words: [] } : item
      )
    );
    if (activeCursor < lines.length - 1) {
      setActiveCursor((c) => c + 1);
    }
  };

  const handleClearLineTime = (idx: number) => {
    setLines((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, timeSec: null, words: [] } : item))
    );
  };

  const handleSeekToLine = (sec: number | null) => {
    if (sec === null || !audioRef.current) return;
    audioRef.current.currentTime = sec;
    setCurrentPlaySec(sec);
    audioRef.current.play().catch(() => {});
  };

  const handleSaveSynchronizedLyrics = async () => {
    const lrcString = serializeEnhancedLrc(lines);

    setSavingLrc(true);
    try {
      await api.post(`/music-tracks/${trackId}/upload/subtitles`, {
        content: lrcString,
      });
      setRawDraft(lrcString);
      onUpdated();
      alert('Синхронизированный текст песни сохранён!');
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Ошибка сохранения субтитров');
    } finally {
      setSavingLrc(false);
    }
  };
  let playingIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].timeSec;
    if (t !== null && t <= currentPlaySec) {
      playingIdx = i;
    }
  }

  return (
    <div className="card p-6 space-y-5">
      <div>
        <h2 className="text-lg font-semibold">
          2.2. Минусовка, MIDI-эталон и караоке-суфлёр («Шоу Голос»)
        </h2>

        {!isHost && canEdit && fullTrackPath && (
          <div className="mt-3 p-4 rounded-xl bg-purple-50 border border-purple-200 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="font-semibold text-sm text-purple-950">
                🪄 ИИ-разделение MP3 на минусовку, а-капеллу и MIDI-эталон
              </div>
              <div className="text-xs text-purple-700">
                {minusPath
                  ? 'Минусовка уже загружена (будет сохранена), ИИ извлечёт а-капеллу и создаст MIDI-эталон'
                  : 'ИИ создаст минусовку, сохранит а-капеллу и сгенерирует MIDI-эталон из вокала'}
              </div>
            </div>
            <button
              type="button"
              disabled={separating}
              onClick={handleAutoSeparate}
              className="btn-primary btn-sm shrink-0"
            >
              {separating ? '⏳ Разделение (20–40 сек)...' : '🪄 Извлечь минус и MIDI из MP3'}
            </button>
          </div>
        )}

        {effectiveVocalsUrl && (
          <div className="mt-3 p-3 rounded-lg bg-emerald-50 border border-emerald-200 space-y-1.5">
            <div className="text-xs font-semibold text-emerald-900">
              🎙 Извлечённая а-капелла сохранена: {effectiveVocalsUrl}
            </div>
            <audio controls src={effectiveVocalsUrl} className="w-full h-8" />
          </div>
        )}

        <p className="text-xs text-gray-500 mt-2">
          Загрузите минусовку и расставьте таймкоды появления строк или запустите пословную ИИ-синхронизацию
        </p>
      </div>

      {/* Блок загрузки файлов: Минусовка, Караоке-видео и MIDI */}
      <div className={`grid grid-cols-1 ${!isHost ? 'md:grid-cols-3' : 'md:grid-cols-2'} gap-4`}>
        <div className="p-4 rounded-lg border bg-gray-50 space-y-2">
          <div className="font-medium text-sm text-gray-800">
            🎶 Минусовка (.mp3, .wav, .kar){isHost ? ' — до 2 МБ' : ''}
          </div>
          {minusPath ? (
            <div className="space-y-2">
              <div className="text-xs text-green-700 truncate">{minusPath}</div>
              <audio controls src={minusPath} className="w-full h-9" />
            </div>
          ) : (
            <div className="text-xs text-gray-400">Минусовка не загружена</div>
          )}
          {canEdit && (
            <label className="btn-secondary btn-sm cursor-pointer inline-block">
              {uploadingMinus ? 'Загрузка...' : minusPath ? 'Заменить минусовку' : '+ Загрузить минусовку'}
              <input
                type="file"
                accept=".mp3,.wav,.kar,audio/*"
                className="hidden"
                disabled={uploadingMinus}
                onChange={handleUploadMinus}
              />
            </label>
          )}
        </div>

        {!isHost && (
          <div className="p-4 rounded-lg border bg-gray-50 space-y-2">
            <div className="font-medium text-sm text-gray-800">
              🎬 Караоке-видеоклип (.mp4, .webm)
            </div>
            {videoClipPath ? (
              <div className="space-y-2">
                <div className="text-xs text-green-700 truncate">✅ Загружен: {videoClipPath}</div>
                <video src={videoClipPath} controls className="w-full max-h-28 rounded bg-black" />
              </div>
            ) : (
              <div className="text-xs text-gray-400">
                Готовое караоке-видео со встроенными словами (заменяет .lrc)
              </div>
            )}
            {canEdit && (
              <label className="btn-secondary btn-sm cursor-pointer inline-block">
                {uploadingVideo ? 'Загрузка...' : videoClipPath ? 'Заменить видео' : '+ Загрузить видео'}
                <input
                  type="file"
                  accept=".mp4,.webm,video/mp4,video/webm"
                  className="hidden"
                  disabled={uploadingVideo}
                  onChange={handleUploadVideo}
                />
              </label>
            )}
          </div>
        )}

        <div className="p-4 rounded-lg border bg-gray-50 space-y-2">
          <div className="font-medium text-sm text-gray-800">
            🎹 MIDI-эталон для оценки вокала ИИ (.mid, .midi, .kar)
          </div>
          {midiFullPath ? (
            <div className="text-xs text-green-700 truncate">✅ Загружен: {midiFullPath}</div>
          ) : (
            <div className="text-xs text-amber-600">
              Без MIDI-файла ИИ не сможет оценить попадание в ноты
            </div>
          )}
          {canEdit && (
            <div className="flex flex-wrap gap-2">
              <label className="btn-secondary btn-sm cursor-pointer inline-block">
                {uploadingMidi ? 'Загрузка...' : midiFullPath ? 'Заменить MIDI' : '+ Загрузить MIDI'}
                <input
                  type="file"
                  accept=".mid,.midi,.kar"
                  className="hidden"
                  disabled={uploadingMidi}
                  onChange={handleUploadMidi}
                />
              </label>
              {effectiveVocalsUrl && (
                <button
                  type="button"
                  disabled={generatingMidi}
                  onClick={handleGenerateMidiFromVocals}
                  className="btn-secondary btn-sm"
                  title="Быстро создать MIDI за 5 секунд из уже извлечённой а-капеллы"
                >
                  {generatingMidi ? '⏳ Генерация MIDI...' : '🪄 Из а-капеллы'}
                </button>
              )}
            </div>
          )}

        </div>
      </div>
      {/* Визуальный редактор субтитров */}
      <div className="border-t pt-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-medium text-sm text-gray-900">
              📜 Синхронизированные слова песни (.lrc / .srt / .kar)
            </div>
            {subtitlePath && (
              <div className="text-xs text-gray-500">Файл: {subtitlePath}</div>
            )}
          </div>

          {canEdit && (
            <div className="flex flex-wrap gap-2">
              {(effectiveVocalsUrl || fullTrackPath) && (
                <div className="inline-flex items-center gap-1.5">
                  <select
                    value={alignLang}
                    onChange={(e) => setAlignLang(e.target.value as 'ru' | 'en')}
                    disabled={aligning}
                    className="select py-1.5 px-2 text-xs font-semibold w-auto"
                    title="Язык вокала для распознавания и синхронизации"
                  >
                    <option value="ru">🇷🇺 RU</option>
                    <option value="en">🇬🇧 EN</option>
                  </select>
                  <button
                    type="button"
                    disabled={aligning}
                    onClick={handleAlignLyrics}
                    className="btn-primary btn-sm"
                  >
                    {aligning
                      ? '⏳ Синхронизация слов...'
                      : '🎯 Синхронизировать слова по а-капелле'}
                  </button>
                </div>
              )}

              <label className="btn-secondary btn-sm cursor-pointer">
                {uploadingSub ? 'Загрузка...' : '📂 Импорт .lrc / .srt / .kar'}
                <input
                  type="file"
                  accept=".lrc,.srt,.kar,.txt"
                  className="hidden"
                  disabled={uploadingSub}
                  onChange={handleUploadSubtitleFile}
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  if (!rawTextMode) {
                    setRawDraft(serializeEnhancedLrc(lines));
                  }
                  setRawTextMode(!rawTextMode);
                }}
                className="btn-secondary btn-sm"
              >
                {rawTextMode ? '🎛️ В визуальный редактор' : '✏️ Вставить / править текст'}
              </button>
            </div>
          )}
        </div>

        {rawTextMode ? (
          <div className="space-y-2">
            <textarea
              rows={10}
              className="textarea font-mono text-sm"
              placeholder="Вставьте текст песни построчно (каждая фраза с новой строки)..."
              value={rawDraft}
              onChange={(e) => setRawDraft(e.target.value)}
            />
            <button type="button" onClick={applyRawTextToLines} className="btn-primary btn-sm">
              Применить строки для разметки таймкодов
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {previewSrc ? (
              <div className="p-3 rounded-lg bg-slate-900 text-white space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-slate-300">
                    1. Запустите плеер → 2. Нажимайте «Отметить строку» или запустите пословную ИИ-синхронизацию
                  </span>
                  <span className="font-mono text-sm text-amber-300 font-bold">
                    {formatLrcTag(currentPlaySec)}
                  </span>
                </div>
                <audio
                  ref={audioRef}
                  controls
                  src={previewSrc}
                  onTimeUpdate={(e) => setCurrentPlaySec(e.currentTarget.currentTime)}
                  className="w-full h-9"
                />
                {canEdit && lines.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleStampCurrentLine}
                      className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm shadow"
                    >
                      ⏱ Отметить строку #{activeCursor + 1} ({formatLrcTag(currentPlaySec)})
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveCursor(0)}
                      className="px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-xs"
                    >
                      В начало списка
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="text-xs text-amber-700 bg-amber-50 p-2.5 rounded border border-amber-200">
                Загрузите MP3 или минусовку выше, чтобы удобно расставлять таймкоды под музыку.
              </div>
            )}

            {lines.length === 0 ? (
              <div className="text-xs text-gray-400 py-4 text-center border rounded-lg">
                Текст песни пока пуст. Нажмите «✏️ Вставить / править текст» или запустите ИИ-синхронизацию.
              </div>
            ) : (
              <div className="max-h-80 overflow-y-auto border rounded-lg divide-y bg-white">
                {lines.map((line, idx) => {
                  const isCursor = idx === activeCursor;
                  const isPlayingNow = idx === playingIdx;
                  return (
                    <div
                      key={idx}
                      onClick={() => setActiveCursor(idx)}
                      className={`px-3 py-2 flex items-center justify-between gap-3 cursor-pointer text-sm ${
                        isPlayingNow
                          ? 'bg-amber-50 font-bold text-amber-900'
                          : isCursor
                            ? 'bg-blue-50'
                            : 'hover:bg-gray-50'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="text-xs text-gray-400 w-6 shrink-0">{idx + 1}.</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSeekToLine(line.timeSec);
                          }}
                          className={`px-2 py-0.5 rounded font-mono text-xs shrink-0 ${
                            line.timeSec !== null
                              ? 'bg-indigo-100 text-indigo-800 hover:bg-indigo-200'
                              : 'bg-gray-100 text-gray-400'
                          }`}
                          title="Перемотать плеер на эту строку"
                        >
                          {line.timeSec !== null ? formatLrcTag(line.timeSec) : '[--:--.--]'}
                        </button>
                        {line.words.length > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold shrink-0">
                            пословно ({line.words.length})
                          </span>
                        )}
                        <span className="truncate">{line.text}</span>
                      </div>
                      {canEdit && line.timeSec !== null && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleClearLineTime(idx);
                          }}
                          className="text-xs text-gray-400 hover:text-red-600 px-1"
                          title="Сбросить таймкод"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {canEdit && lines.length > 0 && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleSaveSynchronizedLyrics}
                  disabled={savingLrc}
                  className="btn-primary"
                >
                  {savingLrc ? 'Сохранение...' : '💾 Сохранить синхронизированный текст'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
