import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../../shared/utils/api';
import { LottoCard, LottoConfig, LottoItem } from '../../shared/types/lotto';
import BackgroundEffects from '../components/BackgroundEffects';

interface PublicLottoPayload {
  game: {
    id: number;
    session_key: string;
    status: string;
    state: {
      drawnNumbers?: number[];
      activeNumber?: number | null;
    };
  };
  lotto: {
    id: number;
    name: string;
    type: 'music' | 'movie';
    total_numbers: number;
    item_ids: number[];
    config?: LottoConfig;
    items: Record<number, LottoItem>;
    cards: LottoCard[];
  };
}

export default function LottoGameScreen() {
  const { sessionKey } = useParams<{ sessionKey: string }>();
  const [data, setData] = useState<PublicLottoPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [drawnNumbers, setDrawnNumbers] = useState<number[]>([]);
  const [activeNumber, setActiveNumber] = useState<number | null>(null);
  const [isRolling, setIsRolling] = useState(false);
  const [rollingPreview, setRollingPreview] = useState<number | null>(null);

  const [mediaTime, setMediaTime] = useState(0);
  const [isMediaPlaying, setIsMediaPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const bgMusicRef = useRef<HTMLAudioElement | null>(null);
  const fanfareRef = useRef<HTMLAudioElement | null>(null);

  // Проверка выигрышного билета
  const [showCheckModal, setShowCheckModal] = useState(false);
  const [checkCardNum, setCheckCardNum] = useState('');
  const [checkedCard, setCheckedCard] = useState<LottoCard | null>(null);
  const [showVictoryBanner, setShowVictoryBanner] = useState(false);

  useEffect(() => {
    if (!sessionKey) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await api.get<PublicLottoPayload>(`/game/lotto/${sessionKey}`);
        if (cancelled) return;
        setData(res.data);
        const st = res.data.game?.state || {};
        const savedDrawn = Array.isArray(st.drawnNumbers) ? st.drawnNumbers.map(Number) : [];
        setDrawnNumbers(savedDrawn);
        setActiveNumber(st.activeNumber ?? (savedDrawn.length > 0 ? savedDrawn[savedDrawn.length - 1] : null));
      } catch (err: any) {
        if (!cancelled) setError(err.message || 'Не удалось загрузить игру лото');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sessionKey]);

  const persistState = async (nextDrawn: number[], nextActive: number | null) => {
    if (!sessionKey) return;
    try {
      await api.post(`/game/lotto/${sessionKey}/state`, {
        status: nextDrawn.length >= (data?.lotto.item_ids.length || 90) ? 'finished' : 'active',
        state: {
          drawnNumbers: nextDrawn,
          activeNumber: nextActive,
        },
      });
    } catch {
      // Тихое фоновое сохранение
    }
  };
  const maxNumbers = data?.lotto.item_ids.length || 90;
  const activeItem: LottoItem | null = useMemo(() => {
    if (!data || !activeNumber) return null;
    const itemId = data.lotto.item_ids[activeNumber - 1];
    return itemId ? data.lotto.items[itemId] || null : null;
  }, [data, activeNumber]);

  const parsedSubtitles = useMemo(() => {
    if (!activeItem?.subtitle_content || Number(activeItem.lotto_use_subtitles ?? 1) === 0) {
      return [];
    }
    const result: Array<{ time: number; text: string }> = [];
    for (const rawLine of activeItem.subtitle_content.split(/\r?\n/)) {
      const m = rawLine.match(/^\[(\d{1,3}):(\d{2}(?:[.,]\d{1,3})?)\](.*)$/);
      if (!m) continue;
      const mins = Number(m[1]);
      const secs = Number(m[2].replace(',', '.'));
      const cleanText = m[3].replace(/<\d{1,3}:\d{2}(?:[.,]\d{1,3})?>/g, '').trim();
      if (cleanText) {
        result.push({ time: mins * 60 + secs, text: cleanText });
      }
    }
    return result.sort((a, b) => a.time - b.time);
  }, [activeItem]);

  const currentLyricLine = useMemo(() => {
    if (parsedSubtitles.length === 0) return null;
    let found = parsedSubtitles[0];
    for (let i = 0; i < parsedSubtitles.length; i++) {
      if (mediaTime >= parsedSubtitles[i].time) {
        found = parsedSubtitles[i];
      } else {
        break;
      }
    }
    return found;
  }, [parsedSubtitles, mediaTime]);

  // Автозапуск аудио/видео при смене активного бочонка с учётом lotto_start_sec
  useEffect(() => {
    setMediaTime(0);
    setIsMediaPlaying(false);
    if (!activeItem) return;

    const startSec = Math.max(0, Number(activeItem.lotto_start_sec || 0));
    const hasVideo = Boolean(activeItem.video_clip_path);

    if (bgMusicRef.current && !bgMusicRef.current.paused) {
      bgMusicRef.current.pause();
    }

    const timer = setTimeout(() => {
      if (hasVideo && videoRef.current) {
        const v = videoRef.current;
        v.currentTime = startSec;
        v.play().then(() => setIsMediaPlaying(true)).catch(() => {});
      } else if (activeItem.full_track_path && audioRef.current) {
        const a = audioRef.current;
        a.currentTime = startSec;
        a.play().then(() => setIsMediaPlaying(true)).catch(() => {});
      }
    }, 120);

    return () => clearTimeout(timer);
  }, [activeItem]);

  const stopAllMedia = () => {
    if (videoRef.current) videoRef.current.pause();
    if (audioRef.current) audioRef.current.pause();
    setIsMediaPlaying(false);
  };

  const handleDrawRandom = () => {
    if (!data || isRolling) return;
    const drawnSet = new Set(drawnNumbers);
    const remaining: number[] = [];
    for (let n = 1; n <= maxNumbers; n++) {
      if (!drawnSet.has(n)) remaining.push(n);
    }
    if (remaining.length === 0) return;

    stopAllMedia();
    setIsRolling(true);
    let ticks = 0;
    const rollInterval = setInterval(() => {
      ticks += 1;
      const rnd = remaining[Math.floor(Math.random() * remaining.length)];
      setRollingPreview(rnd);
      if (ticks >= 14) {
        clearInterval(rollInterval);
        const chosen = remaining[Math.floor(Math.random() * remaining.length)];
        const nextDrawn = [...drawnNumbers, chosen];
        setDrawnNumbers(nextDrawn);
        setActiveNumber(chosen);
        setRollingPreview(null);
        setIsRolling(false);
        persistState(nextDrawn, chosen);
      }
    }, 70);
  };

  const handleSelectManualNumber = (num: number) => {
    if (isRolling) return;
    stopAllMedia();
    const nextDrawn = drawnNumbers.includes(num) ? drawnNumbers : [...drawnNumbers, num];
    setDrawnNumbers(nextDrawn);
    setActiveNumber(num);
    persistState(nextDrawn, num);
  };

  const handleUndoLast = () => {
    if (drawnNumbers.length === 0 || isRolling) return;
    stopAllMedia();
    const nextDrawn = drawnNumbers.slice(0, -1);
    const nextActive = nextDrawn.length > 0 ? nextDrawn[nextDrawn.length - 1] : null;
    setDrawnNumbers(nextDrawn);
    setActiveNumber(nextActive);
    persistState(nextDrawn, nextActive);
  };

  const handleCheckCard = () => {
    if (!data) return;
    const num = Number(checkCardNum);
    const found = data.lotto.cards.find((c) => Number(c.card_number) === num) || null;
    setCheckedCard(found);
  };

  const evaluateCardWin = (card: LottoCard) => {
    const drawnSet = new Set(drawnNumbers);
    let completedRows = 0;
    let totalMatched = 0;
    for (let r = 0; r < 5; r++) {
      let rowHits = 0;
      for (let c = 0; c < 6; c++) {
        const val = card.numbers_grid?.[c]?.[r];
        if (val && drawnSet.has(val)) {
          rowHits += 1;
          totalMatched += 1;
        }
      }
      if (rowHits === 6) completedRows += 1;
    }
    return { completedRows, totalMatched, isFullHouse: totalMatched === 30 };
  };

  const triggerVictory = () => {
    stopAllMedia();
    setShowVictoryBanner(true);
    if (fanfareRef.current) {
      fanfareRef.current.currentTime = 0;
      fanfareRef.current.play().catch(() => {});
    }
  };
  if (loading) {
    return (
      <div className="game-screen flex items-center justify-center">
        <div className="text-2xl font-bold animate-pulse">Загрузка Лото...</div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="game-screen flex items-center justify-center p-6">
        <div className="game-card text-center max-w-md">
          <div className="text-5xl mb-3">⚠️</div>
          <div className="text-xl font-bold">{error || 'Сессия не найдена'}</div>
        </div>
      </div>
    );
  }

  const cfg = data.lotto.config || {};
  const drawnSet = new Set(drawnNumbers);
  const isMovie = data.lotto.type === 'movie';
  const cardEval = checkedCard ? evaluateCardWin(checkedCard) : null;

  return (
    <div
      className="game-screen relative overflow-hidden flex flex-col justify-between p-4 md:p-6 select-none"
      style={
        cfg.bg_image
          ? {
              backgroundImage: `linear-gradient(rgba(10,14,28,0.72), rgba(10,14,28,0.82)), url(${cfg.bg_image})`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }
          : undefined
      }
    >
      <BackgroundEffects effect={cfg.bg_effect || 'none'} />

      {cfg.bg_music && <audio ref={bgMusicRef} src={cfg.bg_music} loop />}
      {cfg.victory_fanfare && <audio ref={fanfareRef} src={cfg.victory_fanfare} />}

      {/* Верхняя панель */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-4 bg-black/35 backdrop-blur-md px-5 py-3 rounded-2xl border border-white/15">
        <div className="flex items-center gap-3">
          <span className="text-3xl">{isMovie ? '🎬' : '🎵'}</span>
          <div>
            <h1 className="text-xl md:text-2xl font-extrabold tracking-wide">{data.lotto.name}</h1>
            <div className="text-xs text-blue-200">
              Выпало бочонков: <span className="font-bold text-amber-300">{drawnNumbers.length}</span> из {maxNumbers}
            </div>
          </div>
        </div>

        {/* Последние 6 выпавших номеров */}
        <div className="hidden xl:flex items-center gap-2">
          <span className="text-xs text-gray-300 mr-1">Последние:</span>
          {drawnNumbers.slice(-6).reverse().map((num, idx) => (
            <div
              key={`${num}_${idx}`}
              className={`w-10 h-10 rounded-full flex items-center justify-center font-extrabold text-sm border ${
                idx === 0
                  ? 'bg-amber-400 text-gray-950 border-amber-200 scale-110 shadow-lg'
                  : 'bg-white/15 text-white border-white/25'
              }`}
            >
              {num}
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setCheckedCard(null);
              setCheckCardNum('');
              setShowCheckModal(true);
            }}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-bold text-sm shadow"
          >
            🎟 Проверить билет
          </button>
          <button
            type="button"
            onClick={handleUndoLast}
            disabled={drawnNumbers.length === 0 || isRolling}
            className="px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 disabled:opacity-40 text-sm font-semibold"
            title="Отменить последний бочонок"
          >
            ↩ Отмена
          </button>
        </div>
      </div>

      {/* Основная рабочая зона: слева текущий бочонок + медиа/субтитры, справа табло 1–90 */}
      <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-5 my-4 flex-1 items-stretch">
        {/* Левая колонка (5 колонок): Активный бочонок и плеер */}
        <div className="lg:col-span-5 game-card flex flex-col justify-between gap-4 bg-black/45">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="w-24 h-24 rounded-full bg-gradient-to-br from-amber-300 via-amber-500 to-orange-600 text-gray-950 font-black text-4xl flex items-center justify-center shadow-2xl border-4 border-amber-100 shrink-0">
                {isRolling ? rollingPreview ?? '🎲' : activeNumber ?? '—'}
              </div>
              <div className="min-w-0">
                <div className="text-xs uppercase tracking-wider text-amber-300 font-bold">
                  {isRolling ? 'Крутим барабан...' : activeNumber ? `Бочонок № ${activeNumber}` : 'Ожидание хода'}
                </div>
                <div className="text-xl md:text-2xl font-extrabold leading-tight mt-1 break-words">
                  {activeItem
                    ? isMovie
                      ? activeItem.title
                      : `${activeItem.artist ? activeItem.artist + ' — ' : ''}${activeItem.title}`
                    : 'Нажмите «Достать бочонок»'}
                </div>
                {activeItem && (
                  <div className="text-xs text-gray-300 mt-1">
                    {isMovie
                      ? [activeItem.director, activeItem.release_year].filter(Boolean).join(' • ')
                      : [activeItem.album, activeItem.release_year].filter(Boolean).join(' • ')}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Медиаплеер + караоке-субтитры */}
          <div className="flex-1 flex flex-col justify-center bg-black/50 rounded-xl border border-white/15 p-3 min-h-[220px] relative overflow-hidden">
            {!activeItem ? (
              <div className="text-center text-gray-400 text-sm">
                Здесь появится видеоклип, отрывок фильма или аудио с субтитрами
              </div>
            ) : activeItem.video_clip_path ? (
              <div className="relative w-full flex flex-col items-center">
                <video
                  ref={videoRef}
                  src={activeItem.video_clip_path}
                  controls
                  onTimeUpdate={() => setMediaTime(videoRef.current?.currentTime || 0)}
                  onPlay={() => setIsMediaPlaying(true)}
                  onPause={() => setIsMediaPlaying(false)}
                  className="w-full max-h-64 rounded-lg bg-black object-contain"
                />
                {currentLyricLine && (
                  <div className="mt-2 w-full text-center px-3 py-2 rounded-lg bg-black/80 border border-amber-400/40 text-lg md:text-xl font-bold text-amber-200">
                    {currentLyricLine.text}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3 text-center">
                {activeItem.screenshot_path && (
                  <img
                    src={activeItem.screenshot_path}
                    alt={activeItem.title}
                    className="max-h-48 mx-auto rounded-lg object-contain border border-white/20"
                  />
                )}
                {activeItem.full_track_path && (
                  <audio
                    ref={audioRef}
                    src={activeItem.full_track_path}
                    controls
                    onTimeUpdate={() => setMediaTime(audioRef.current?.currentTime || 0)}
                    onPlay={() => setIsMediaPlaying(true)}
                    onPause={() => setIsMediaPlaying(false)}
                    className="w-full"
                  />
                )}
                {currentLyricLine && (
                  <div className="px-4 py-3 rounded-xl bg-gradient-to-r from-indigo-900/80 to-purple-900/80 border border-amber-400/50 text-xl md:text-2xl font-extrabold text-amber-200 shadow-lg">
                    🎤 {currentLyricLine.text}
                  </div>
                )}
                {!activeItem.full_track_path && !activeItem.screenshot_path && (
                  <div className="text-sm text-gray-300">Медиафайл не прикреплён</div>
                )}
              </div>
            )}
          </div>

          <div className="flex gap-3">
            <button
              type="button"
              onClick={handleDrawRandom}
              disabled={isRolling || drawnNumbers.length >= maxNumbers}
              className="flex-1 py-4 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 disabled:opacity-40 text-gray-950 font-black text-lg md:text-xl shadow-xl transition transform active:scale-95"
            >
              {isRolling
                ? '🎲 Перемешиваем...'
                : drawnNumbers.length >= maxNumbers
                ? 'Все бочонки разыграны!'
                : '🎱 Достать бочонок'}
            </button>
            {isMediaPlaying && (
              <button
                type="button"
                onClick={stopAllMedia}
                className="px-4 rounded-2xl bg-red-600/80 hover:bg-red-600 font-bold text-sm"
              >
                ⏹ Стоп
              </button>
            )}
          </div>
        </div>

        {/* Правая колонка (7 колонок): Табло 1–90 */}
        <div className="lg:col-span-7 game-card bg-black/45 flex flex-col justify-center">
          <div className="grid grid-cols-10 gap-1.5 md:gap-2">
            {Array.from({ length: maxNumbers }, (_, idx) => idx + 1).map((num) => {
              const isDrawn = drawnSet.has(num);
              const isCurrent = activeNumber === num;
              return (
                <button
                  key={num}
                  type="button"
                  onClick={() => handleSelectManualNumber(num)}
                  className={`aspect-square rounded-xl font-extrabold text-sm md:text-lg flex items-center justify-center transition-all border ${
                    isCurrent
                      ? 'bg-amber-400 text-gray-950 border-white scale-110 shadow-lg ring-2 ring-amber-300 z-10'
                      : isDrawn
                      ? 'bg-emerald-500/85 text-white border-emerald-300/60 shadow-inner'
                      : 'bg-white/10 text-gray-300 border-white/10 hover:bg-white/20'
                  }`}
                >
                  {num}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Модальное окно проверки билета */}
      {showCheckModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-gray-900 border border-white/20 rounded-2xl max-w-xl w-full p-6 space-y-4 text-white">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold">🎟 Проверка выигрышного билета</h2>
              <button
                type="button"
                onClick={() => setShowCheckModal(false)}
                className="text-gray-400 hover:text-white text-xl px-2"
              >
                ✕
              </button>
            </div>

            <div className="flex gap-2">
              <input
                type="number"
                min={1}
                className="input bg-white text-gray-900 font-bold text-lg w-44"
                placeholder="Номер билета..."
                value={checkCardNum}
                onChange={(e) => setCheckCardNum(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleCheckCard()}
              />
              <button type="button" onClick={handleCheckCard} className="btn-primary">
                Проверить
              </button>
            </div>

            {checkCardNum && !checkedCard && (
              <div className="text-sm text-amber-300">
                Нажмите «Проверить» или убедитесь, что билет с таким номером сгенерирован.
              </div>
            )}

            {checkedCard && cardEval && (
              <div className="space-y-3 pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2 bg-white/10 p-3 rounded-xl">
                  <div>
                    <div className="font-bold text-lg">Билет № {checkedCard.card_number}</div>
                    <div className="text-xs text-gray-300">
                      Совпало чисел: {cardEval.totalMatched} / 30 • Закрыто линий: {cardEval.completedRows} / 5
                    </div>
                  </div>
                  {(cardEval.completedRows > 0 || cardEval.isFullHouse) && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowCheckModal(false);
                        triggerVictory();
                      }}
                      className="px-4 py-2 rounded-xl bg-amber-400 text-gray-950 font-black animate-bounce"
                    >
                      🏆 ПОБЕДА! Фанфары!
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-6 gap-1.5">
                  {[0, 1, 2, 3, 4].map((rIdx) =>
                    [0, 1, 2, 3, 4, 5].map((cIdx) => {
                      const val = checkedCard.numbers_grid?.[cIdx]?.[rIdx] ?? 0;
                      const hit = val > 0 && drawnSet.has(val);
                      return (
                        <div
                          key={`${rIdx}_${cIdx}`}
                          className={`py-2.5 rounded-lg text-center font-extrabold text-base border ${
                            hit
                              ? 'bg-emerald-500 text-white border-emerald-200'
                              : 'bg-white/10 text-gray-400 border-white/10'
                          }`}
                        >
                          {val}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Оверлей победы */}
      {showVictoryBanner && (
        <div
          onClick={() => setShowVictoryBanner(false)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center cursor-pointer"
        >
          <div className="text-4xl md:text-6xl font-black text-amber-300 mb-6 animate-bounce">
            🏆 ПОБЕДА В ЛОТО! 🏆
          </div>
          {cfg.victory_media && cfg.victory_media_type === 'image' && (
            <img src={cfg.victory_media} alt="Победа" className="max-h-[55vh] rounded-2xl shadow-2xl" />
          )}
          {cfg.victory_media && cfg.victory_media_type === 'video' && (
            <video src={cfg.victory_media} autoPlay loop className="max-h-[55vh] rounded-2xl shadow-2xl" />
          )}
          <div className="text-sm text-gray-300 mt-6">Нажмите в любом месте, чтобы закрыть</div>
        </div>
      )}
    </div>
  );
}

