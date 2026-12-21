/**
 * VoiceKaraokeEditor — загрузка минусовки, MIDI и визуальный таймкод-редактор субтитров (.lrc/.srt/.kar).
 */

import { useState, useRef, useEffect } from 'react';
import { api } from '../../../shared/utils/api';

interface SyncLine {
  timeSec: number | null;
  text: string;
}

interface VoiceKaraokeEditorProps {
  trackId: number;
  canEdit: boolean;
  isHost: boolean;
  fullTrackPath: string | null;
  minusPath: string | null;
  midiFullPath: string | null;
  subtitlePath: string | null;
  initialSubtitleContent: string | null;
  onUpdated: () => void;
}

function formatLrcTag(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const hundredths = Math.floor((safe - Math.floor(safe)) * 100);
  return `[${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}]`;
}

function parseToSyncLines(raw: string | null): SyncLine[] {
  if (!raw) return [];
  const normalized = raw.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  if (normalized.includes('-->')) {
    const blocks = normalized.split(/\n\s*\n/);
    const out: SyncLine[] = [];
    for (const b of blocks) {
      const lines = b.split('\n').map((l) => l.trim()).filter(Boolean);
      const tIdx = lines.findIndex((l) => l.includes('-->'));
      if (tIdx !== -1) {
        const m = lines[tIdx].match(/(\d{1,2}):(\d{2}):(\d{2})[.,](\d{1,3})/);
        if (m) {
          const timeSec =
            parseInt(m[1], 10) * 3600 +
            parseInt(m[2], 10) * 60 +
            parseInt(m[3], 10) +
            parseInt(m[4].padEnd(3, '0').slice(0, 3), 10) / 1000;
          const text = lines.slice(tIdx + 1).join(' ').replace(/<[^>]+>/g, '').trim();
          if (text) out.push({ timeSec, text });
        }
      }
    }
    if (out.length > 0) return out;
  }

  return normalized
    .split('\n')
    .map((line) => {
      const m = line.match(/^\[(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?\]\s*(.*)$/);
      if (m) {
        const min = parseInt(m[1], 10);
        const sec = parseInt(m[2], 10);
        const msStr = (m[3] || '0').padEnd(3, '0').slice(0, 3);
        return {
          timeSec: min * 60 + sec + parseInt(msStr, 10) / 1000,
          text: m[4].trim(),
        };
      }
      return { timeSec: null, text: line.trim() };
    })
    .filter((l) => l.text.length > 0);
}

export default function VoiceKaraokeEditor({
  trackId,
  canEdit,
  isHost,
  fullTrackPath,
  minusPath,
  midiFullPath,
  subtitlePath,
  initialSubtitleContent,
  onUpdated,
}: VoiceKaraokeEditorProps) {
  const [uploadingMinus, setUploadingMinus] = useState(false);
  const [uploadingMidi, setUploadingMidi] = useState(false);
  const [uploadingSub, setUploadingSub] = useState(false);
  const [savingLrc, setSavingLrc] = useState(false);

  // Состояние визуального редактора строк
  const [rawTextMode, setRawTextMode] = useState(false);
  const [rawDraft, setRawDraft] = useState(initialSubtitleContent || '');
  const [lines, setLines] = useState<SyncLine[]>(() => parseToSyncLines(initialSubtitleContent));
  const [activeCursor, setActiveCursor] = useState(0);
  const [currentPlaySec, setCurrentPlaySec] = useState(0);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const previewSrc = minusPath || fullTrackPath;

  useEffect(() => {
    setRawDraft(initialSubtitleContent || '');
    setLines(parseToSyncLines(initialSubtitleContent));
    setActiveCursor(0);
  }, [initialSubtitleContent]);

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
        setLines(parseToSyncLines(res.data.subtitle_content));
      }
      onUpdated();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Ошибка загрузки файла субтитров');
    } finally {
      setUploadingSub(false);
    }
  };
  const applyRawTextToLines = () => {
    const parsed = parseToSyncLines(rawDraft);
    setLines(parsed);
    setActiveCursor(0);
    setRawTextMode(false);
  };

  const handleStampCurrentLine = () => {
    if (lines.length === 0) return;
    const now = audioRef.current ? audioRef.current.currentTime : currentPlaySec;
    const rounded = Math.round(now * 100) / 100;

    setLines((prev) =>
      prev.map((item, idx) => (idx === activeCursor ? { ...item, timeSec: rounded } : item))
    );
    if (activeCursor < lines.length - 1) {
      setActiveCursor((c) => c + 1);
    }
  };

  const handleClearLineTime = (idx: number) => {
    setLines((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, timeSec: null } : item))
    );
  };

  const handleSeekToLine = (sec: number | null) => {
    if (sec === null || !audioRef.current) return;
    audioRef.current.currentTime = sec;
    setCurrentPlaySec(sec);
    audioRef.current.play().catch(() => {});
  };

  const handleSaveSynchronizedLyrics = async () => {
    const lrcString = lines
      .map((l) => (l.timeSec !== null ? `${formatLrcTag(l.timeSec)} ${l.text}` : l.text))
      .join('\n');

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
        <p className="text-xs text-gray-500 mt-0.5">
          Загрузите минусовку и расставьте таймкоды появления строк песни под музыку
        </p>
      </div>

      {/* Блок загрузки файлов: Минусовка и MIDI */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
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
                    const currentAsText = lines
                      .map((l) => (l.timeSec !== null ? `${formatLrcTag(l.timeSec)} ${l.text}` : l.text))
                      .join('\n');
                    setRawDraft(currentAsText);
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
                    1. Запустите плеер → 2. Нажимайте «Отметить строку» в момент начала каждой фразы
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
                Текст песни пока пуст. Нажмите «✏️ Вставить / править текст» или импортируйте .lrc / .srt / .kar.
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
