import { useState, useMemo, useEffect, useRef } from 'react';
import { api, type ApiError } from '../../../shared/utils/api';
import { buildVkEmbedUrl, buildVkSearchUrl, parseVkVideoRef } from '../../../shared/utils/vkVideo';

export interface VoiceTrackItem {
  id: number;
  title: string;
  artist: string;
  album?: string | null;
  release_year?: number | null;
  genre?: string | null;
  notes?: string | null;
  minus_path: string | null;
  full_track_path: string | null;
  video_clip_path: string | null;
  /** Ссылка на ролик в VK Видео (воспроизводится онлайн, пока клип не скачан локально). */
  vk_video_url?: string | null;
  midi_full_path: string | null;
  subtitle_path: string | null;
  lyrics_preview?: string | null;
  themes?: Array<{ id: number; name: string }>;
}

interface VoiceTrackPickerModalProps {
  isOpen: boolean;
  tracks: VoiceTrackItem[];
  selectedTrackId: number;
  onSelect: (track: VoiceTrackItem) => void;
  onClose: () => void;
}

// Расстояние Левенштейна для нечёткого поиска (а-ля Elasticsearch fuzziness)
function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const matrix: number[][] = Array.from({ length: b.length + 1 }, (_, i) => [i]);
  for (let j = 0; j <= a.length; j++) matrix[0][j] = j;

  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      const cost = b[i - 1] === a[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
    }
  }
  return matrix[b.length][a.length];
}

function normalizeStr(str: string): string {
  return str.toLowerCase().replace(/ё/g, 'е').trim();
}

/** Ошибки api.post приходят как ApiError, а не как Error. */
function formatApiError(err: unknown, fallback: string): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'object' && err !== null && 'message' in err) {
    return String((err as ApiError).message);
  }
  return fallback;
}

