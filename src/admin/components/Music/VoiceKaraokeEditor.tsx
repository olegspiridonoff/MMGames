/**
 * VoiceKaraokeEditor — загрузка минусовки, MIDI, визуальный таймкод-редактор и пословный таймлайн субтитров.
 */

import { useState, useRef, useEffect } from 'react';
import { api } from '../../../shared/utils/api';
import {
  LrcLine,
  formatLrcTag,
  parseEnhancedLrc,
  serializeEnhancedLrc,
} from '../../../shared/utils/lrcParser';
import LineWordTimeline from './LineWordTimeline';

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
  const [showLrclibModal, setShowLrclibModal] = useState(false);
  const [lrclibQuery, setLrclibQuery] = useState('');
  const [searchingLrclib, setSearchingLrclib] = useState(false);
  const [extractedVocalsUrl, setExtractedVocalsUrl] = useState<string | null>(null);

  const [generatingMidi, setGeneratingMidi] = useState(false);
  const [showMidiTuning, setShowMidiTuning] = useState(false);
  const [midiMedianMs, setMidiMedianMs] = useState(220);
  const [midiMinNoteMs, setMidiMinNoteMs] = useState(240);
  const [midiSensitivity, setMidiSensitivity] = useState(75);
  const [midiQuantizeMs, setMidiQuantizeMs] = useState(30);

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

  const [previewMode, setPreviewMode] = useState<'full' | 'minus' | 'video'>('full');
  const [expandedTimelineIdx, setExpandedTimelineIdx] = useState<number | null>(null);
  const [editingLineTextIdx, setEditingLineTextIdx] = useState<number | null>(null);
  const [editingLineTextDraft, setEditingLineTextDraft] = useState('');

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lineRowRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [isAudioPlaying, setIsAudioPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);

  const previewSrc =
    previewMode === 'video'
      ? videoClipPath || fullTrackPath || minusPath
      : previewMode === 'full'
        ? fullTrackPath || minusPath
        : minusPath || fullTrackPath;

  useEffect(() => {
    setRawDraft(initialSubtitleContent || '');
    setLines(parseEnhancedLrc(initialSubtitleContent));
    setActiveCursor(0);
    setExpandedTimelineIdx(null);
    setEditingLineTextIdx(null);
    setEditingLineTextDraft('');
  }, [initialSubtitleContent]);

  const getActiveMediaEl = (): HTMLMediaElement | null =>
    previewMode === 'video' ? videoRef.current : audioRef.current;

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

  const handleAlignLyrics = async (forceTranscribe = false) => {
    if (!effectiveVocalsUrl && !fullTrackPath) return;
    const confirmMsg = forceTranscribe
      ? 'Распознать текст и таймкоды с нуля по а-капелле через Whisper? Текущий текст в редакторе будет заменён.'
      : 'Запустить пословную синхронизацию текста песни по а-капелле через ИИ (stable-ts)? Если текст уже введён — он будет привязан по словам; если пуст — распознается автоматически.';
    if (!confirm(confirmMsg)) {
      return;
    }

    setAligning(true);
    try {
      const currentText = forceTranscribe
        ? ''
        : rawTextMode
          ? rawDraft
          : lines.length > 0
            ? serializeEnhancedLrc(lines)
            : rawDraft;

      const startRes = await api.post<{ job_id: string }>(`/music-tracks/${trackId}/align-lyrics`, {
        lyrics_text: currentText,
        language: alignLang,
        force_transcribe: forceTranscribe,
      });
      const jobId = startRes.data?.job_id;
      if (!jobId) throw new Error('Сервер не вернул ID задачи синхронизации');

      const resultData = await new Promise<{ subtitle_content?: string; word_count?: number }>(
        (resolve, reject) => {
          let attempts = 0;
          const timer = window.setInterval(async () => {
            attempts += 1;
            if (attempts > 90) {
              window.clearInterval(timer);
              reject(new Error('Превышено время ожидания (3 мин). Проверьте align_lyrics.log'));
              return;
            }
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

  const openLrclibSearch = () => {
    const defaultQ = [trackArtist, trackTitle].filter(Boolean).join(' - ');
    setLrclibQuery(defaultQ);
    setShowLrclibModal(true);
  };

  const handleSearchLrclib = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const q = lrclibQuery.trim();
    if (!q) return;

    setSearchingLrclib(true);
    try {
      const res = await api.post<{
        found: boolean;
        lrc: string;
        is_synced: boolean;
      }>(`/music-tracks/${trackId}/search-lrclib`, { query: q });

      const payload = res.data;
      if (!payload || !payload.found || !payload.lrc) {
        alert(`По запросу «${q}» субтитры в LRCLIB не найдены. Попробуйте изменить написание исполнителя или названия.`);
        return;
      }

      const hasExisting = lines.length > 0 || rawDraft.trim() !== '';
      if (
        hasExisting &&
        !confirm('Заменить текущий текст в редакторе найденными субтитрами из LRCLIB?')
      ) {
        return;
      }

      setRawDraft(payload.lrc);
      setLines(parseEnhancedLrc(payload.lrc));
      setRawTextMode(false);
      setActiveCursor(0);
      setExpandedTimelineIdx(null);
      setShowLrclibModal(false);

      alert(
        payload.is_synced
          ? 'Готово! Синхронизированные субтитры (.lrc) загружены в редактор. При необходимости нажмите «Синхронизировать слова по а-капелле», чтобы разбить строки по словам.'
          : 'Найден обычный текст песни (без таймкодов) и загружен в редактор. Нажмите «Синхронизировать слова по а-капелле», чтобы расставить таймкоды.'
      );
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Ошибка поиска субтитров в LRCLIB');
    } finally {
      setSearchingLrclib(false);
    }
  };

  const handleGenerateMidiFromVocals = async () => {
    if (!effectiveVocalsUrl) return;
    setGeneratingMidi(true);
    try {
      const res = await api.post<{ note_count?: number }>(
        `/music-tracks/${trackId}/midi/from-vocals`,
        {
          median_ms: midiMedianMs,
          min_note_ms: midiMinNoteMs,
          sensitivity: midiSensitivity,
          quantize_ms: midiQuantizeMs,
        }
      );
      onUpdated();
      alert(`MIDI-эталон перегенерирован из а-капеллы! Извлечено нот: ${res.data?.note_count || 0}.`);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Ошибка генерации MIDI из а-капеллы');
    } finally {
      setGeneratingMidi(false);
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
    setExpandedTimelineIdx(null);
    setEditingLineTextIdx(null);
    setEditingLineTextDraft('');
    setRawTextMode(false);
  };

  const handleStampCurrentLine = () => {
    if (lines.length === 0) return;
    const media = getActiveMediaEl();
    const now = media ? media.currentTime : currentPlaySec;
    const rounded = Math.round(now * 100) / 100;

    setLines((prev) =>
      prev.map((item, idx) =>
        idx === activeCursor ? { ...item, timeSec: rounded, endSec: null, words: [] } : item
      )
    );
    if (activeCursor < lines.length - 1) {
      setActiveCursor((c) => c + 1);
    }
  };


  const handleShiftFromFirstLine = () => {
    if (lines.length === 0) return;
    const media = getActiveMediaEl();
    const rawNow = media ? media.currentTime : currentPlaySec;
    const targetTime = Math.round(rawNow * 100) / 100;

    const firstIdx = lines.findIndex((l) => l.timeSec !== null);
    if (firstIdx < 0) {
      alert('Сначала загрузите таймкоды (например, из LRCLIB) или отметьте 1-ю строку.');
      return;
    }

    const baseTime = lines[firstIdx].timeSec!;
    const delta = Math.round((targetTime - baseTime) * 100) / 100;
    if (Math.abs(delta) < 0.01) return;

    setLines((prev) =>
      prev.map((line) => {
        if (line.timeSec === null) return line;
        const newStart = Math.max(0, Math.round((line.timeSec + delta) * 100) / 100);
        const newEnd =
          line.endSec !== null && line.endSec !== undefined
            ? Math.max(newStart + 0.1, Math.round((line.endSec + delta) * 100) / 100)
            : null;
        const shiftedWords = line.words.map((w) => ({
          ...w,
          timeSec: Math.max(newStart, Math.round((w.timeSec + delta) * 100) / 100),
          endSec:
            w.endSec !== undefined
              ? Math.max(newStart + 0.05, Math.round((w.endSec + delta) * 100) / 100)
              : undefined,
        }));
        return {
          ...line,
          timeSec: newStart,
          endSec: newEnd,
          words: shiftedWords,
        };
      })
    );
    setActiveCursor(firstIdx);
  };

  const handleClearLineTime = (idx: number) => {
    setLines((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, timeSec: null, endSec: null, words: [] } : item))
    );
    if (expandedTimelineIdx === idx) {
      setExpandedTimelineIdx(null);
    }
  };

  const handleInsertLineAfter = (afterIdx: number) => {
    const newLine: LrcLine = { timeSec: null, endSec: null, text: 'Новая строка', words: [] };
    const insertIdx = lines.length === 0 ? 0 : Math.min(afterIdx + 1, lines.length);

    setLines((prev) => {
      if (prev.length === 0) return [newLine];
      const next = [...prev];
      next.splice(Math.min(afterIdx + 1, prev.length), 0, newLine);
      return next;
    });
    setActiveCursor(insertIdx);
    setExpandedTimelineIdx(null);
  };

  const handleDeleteLine = (idxToDelete: number) => {
    if (idxToDelete < 0 || idxToDelete >= lines.length) return;

    const nextLines = lines.filter((_, i) => i !== idxToDelete);
    setLines(nextLines);
    setActiveCursor(Math.max(0, Math.min(idxToDelete, nextLines.length - 1)));

    setExpandedTimelineIdx((prev) => {
      if (prev === null) return null;
      if (prev === idxToDelete) return null;
      return prev > idxToDelete ? prev - 1 : prev;
    });

    if (editingLineTextIdx === idxToDelete) {
      setEditingLineTextIdx(null);
      setEditingLineTextDraft('');
    } else if (editingLineTextIdx !== null && editingLineTextIdx > idxToDelete) {
      setEditingLineTextIdx(editingLineTextIdx - 1);
    }
  };

  const startEditLineText = (idx: number) => {
    setEditingLineTextIdx(idx);
    setEditingLineTextDraft(lines[idx]?.text ?? '');
  };

  const cancelEditLineText = () => {
    setEditingLineTextIdx(null);
    setEditingLineTextDraft('');
  };

  const saveEditedLineText = () => {
    const idx = editingLineTextIdx;
    if (idx === null) return;
    const current = lines[idx];
    if (!current) {
      cancelEditLineText();
      return;
    }

    const nextText = editingLineTextDraft.trim();
    if (nextText !== current.text) {
      setLines((prev) =>
        prev.map((item, i) => (i === idx ? { ...item, text: nextText, words: [] } : item))
      );
    }
    cancelEditLineText();
  };

  const handleSeekToLine = (sec: number | null) => {
    const media = getActiveMediaEl();
    if (sec === null || !media) return;
    media.currentTime = sec;
    setCurrentPlaySec(sec);
    media.play().catch(() => {});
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

  const handleCancelChanges = () => {
    if (!confirm('Действительно отменить?')) return;
    setRawDraft(initialSubtitleContent || '');
    setLines(parseEnhancedLrc(initialSubtitleContent));
    setExpandedTimelineIdx(null);
    setEditingLineTextIdx(null);
    setEditingLineTextDraft('');
    setRawTextMode(false);
  };

  let playingIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].timeSec;
    if (t !== null && t <= currentPlaySec) {
      playingIdx = i;
    }
  }

  useEffect(() => {
    const media = getActiveMediaEl();
    if (media) {
      media.playbackRate = playbackRate;
    }
  }, [playbackRate, previewSrc, previewMode]);

  useEffect(() => {
    if (!isAudioPlaying || playingIdx < 0) return;
    setActiveCursor(playingIdx);
    setExpandedTimelineIdx(playingIdx);
    const rowEl = lineRowRefs.current[playingIdx];
    if (rowEl) {
      rowEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [isAudioPlaying, playingIdx]);

  const togglePlayPause = () => {
    const media = getActiveMediaEl();
    if (!media) return;
    if (media.paused) {
      media.play().catch(() => {});
    } else {
      media.pause();
    }
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      if (!getActiveMediaEl()) return;
      e.preventDefault();
      togglePlayPause();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });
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
                <>
                  <button
                    type="button"
                    disabled={generatingMidi}
                    onClick={handleGenerateMidiFromVocals}
                    className="btn-secondary btn-sm"
                    title="Быстро создать MIDI из уже извлечённой а-капеллы"
                  >
                    {generatingMidi ? '⏳ Генерация...' : '🪄 Из а-капеллы'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowMidiTuning((v) => !v)}
                    className="btn-secondary btn-sm"
                    title="Настроить параметры распознавания нот"
                  >
                    🎛️
                  </button>
                </>
              )}
            </div>
          )}

          {canEdit && effectiveVocalsUrl && showMidiTuning && (
            <div className="pt-2 border-t border-gray-200 space-y-2.5 text-xs">
              <div>
                <div className="flex justify-between text-gray-700">
                  <span>Медианный фильтр (сглаживание):</span>
                  <span className="font-mono font-bold">{midiMedianMs} мс</span>
                </div>
                <input
                  type="range"
                  min={60}
                  max={400}
                  step={20}
                  value={midiMedianMs}
                  onChange={(e) => setMidiMedianMs(Number(e.target.value))}
                  className="w-full accent-indigo-600"
                />
              </div>

              <div>
                <div className="flex justify-between text-gray-700">
                  <span>Мин. длительность ноты:</span>
                  <span className="font-mono font-bold">{midiMinNoteMs} мс</span>
                </div>
                <input
                  type="range"
                  min={80}
                  max={500}
                  step={20}
                  value={midiMinNoteMs}
                  onChange={(e) => setMidiMinNoteMs(Number(e.target.value))}
                  className="w-full accent-indigo-600"
                />
              </div>

              <div>
                <div className="flex justify-between text-gray-700">
                  <span>Чувствительность к тихому вокалу:</span>
                  <span className="font-mono font-bold">{midiSensitivity}%</span>
                </div>
                <input
                  type="range"
                  min={15}
                  max={90}
                  step={5}
                  value={midiSensitivity}
                  onChange={(e) => setMidiSensitivity(Number(e.target.value))}
                  className="w-full accent-indigo-600"
                />
              </div>

              <div>
                <div className="flex justify-between text-gray-700">
                  <span>Квантование (0 = без привязки к сетке):</span>
                  <span className="font-mono font-bold">{midiQuantizeMs} мс</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={120}
                  step={10}
                  value={midiQuantizeMs}
                  onChange={(e) => setMidiQuantizeMs(Number(e.target.value))}
                  className="w-full accent-indigo-600"
                />
              </div>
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
              <button
                type="button"
                onClick={openLrclibSearch}
                className="btn-secondary btn-sm"
              >
                🔍 Найти субтитры в LRCLIB
              </button>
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
                    onClick={() => handleAlignLyrics(false)}
                    className="btn-primary btn-sm"
                  >
                    {aligning
                      ? '⏳ Синхронизация слов...'
                      : '🎯 Синхронизировать слова по а-капелле'}
                  </button>
                  <button
                    type="button"
                    disabled={aligning}
                    onClick={() => handleAlignLyrics(true)}
                    className="btn-secondary btn-sm"
                    title="Распознать текст и слова с нуля через Whisper, игнорируя текущий текст"
                  >
                    🔄 С нуля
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

        {canEdit && showLrclibModal && (
          <form
            onSubmit={handleSearchLrclib}
            className="p-3 rounded-lg bg-indigo-50 border border-indigo-200 flex flex-wrap items-center gap-2"
          >
            <span className="text-xs font-semibold text-indigo-950">
              Поиск в базе LRCLIB:
            </span>
            <input
              type="text"
              value={lrclibQuery}
              onChange={(e) => setLrclibQuery(e.target.value)}
              placeholder="Исполнитель - Название песни"
              className="input py-1.5 px-3 text-sm flex-1 min-w-[220px]"
              autoFocus
            />
            <button
              type="submit"
              disabled={searchingLrclib || !lrclibQuery.trim()}
              className="btn-primary btn-sm"
            >
              {searchingLrclib ? '⏳ Поиск...' : 'Найти и подставить'}
            </button>
            <button
              type="button"
              onClick={() => setShowLrclibModal(false)}
              className="btn-secondary btn-sm"
            >
              Закрыть
            </button>
          </form>
        )}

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
                    1. Запустите плеер (Пробел) → 2. Отмечайте строки или сдвиньте старт 1-й строки
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex items-center gap-1 bg-slate-800 px-1.5 py-0.5 rounded-lg text-xs">
                      <span className="text-slate-400 px-1">Скорость:</span>
                      {[0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((rate) => (
                        <button
                          key={rate}
                          type="button"
                          onClick={() => setPlaybackRate(rate)}
                          className={`px-1.5 py-0.5 rounded font-mono transition ${
                            playbackRate === rate
                              ? 'bg-amber-400 text-slate-950 font-bold'
                              : 'text-slate-300 hover:bg-slate-700'
                          }`}
                        >
                          {rate}x
                        </button>
                      ))}
                    </div>

                    {(fullTrackPath || minusPath || videoClipPath) && (
                      <div className="inline-flex rounded-lg bg-slate-800 p-0.5 text-xs">
                        {fullTrackPath && (
                          <button
                            type="button"
                            onClick={() => setPreviewMode('full')}
                            className={`px-2 py-0.5 rounded-md transition ${
                              previewMode === 'full'
                                ? 'bg-indigo-600 text-white font-semibold'
                                : 'text-slate-300 hover:text-white'
                            }`}
                          >
                            🎤 Со словами
                          </button>
                        )}
                        {minusPath && (
                          <button
                            type="button"
                            onClick={() => setPreviewMode('minus')}
                            className={`px-2 py-0.5 rounded-md transition ${
                              previewMode === 'minus'
                                ? 'bg-indigo-600 text-white font-semibold'
                                : 'text-slate-300 hover:text-white'
                            }`}
                          >
                            🎶 Минус
                          </button>
                        )}
                        {videoClipPath && (
                          <button
                            type="button"
                            onClick={() => setPreviewMode('video')}
                            className={`px-2 py-0.5 rounded-md transition ${
                              previewMode === 'video'
                                ? 'bg-indigo-600 text-white font-semibold'
                                : 'text-slate-300 hover:text-white'
                            }`}
                          >
                            🎬 Видеоклип
                          </button>
                        )}
                      </div>
                    )}
                    <span className="font-mono text-sm text-amber-300 font-bold">
                      {formatLrcTag(currentPlaySec)}
                    </span>
                  </div>
                </div>

                {previewMode === 'video' && videoClipPath ? (
                  <video
                    ref={videoRef}
                    controls
                    src={videoClipPath}
                    onPlay={(e) => {
                      e.currentTarget.playbackRate = playbackRate;
                      setIsAudioPlaying(true);
                    }}
                    onPause={() => setIsAudioPlaying(false)}
                    onEnded={() => setIsAudioPlaying(false)}
                    onTimeUpdate={(e) => setCurrentPlaySec(e.currentTarget.currentTime)}
                    className="w-full max-h-60 rounded-lg bg-black"
                  />
                ) : (
                  <audio
                    ref={audioRef}
                    controls
                    src={previewSrc}
                    onPlay={(e) => {
                      e.currentTarget.playbackRate = playbackRate;
                      setIsAudioPlaying(true);
                    }}
                    onPause={() => setIsAudioPlaying(false)}
                    onEnded={() => setIsAudioPlaying(false)}
                    onTimeUpdate={(e) => setCurrentPlaySec(e.currentTarget.currentTime)}
                    className="w-full h-9"
                  />
                )}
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
                      onClick={handleShiftFromFirstLine}
                      className="px-3.5 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-sm shadow"
                      title="Сдвинуть весь таймлайн так, чтобы 1-я строка начиналась в текущей позиции плеера"
                    >
                      ⏩ Начало 1-й строки здесь ({formatLrcTag(currentPlaySec)})
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveCursor(0)}
                      className="px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-xs"
                    >
                      В начало списка
                    </button>
                    <button
                      type="button"
                      onClick={() => handleInsertLineAfter(activeCursor)}
                      className="px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm shadow"
                      title={`Вставить пустую строку после текущей #${activeCursor + 1}`}
                    >
                      ➕ Добавить строку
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
                <p className="mb-2">
                  Текст песни пока пуст. Нажмите «✏️ Вставить / править текст» или запустите ИИ-синхронизацию.
                </p>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => handleInsertLineAfter(0)}
                    className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm shadow"
                    title="Добавить первую строку текста"
                  >
                    ➕ Добавить первую строку
                  </button>
                )}
              </div>
            ) : (
              <div className="max-h-[34rem] overflow-y-auto border rounded-lg divide-y bg-white">
                {lines.map((line, idx) => {
                  const isCursor = idx === activeCursor;
                  const isPlayingNow = idx === playingIdx;
                  const isExpanded = expandedTimelineIdx === idx;

                  const nextLineStart =
                    idx + 1 < lines.length && lines[idx + 1].timeSec !== null
                      ? lines[idx + 1].timeSec
                      : null;

                  let fillPct = 0;
                  if (line.timeSec !== null) {
                    const endT = line.endSec ?? nextLineStart ?? line.timeSec + 3.0;
                    if (currentPlaySec >= endT) {
                      fillPct = isPlayingNow ? 100 : 0;
                    } else if (currentPlaySec > line.timeSec && endT > line.timeSec) {
                      fillPct = Math.min(
                        100,
                        Math.max(0, ((currentPlaySec - line.timeSec) / (endT - line.timeSec)) * 100)
                      );
                    }
                  }
                  return (
                    <div
                      key={idx}
                      ref={(el) => {
                        lineRowRefs.current[idx] = el;
                      }}
                      className="bg-white"
                    >
                      <div
                        onClick={() => {
                          setActiveCursor(idx);
                          if (line.timeSec !== null) {
                            setExpandedTimelineIdx(idx);
                          }
                        }}
                        style={
                          fillPct > 0
                            ? {
                                backgroundImage: `linear-gradient(90deg, rgba(251, 191, 36, 0.28) ${fillPct}%, rgba(251, 191, 36, 0.06) ${fillPct}%)`,
                              }
                            : undefined
                        }
                        className={`px-3 py-2 flex items-center justify-between gap-3 cursor-pointer text-sm transition-colors ${
                          isPlayingNow
                            ? 'font-bold text-amber-950'
                            : isCursor
                              ? 'bg-blue-50/70'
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
                          {canEdit && editingLineTextIdx === idx ? (
                            <input
                              type="text"
                              autoFocus
                              value={editingLineTextDraft}
                              onChange={(e) => setEditingLineTextDraft(e.target.value)}
                              onClick={(e) => e.stopPropagation()}
                              onBlur={saveEditedLineText}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  saveEditedLineText();
                                } else if (e.key === 'Escape') {
                                  e.preventDefault();
                                  cancelEditLineText();
                                }
                              }}
                              className="min-w-0 flex-1 px-2 py-0.5 rounded border border-indigo-400 bg-white text-sm text-slate-900 outline-none focus:border-indigo-600"
                              title="Enter — сохранить, Escape — отменить"
                            />
                          ) : (
                            <span className="truncate">{line.text}</span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {line.timeSec !== null && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpandedTimelineIdx(isExpanded ? null : idx);
                              }}
                              className={`px-2 py-0.5 rounded text-xs font-medium ${
                                isExpanded
                                  ? 'bg-slate-800 text-amber-300'
                                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                              }`}
                              title="Открыть визуальный таймлайн слов"
                            >
                              🎞 {isExpanded ? 'Скрыть' : 'Таймлайн'}
                            </button>
                          )}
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
                          {canEdit && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                startEditLineText(idx);
                              }}
                              className="text-xs text-gray-400 hover:text-indigo-600 px-1"
                              title="Изменить текст строки"
                            >
                              ✏️
                            </button>
                          )}
                          {canEdit && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleInsertLineAfter(idx);
                              }}
                              className="text-xs text-gray-400 hover:text-emerald-600 px-1"
                              title="Вставить пустую строку ниже"
                            >
                              ➕
                            </button>
                          )}
                          {canEdit && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteLine(idx);
                              }}
                              className="text-xs text-gray-400 hover:text-red-600 px-1"
                              title="Удалить строку из текста"
                            >
                              🗑
                            </button>
                          )}
                        </div>
                      </div>

                      {isExpanded && line.timeSec !== null && (
                        <LineWordTimeline
                          line={line}
                          lineIndex={idx}
                          nextLineStart={nextLineStart}
                          hasNextLine={idx + 1 < lines.length}
                          currentPlaySec={currentPlaySec}
                          isAudioPlaying={isAudioPlaying}
                          canEdit={canEdit}
                          onChangeLine={(updatedLine) => {
                            setLines((prev) =>
                              prev.map((item, i) => (i === idx ? updatedLine : item))
                            );
                          }}
                          onSplitNextLine={(cutSec) => {
                            setLines((prev) =>
                              prev.map((item, i) => {
                                if (i === idx) {
                                  const trimmedWords = item.words.map((w) => ({
                                    ...w,
                                    timeSec: Math.min(w.timeSec, Math.max(item.timeSec ?? 0, cutSec - 0.02)),
                                    endSec: w.endSec !== undefined ? Math.min(w.endSec, cutSec) : undefined,
                                  }));
                                  return { ...item, endSec: cutSec, words: trimmedWords };
                                }
                                if (i === idx + 1) {
                                  const delta = item.timeSec !== null ? cutSec - item.timeSec : 0;
                                  const shiftedWords = item.words.map((w) => ({
                                    ...w,
                                    timeSec: Math.max(cutSec, Math.round((w.timeSec + delta) * 100) / 100),
                                    endSec:
                                      w.endSec !== undefined
                                        ? Math.max(cutSec + 0.01, Math.round((w.endSec + delta) * 100) / 100)
                                        : undefined,
                                  }));
                                  return {
                                    ...item,
                                    timeSec: cutSec,
                                    endSec:
                                      item.endSec !== undefined && item.endSec !== null
                                        ? Math.max(cutSec + 0.2, Math.round((item.endSec + delta) * 100) / 100)
                                        : cutSec + 2.5,
                                    words: shiftedWords,
                                  };
                                }
                                return item;
                              })
                            );
                          }}
                          onSeek={(sec) => {
                            const media = getActiveMediaEl();
                            if (media) {
                              media.currentTime = sec;
                              setCurrentPlaySec(sec);
                            }
                          }}
                          onTogglePlay={togglePlayPause}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {canEdit && lines.length > 0 && (
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={handleCancelChanges}
                  disabled={savingLrc}
                  className="btn-secondary"
                >
                  ↩ Отменить
                </button>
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