function computeElasticScore(track: VoiceTrackItem, queryTokens: string[]): number {
  if (queryTokens.length === 0) return 1;

  const title = normalizeStr(track.title || '');
  const artist = normalizeStr(track.artist || '');
  const album = normalizeStr(track.album || '');
  const genre = normalizeStr(track.genre || '');
  const year = track.release_year ? String(track.release_year) : '';
  const themeText = normalizeStr((track.themes || []).map((t) => t.name).join(' '));
  const lyrics = normalizeStr(track.lyrics_preview || '');
  const notes = normalizeStr(track.notes || '');

  const allWords = `${title} ${artist} ${album} ${genre} ${themeText} ${lyrics}`
    .split(/[^a-zа-я0-9]+/i)
    .filter((w) => w.length >= 2);

  let totalScore = 0;

  for (const token of queryTokens) {
    let tokenScore = 0;

    if (title.includes(token)) tokenScore += title.startsWith(token) ? 14 : 10;
    if (artist.includes(token)) tokenScore += artist.startsWith(token) ? 14 : 10;
    if (album.includes(token)) tokenScore += 5;
    if (genre.includes(token) || themeText.includes(token)) tokenScore += 6;
    if (year && year.includes(token)) tokenScore += 7;
    if (lyrics.includes(token)) tokenScore += 4;
    if (notes.includes(token)) tokenScore += 3;

    // Нечёткое совпадение слов (если нет точного вхождения и длина токена >= 4)
    if (tokenScore === 0 && token.length >= 4) {
      const maxDist = token.length >= 6 ? 2 : 1;
      for (const w of allWords) {
        if (Math.abs(w.length - token.length) <= maxDist && levenshtein(token, w) <= maxDist) {
          tokenScore += 3;
          break;
        }
      }
    }

    if (tokenScore === 0) {
      return 0; // Все слова запроса должны найтись с учётом нечёткости
    }
    totalScore += tokenScore;
  }

  return totalScore;
}
function HighlightText({ text, tokens }: { text: string; tokens: string[] }) {
  if (!tokens.length || !text) return <>{text}</>;
  const escaped = tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const regex = new RegExp(`(${escaped})`, 'gi');
  const parts = text.split(regex);

  return (
    <>
      {parts.map((part, i) =>
        tokens.some((t) => normalizeStr(part) === normalizeStr(t)) ? (
          <mark key={i} className="bg-amber-200 text-amber-950 rounded px-0.5">
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </>
  );
}

/**
 * Превью видеоклипа в плитке: по умолчанию кадр на ~25 с (первый кадр клипа обычно чёрный),
 * при наведении — проигрывание, при уходе — пауза и возврат к кадру превью.
 */
function TrackVideoPreview({ src }: { src: string }) {
  const previewTimeRef = useRef<number>(0);
  const isHoveredRef = useRef<boolean>(false);

  return (
    <video
      src={src}
      muted
      playsInline
      preload="metadata"
      onLoadedMetadata={(e) => {
        const video = e.currentTarget;
        const dur = video.duration;
        const target =
          Number.isFinite(dur) && dur > 32
            ? 25
            : Number.isFinite(dur) && dur > 4
              ? Math.max(1, dur * 0.35)
              : 0;
        previewTimeRef.current = target;
        if (!isHoveredRef.current && target > 0) {
          video.currentTime = target;
        }
      }}
      onMouseEnter={(e) => {
        isHoveredRef.current = true;
        e.currentTarget.play().catch(() => {});
      }}
      onMouseLeave={(e) => {
        isHoveredRef.current = false;
        e.currentTarget.pause();
        e.currentTarget.currentTime = previewTimeRef.current;
      }}
      className="w-full h-full object-cover opacity-90 group-hover:opacity-100 transition"
    />
  );
}

export default function VoiceTrackPickerModal({
  isOpen,
  tracks,
  selectedTrackId,
  onSelect,
  onClose,
}: VoiceTrackPickerModalProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedThemeId, setSelectedThemeId] = useState<string>('');
  const [selectedYear, setSelectedYear] = useState<string>('');
  const [selectedArtist, setSelectedArtist] = useState<string>('');
  const [mediaFilter, setMediaFilter] = useState<'all' | 'video' | 'minus' | 'midi' | 'lyrics'>('all');

  // Таб «VK Видео»: поиск, ссылка на ролик, метаданные и создание трека
  const [activeTab, setActiveTab] = useState<'local' | 'vk'>('local');
  const [vkSearch, setVkSearch] = useState('');
  const [vkUrl, setVkUrl] = useState('');
  const [vkArtist, setVkArtist] = useState('');
  const [vkTitle, setVkTitle] = useState('');
  const [vkMetaLoading, setVkMetaLoading] = useState(false);
  const [vkError, setVkError] = useState<string | null>(null);
  const [vkCreating, setVkCreating] = useState(false);
  const vkArtistManualRef = useRef(false);
  const vkTitleManualRef = useRef(false);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab('local');
    setVkError(null);
  }, [isOpen]);

  const voiceReadyTracks = useMemo(
    () =>
      tracks.filter(
        (t) =>
          Boolean(t.minus_path) ||
          Boolean(t.video_clip_path) ||
          Boolean(t.midi_full_path) ||
          Boolean(t.subtitle_path) ||
          Boolean(t.vk_video_url)
      ),
    [tracks]
  );

  const availableThemes = useMemo(() => {
    const map = new Map<number, string>();
    for (const t of voiceReadyTracks) {
      for (const th of t.themes || []) {
        map.set(th.id, th.name);
      }
    }
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  }, [voiceReadyTracks]);

  const availableYears = useMemo(() => {
    const set = new Set<number>();
    for (const t of voiceReadyTracks) {
      if (t.release_year) set.add(t.release_year);
    }
    return Array.from(set).sort((a, b) => b - a);
  }, [voiceReadyTracks]);

  const availableArtists = useMemo(() => {
    const set = new Set<string>();
    for (const t of voiceReadyTracks) {
      if (t.artist) set.add(t.artist);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ru'));
  }, [voiceReadyTracks]);

  const queryTokens = useMemo(
    () =>
      normalizeStr(searchQuery)
        .split(/\s+/)
        .filter((t) => t.length > 0),
    [searchQuery]
  );

  const filteredTracks = useMemo(() => {
    const scored: Array<{ track: VoiceTrackItem; score: number }> = [];

    for (const track of voiceReadyTracks) {
      if (selectedThemeId) {
        const tid = Number(selectedThemeId);
        if (!(track.themes || []).some((th) => th.id === tid)) continue;
      }
      if (selectedYear && String(track.release_year || '') !== selectedYear) {
        continue;
      }
      if (selectedArtist && track.artist !== selectedArtist) {
        continue;
      }
      if (mediaFilter === 'video' && !track.video_clip_path) continue;
      if (mediaFilter === 'minus' && !track.minus_path) continue;
      if (mediaFilter === 'midi' && !track.midi_full_path) continue;
      if (mediaFilter === 'lyrics' && !track.subtitle_path) continue;

      const score = computeElasticScore(track, queryTokens);
      if (score > 0) {
        scored.push({ track, score });
      }
    }

    if (queryTokens.length > 0) {
      scored.sort((a, b) => b.score - a.score);
    }
    return scored.map((item) => item.track);
  }, [
    voiceReadyTracks,
    selectedThemeId,
    selectedYear,
    selectedArtist,
    mediaFilter,
    queryTokens,
  ]);

  const vkRef = useMemo(() => parseVkVideoRef(vkUrl), [vkUrl]);
  const vkEmbedSrc = vkRef ? buildVkEmbedUrl(vkRef) : null;

  /** Очистка ссылки сбрасывает автозаполнение, чтобы следующая ссылка распозналась заново. */
  const resetVkMeta = (): void => {
    vkArtistManualRef.current = false;
    vkTitleManualRef.current = false;
    setVkArtist('');
    setVkTitle('');
  };

  /** Автозаполнение исполнителя и названия через yt-dlp; ручной ввод не перезаписывается. */
  useEffect(() => {
    if (!isOpen || activeTab !== 'vk' || !vkRef) return;

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setVkMetaLoading(true);
      setVkError(null);
      try {
        const res = await api.post<{ artist: string; title: string }>('/music-tracks/preview-vk', {
          vk_url: vkUrl.trim(),
        });
        if (cancelled) return;
        if (!vkArtistManualRef.current && res.data?.artist) setVkArtist(res.data.artist);
        if (!vkTitleManualRef.current && res.data?.title) setVkTitle(res.data.title);
      } catch (err: unknown) {
        if (!cancelled) {
          setVkError(formatApiError(err, 'Не удалось прочитать метаданные ролика из VK'));
        }
      } finally {
        if (!cancelled) setVkMetaLoading(false);
      }
    }, 450);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isOpen, activeTab, vkUrl, vkRef]);

  /** Создать трек с ссылкой VK и запустить фоновое скачивание клипа (без Demucs/Whisper). */
  const handleSelectVkVideo = async () => {
    if (!vkRef) {
      setVkError('Вставьте ссылку на ролик VK Видео или VK Клип');
      return;
    }
    const artist = vkArtist.trim();
    const title = vkTitle.trim();
    if (!artist || !title) {
      setVkError('Укажите исполнителя и название песни');
      return;
    }

    try {
      setVkCreating(true);
      setVkError(null);
      const res = await api.post<{ track: VoiceTrackItem }>('/music-tracks/create-from-vk', {
        vk_url: vkUrl.trim(),
        artist,
        title,
        full_pipeline: false,
      });
      const created = res.data?.track;
      if (!created) {
        setVkError('Сервер не вернул созданный трек');
        return;
      }
      onSelect(created);
      onClose();
    } catch (err: unknown) {
      setVkError(formatApiError(err, 'Не удалось создать трек из VK Видео'));
    } finally {
      setVkCreating(false);
    }
  };

  if (!isOpen) return null;

  const hasActiveFilters =
    Boolean(searchQuery) ||
    Boolean(selectedThemeId) ||
    Boolean(selectedYear) ||
    Boolean(selectedArtist) ||
    mediaFilter !== 'all';

  const resetFilters = () => {
    setSearchQuery('');
    setSelectedThemeId('');
    setSelectedYear('');
    setSelectedArtist('');
    setMediaFilter('all');
  };
  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-3 md:p-6">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-6xl h-[90vh] flex flex-col overflow-hidden">
        {/* Шапка */}
        <div className="px-6 py-4 border-b bg-gray-50 flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 className="text-xl font-bold text-gray-900">
              🎵 Выбор песни для исполнения («Шоу Голос»)
            </h2>
            <p className="text-xs text-gray-500 mt-0.5">
              {activeTab === 'local' ? (
                <>
                  Подготовленные треки (минусовка, видеоклип, MIDI, субтитры или ссылка VK):{' '}
                  <span className="font-semibold text-gray-800">
                    {filteredTracks.length} из {voiceReadyTracks.length}
                  </span>
                </>
              ) : (
                <>Вставьте ссылку на караоке-ролик из VK Видео — играем онлайн сразу, клип скачается в фоне</>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-lg border bg-white hover:bg-gray-100 text-gray-600 flex items-center justify-center font-bold"
            title="Закрыть (Esc)"
          >
            ✕
          </button>
        </div>

        {/* Табы источника песни */}
        <div className="px-6 pt-3 pb-3 border-b bg-gray-50 flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('local')}
            className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition ${
              activeTab === 'local'
                ? 'bg-purple-600 text-white shadow'
                : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-100'
            }`}
          >
            📁 Локально ({voiceReadyTracks.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('vk')}
            className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition ${
              activeTab === 'vk'
                ? 'bg-purple-600 text-white shadow'
                : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-100'
            }`}
          >
            🎬 VK Видео
          </button>
        </div>

        {/* Панель полнотекстового поиска и фильтров */}
        {activeTab === 'local' && (
        <div className="p-4 border-b bg-white space-y-3 shrink-0">
          <div className="relative">
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400">🔍</span>
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Полнотекстовый поиск: исполнитель, название, строчка из песни, альбом, год (допускаются опечатки)..."
              className="input w-full pl-10 pr-20 py-2.5 text-sm"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400 hover:text-gray-700"
              >
                Очистить
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
            <select
              value={selectedThemeId}
              onChange={(e) => setSelectedThemeId(e.target.value)}
              className="select text-xs"
            >
              <option value="">🎭 Все жанры / тематики</option>
              {availableThemes.map((th) => (
                <option key={th.id} value={th.id}>
                  {th.name}
                </option>
              ))}
            </select>

            <select
              value={selectedArtist}
              onChange={(e) => setSelectedArtist(e.target.value)}
              className="select text-xs"
            >
              <option value="">🎤 Все исполнители ({availableArtists.length})</option>
              {availableArtists.map((art) => (
                <option key={art} value={art}>
                  {art}
                </option>
              ))}
            </select>

            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="select text-xs"
            >
              <option value="">📅 Все годы</option>
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>

            <select
              value={mediaFilter}
              onChange={(e) =>
                setMediaFilter(e.target.value as 'all' | 'video' | 'minus' | 'midi' | 'lyrics')
              }
              className="select text-xs"
            >
              <option value="all">🎛 Все материалы</option>
              <option value="video">🎬 С видеоклипом</option>
              <option value="minus">🎶 С минусовкой</option>
              <option value="midi">🎹 С MIDI-эталоном</option>
              <option value="lyrics">📜 С текстом / суфлёром</option>
            </select>

            {hasActiveFilters ? (
              <button
                type="button"
                onClick={resetFilters}
                className="btn-secondary btn-sm justify-center"
              >
                Сбросить фильтры
              </button>
            ) : (
              <div className="flex items-center justify-center text-gray-400">
                Нажмите на плитку для выбора
              </div>
            )}
          </div>
        </div>
        )}

        {/* Сетка плиток треков */}
        {activeTab === 'local' && (
        <div className="flex-1 overflow-y-auto p-5 bg-gray-100/80">
          {filteredTracks.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center text-gray-500 p-8">
              <div className="text-4xl mb-2">🎼</div>
              <div className="font-semibold text-gray-700">Подходящие песни не найдены</div>
              <p className="text-xs mt-1 max-w-md">
                Попробуйте изменить поисковый запрос или убедитесь, что у нужного трека в фонотеке
                заполнена минусовка, видеоклип, MIDI или субтитры (блок 2.2).
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {filteredTracks.map((track) => {
                const isSelected = track.id === selectedTrackId;
                const snippet = track.lyrics_preview
                  ? track.lyrics_preview.split('\n').slice(0, 4).join('\n')
                  : null;

                return (
                  <div
                    key={track.id}
                    onClick={() => {
                      onSelect(track);
                      onClose();
                    }}
                    className={`group rounded-xl bg-white border-2 overflow-hidden cursor-pointer transition shadow-sm hover:shadow-md flex flex-col ${
                      isSelected
                        ? 'border-purple-600 ring-2 ring-purple-200'
                        : 'border-gray-200 hover:border-purple-400'
                    }`}
                  >
                    {/* Превью плитки: видеоклип или обложка с фрагментом текста */}
                    <div className="relative h-36 bg-gradient-to-br from-slate-900 via-purple-950 to-indigo-950 text-white overflow-hidden">
                      {track.video_clip_path ? (
                        <TrackVideoPreview src={track.video_clip_path} />
                      ) : snippet ? (
                        <div className="p-3 h-full flex flex-col justify-center text-center bg-black/20">
                          <div className="text-[11px] leading-snug text-purple-100/90 whitespace-pre-line line-clamp-4 italic">
                            <HighlightText text={snippet} tokens={queryTokens} />
                          </div>
                        </div>
                      ) : (
                        <div className="h-full flex flex-col items-center justify-center text-purple-300/70">
                          <span className="text-3xl">🎤</span>
                          <span className="text-[11px] mt-1">Готово к исполнению</span>
                        </div>
                      )}

                      {track.release_year && (
                        <span className="absolute top-2 right-2 px-2 py-0.5 rounded bg-black/65 text-[11px] font-mono text-amber-300">
                          {track.release_year}
                        </span>
                      )}

                      {isSelected && (
                        <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-purple-600 text-[11px] font-bold text-white shadow">
                          ✓ Выбрано
                        </span>
                      )}
                    </div>

                    {/* Подпись исполнителя, названия и бейджи материалов */}
                    <div className="p-3.5 flex-1 flex flex-col justify-between space-y-2.5">
                      <div>
                        <div className="text-xs font-semibold text-purple-700 truncate">
                          <HighlightText text={track.artist} tokens={queryTokens} />
                        </div>
                        <div className="font-bold text-sm text-gray-900 line-clamp-1 mt-0.5">
                          <HighlightText text={track.title} tokens={queryTokens} />
                        </div>
                        {track.themes && track.themes.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1.5">
                            {track.themes.slice(0, 2).map((th) => (
                              <span
                                key={th.id}
                                className="px-1.5 py-0.5 rounded bg-gray-100 text-gray-600 text-[10px]"
                              >
                                {th.name}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-1 pt-2 border-t border-gray-100 text-[10px] font-semibold">
                        {track.video_clip_path && (
                          <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700">
                            🎬 Видео
                          </span>
                        )}
                        {track.vk_video_url && (
                          <span className="px-1.5 py-0.5 rounded bg-sky-50 text-sky-700">
                            🎬 VK {track.video_clip_path ? '+ локально' : '(скачивается)'}
                          </span>
                        )}
                        {track.minus_path && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">
                            🎶 Минус
                          </span>
                        )}
                        {track.midi_full_path && (
                          <span className="px-1.5 py-0.5 rounded bg-purple-50 text-purple-700">
                            🎹 MIDI
                          </span>
                        )}
                        {track.subtitle_path && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800">
                            📜 Суфлёр
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        )}

        {/* Таб «VK Видео»: поиск, предпросмотр фирменным плеером и выбор ролика */}
        {activeTab === 'vk' && (
        <div className="flex-1 overflow-y-auto p-5 bg-gray-100/80 space-y-4">
          <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={vkSearch}
                onChange={(e) => setVkSearch(e.target.value)}
                placeholder="Поиск по VK Видео, например: Баста Сансара"
                className="input flex-1 min-w-[220px] text-sm"
              />
              <button
                type="button"
                onClick={() => window.open(buildVkSearchUrl(vkSearch), '_blank', 'noopener')}
                className="btn-primary btn-sm shrink-0"
                title="Каталог VK Видео нельзя открыть во фрейме — поиск открывается в новой вкладке"
              >
                Открыть поиск в VK Видео ↗
              </button>
            </div>

            <div className="relative">
              <input
                type="text"
                value={vkUrl}
                onChange={(e) => {
                  const next = e.target.value;
                  setVkUrl(next);
                  if (!next.trim()) {
                    resetVkMeta();
                    setVkError(null);
                  }
                }}
                placeholder="Ссылка на ролик: https://vkvideo.ru/video-12345_67890 или https://vk.com/clip-12345_67890"
                className="input w-full pr-20 text-sm font-mono"
              />
              {vkUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setVkUrl('');
                    setVkError(null);
                    resetVkMeta();
                  }}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400 hover:text-gray-700"
                >
                  Очистить
                </button>
              )}
            </div>

            {!vkRef && (
              <p className="text-xs text-gray-500">
                Форматы ссылки: <span className="font-mono">video-12345_67890</span>,{' '}
                <span className="font-mono">video12345_67890</span>,{' '}
                <span className="font-mono">clip-12345_67890</span> (домены vk.com, vkvideo.ru, vk.ru).
              </p>
            )}
          </div>

          {vkEmbedSrc && (
            <div className="bg-black rounded-2xl overflow-hidden border border-gray-200 shadow-sm">
              <iframe
                src={vkEmbedSrc}
                title="Предпросмотр ролика VK Видео"
                allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
                allowFullScreen
                className="w-full min-h-[300px] aspect-video border-0"
              />
            </div>
          )}

          <div className="bg-white rounded-xl border border-gray-200 p-4 grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Исполнитель</label>
              <input
                type="text"
                value={vkArtist}
                onChange={(e) => {
                  vkArtistManualRef.current = true;
                  setVkArtist(e.target.value);
                }}
                placeholder="Заполняется автоматически из VK"
                className="input text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Название песни</label>
              <input
                type="text"
                value={vkTitle}
                onChange={(e) => {
                  vkTitleManualRef.current = true;
                  setVkTitle(e.target.value);
                }}
                placeholder="Заполняется автоматически из VK"
                className="input text-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs space-y-1">
              {vkMetaLoading && (
                <div className="text-gray-500">Читаем метаданные ролика из VK (yt-dlp)...</div>
              )}
              {!vkMetaLoading && !vkError && vkRef && (
                <div className="text-gray-500">
                  Предпросмотр через фирменный плеер VK · скачивание клипа стартует в фоне
                </div>
              )}
              {vkError && <div className="text-red-600 font-semibold">{vkError}</div>}
            </div>
            <button
              type="button"
              onClick={handleSelectVkVideo}
              disabled={!vkRef || vkCreating}
              className="btn-primary btn-sm shrink-0"
            >
              {vkCreating ? 'Создание трека...' : 'Выбрать это видео'}
            </button>
          </div>
        </div>
        )}
      </div>
    </div>
  );
}
