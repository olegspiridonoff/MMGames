import { useState, useRef, useEffect } from 'react';
import { LrcLine, LrcWord, formatLrcTag } from '../../../shared/utils/lrcParser';

interface LineWordTimelineProps {
  line: LrcLine;
  lineIndex: number;
  nextLineStart: number | null;
  hasNextLine: boolean;
  currentPlaySec: number;
  isAudioPlaying: boolean;
  canEdit: boolean;
  onChangeLine: (updated: LrcLine) => void;
  onSplitNextLine: (cutSec: number) => void;
  onSeek: (sec: number) => void;
  onTogglePlay: () => void;
}

type DragMode = 'move' | 'resize-left' | 'resize-right';

interface DragState {
  wordIdx: number;
  mode: DragMode;
  startX: number;
  origStart: number;
  origEnd: number;
}

type LineDragMode = 'line-move' | 'line-start' | 'line-end';

interface LineDragState {
  mode: LineDragMode;
  startX: number;
  origStart: number;
  origEnd: number;
}

export default function LineWordTimeline({
  line,
  lineIndex,
  nextLineStart,
  hasNextLine,
  currentPlaySec,
  isAudioPlaying,
  canEdit,
  onChangeLine,
  onSplitNextLine,
  onSeek,
  onTogglePlay,
}: LineWordTimelineProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [selectedWordIdx, setSelectedWordIdx] = useState<number>(0);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [lineDrag, setLineDrag] = useState<LineDragState | null>(null);

  const lineStart = line.timeSec ?? 0;
  const fallbackEnd =
    nextLineStart !== null && nextLineStart > lineStart + 0.2
      ? nextLineStart
      : lineStart + Math.max(2.5, (line.words.length || line.text.split(/\s+/).length) * 0.45);
  const lineEnd =
    line.endSec !== undefined && line.endSec !== null && line.endSec > lineStart + 0.1
      ? line.endSec
      : fallbackEnd;

  const spanSec = Math.max(0.25, lineEnd - lineStart);
  const lineDurationSec = Math.max(0.1, lineEnd - lineStart);

  // Пока строку растягивают, окно дорожки закреплено на исходном интервале с запасом
  // по краям — иначе шкала «ползёт» вместе со строкой и драг становится нечитаемым.
  const dragWindow = lineDrag
    ? (() => {
        const origSpan = Math.max(0.25, lineDrag.origEnd - lineDrag.origStart);
        const pad = Math.max(0.5, origSpan * 0.35);
        return {
          start: Math.max(0, lineDrag.origStart - pad),
          end: lineDrag.origEnd + pad,
        };
      })()
    : null;
  const viewStart = dragWindow?.start ?? lineStart;
  const viewEnd = dragWindow?.end ?? lineEnd;
  const viewSpan = Math.max(0.25, viewEnd - viewStart);

  const [startInput, setStartInput] = useState(lineStart.toFixed(2));
  const [endInput, setEndInput] = useState(lineEnd.toFixed(2));
  const [durationInput, setDurationInput] = useState(lineDurationSec.toFixed(2));

  useEffect(() => {
    setDurationInput(lineDurationSec.toFixed(2));
  }, [lineDurationSec]);

  useEffect(() => {
    setStartInput(lineStart.toFixed(2));
  }, [lineStart]);

  useEffect(() => {
    setEndInput(lineEnd.toFixed(2));
  }, [lineEnd]);

  useEffect(() => {
    setSelectedWordIdx(0);
  }, [lineIndex]);

  const ensureWords = (): LrcWord[] => {
    if (line.words.length > 0) {
      return line.words.map((w, idx) => {
        const nextSt =
          idx + 1 < line.words.length ? line.words[idx + 1].timeSec : lineEnd;
        const rawEnd = w.endSec !== undefined ? w.endSec : nextSt;
        return {
          ...w,
          endSec: Math.max(w.timeSec + 0.01, Math.min(nextSt, rawEnd)),
        };
      });
    }
    const tokens = line.text.split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return [];
    const step = spanSec / tokens.length;
    return tokens.map((tok, i) => ({
      timeSec: Math.round((lineStart + i * step) * 100) / 100,
      endSec: Math.round((lineStart + (i + 1) * step) * 100) / 100,
      text: tok,
    }));
  };

  const words = ensureWords();

  const updateWords = (nextWords: LrcWord[], customStart?: number, customEnd?: number) => {
    const newStart = customStart !== undefined ? customStart : lineStart;
    const lastWordEnd = nextWords.length > 0 ? (nextWords[nextWords.length - 1].endSec ?? lineEnd) : lineEnd;
    const newEnd = customEnd !== undefined ? customEnd : Math.max(lineEnd, lastWordEnd);
    onChangeLine({
      ...line,
      timeSec: Math.round(Math.max(0, newStart) * 100) / 100,
      endSec: Math.round(Math.max(newStart + 0.1, newEnd) * 100) / 100,
      text: nextWords.map((w) => w.text).join(' '),
      words: nextWords,
    });
  };

  const clampWordIntoSpan = (w: LrcWord, start: number, end: number): LrcWord => ({
    ...w,
    timeSec: Math.min(Math.max(start, w.timeSec), end - 0.01),
    endSec:
      w.endSec !== undefined ? Math.min(Math.max(start + 0.01, w.endSec), end) : undefined,
  });

  const commitLineSpan = (rawStart: number, rawEnd: number, shiftedWords?: LrcWord[]) => {
    const newStart = Math.round(Math.max(0, rawStart) * 100) / 100;
    const newEnd = Math.round(Math.max(newStart + 0.1, rawEnd) * 100) / 100;

    if (line.words.length === 0) {
      onChangeLine({ ...line, timeSec: newStart, endSec: newEnd });
      return;
    }

    updateWords(
      (shiftedWords ?? words).map((w) => clampWordIntoSpan(w, newStart, newEnd)),
      newStart,
      newEnd
    );
  };

  const applyManualDuration = (rawStr: string) => {
    const parsed = parseFloat(rawStr.replace(',', '.'));
    if (Number.isNaN(parsed) || parsed <= 0) {
      setDurationInput(lineDurationSec.toFixed(2));
      return;
    }
    commitLineSpan(lineStart, lineStart + parsed);
  };

  const handleDeleteWord = (idxToDelete: number) => {
    if (!canEdit || words.length <= 1) return;
    const filtered = words.filter((_, idx) => idx !== idxToDelete);
    const nextIdx = Math.min(idxToDelete, filtered.length - 1);
    setSelectedWordIdx(Math.max(0, nextIdx));
    updateWords(filtered, lineStart, lineEnd);
  };

  useEffect(() => {
    if (!canEdit) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Delete') return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea') return;
      if (words.length > 1 && selectedWordIdx >= 0 && selectedWordIdx < words.length) {
        e.preventDefault();
        handleDeleteWord(selectedWordIdx);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  useEffect(() => {
    if (!dragState || !canEdit) return;

    const handlePointerMove = (e: PointerEvent) => {
      const rect = trackRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return;

      const deltaPx = e.clientX - dragState.startX;
      const deltaSec = (deltaPx / rect.width) * spanSec;

      const nextWords = words.map((w) => ({ ...w }));
      const idx = dragState.wordIdx;
      const target = nextWords[idx];
      if (!target) return;

      const minDur = 0.02;
      const prevWord = idx > 0 ? nextWords[idx - 1] : null;
      const nextWord = idx + 1 < nextWords.length ? nextWords[idx + 1] : null;

      if (dragState.mode === 'move') {
        const dur = Math.max(minDur, dragState.origEnd - dragState.origStart);
        const minBound = prevWord
          ? (prevWord.endSec ?? prevWord.timeSec + minDur)
          : lineStart;
        const maxBound = nextWord ? nextWord.timeSec - dur : lineEnd - dur;
        const clampedStart = Math.max(minBound, Math.min(Math.max(minBound, maxBound), dragState.origStart + deltaSec));
        target.timeSec = Math.round(clampedStart * 100) / 100;
        target.endSec = Math.round(Math.min(lineEnd, target.timeSec + dur) * 100) / 100;
      } else if (dragState.mode === 'resize-left') {
        const minLeft = prevWord ? prevWord.timeSec + minDur : lineStart;
        const maxLeft = (target.endSec ?? dragState.origEnd) - minDur;
        const clampedLeft = Math.round(Math.max(minLeft, Math.min(maxLeft, dragState.origStart + deltaSec)) * 100) / 100;
        target.timeSec = clampedLeft;

        if (prevWord) {
          const prevEnd = prevWord.endSec ?? prevWord.timeSec + minDur;
          if (clampedLeft < prevEnd) {
            prevWord.endSec = clampedLeft;
          }
        }
      } else {
        const minRight = target.timeSec + minDur;
        const maxRight = nextWord
          ? (nextWord.endSec ?? nextWord.timeSec + minDur) - minDur
          : lineEnd;
        const clampedRight = Math.round(Math.max(minRight, Math.min(maxRight, dragState.origEnd + deltaSec)) * 100) / 100;
        target.endSec = clampedRight;

        if (nextWord && clampedRight > nextWord.timeSec) {
          nextWord.timeSec = clampedRight;
          if ((nextWord.endSec ?? clampedRight + minDur) < clampedRight + minDur) {
            nextWord.endSec = Math.round(Math.min(lineEnd, clampedRight + minDur) * 100) / 100;
          }
        }
      }

      updateWords(nextWords, lineStart, lineEnd);
    };

    const handlePointerUp = () => {
      setDragState(null);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  });

  useEffect(() => {
    if (!lineDrag || !canEdit) return;

    const origSpan = Math.max(0.25, lineDrag.origEnd - lineDrag.origStart);
    const pad = Math.max(0.5, origSpan * 0.35);
    const winStart = Math.max(0, lineDrag.origStart - pad);
    const winEnd = lineDrag.origEnd + pad;

    const handleLinePointerMove = (e: PointerEvent) => {
      const rect = trackRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return;

      const deltaSec = ((e.clientX - lineDrag.startX) / rect.width) * (winEnd - winStart);

      if (lineDrag.mode === 'line-move') {
        const newStart = Math.min(
          Math.max(winStart, lineDrag.origStart + deltaSec),
          winEnd - origSpan
        );
        const shift = newStart - lineStart;
        commitLineSpan(
          newStart,
          newStart + origSpan,
          words.map((w) => ({
            ...w,
            timeSec: w.timeSec + shift,
            endSec: w.endSec !== undefined ? w.endSec + shift : undefined,
          }))
        );
      } else if (lineDrag.mode === 'line-start') {
        commitLineSpan(
          Math.min(Math.max(winStart, lineDrag.origStart + deltaSec), lineEnd - 0.1),
          lineEnd
        );
      } else {
        commitLineSpan(
          lineStart,
          Math.max(Math.min(winEnd, lineDrag.origEnd + deltaSec), lineStart + 0.1)
        );
      }
    };

    const handleLinePointerUp = () => {
      setLineDrag(null);
    };

    window.addEventListener('pointermove', handleLinePointerMove);
    window.addEventListener('pointerup', handleLinePointerUp);
    return () => {
      window.removeEventListener('pointermove', handleLinePointerMove);
      window.removeEventListener('pointerup', handleLinePointerUp);
    };
  });

  const handleSplitIntoWords = () => {
    updateWords(ensureWords(), lineStart, lineEnd);
  };

  const applyManualBoundary = (which: 'start' | 'end', rawStr: string) => {
    const parsed = parseFloat(rawStr.replace(',', '.'));
    if (Number.isNaN(parsed) || parsed < 0) {
      setStartInput(lineStart.toFixed(2));
      setEndInput(lineEnd.toFixed(2));
      return;
    }
    const rounded = Math.round(parsed * 100) / 100;
    if (which === 'start') {
      const nextSt = Math.min(rounded, lineEnd - 0.1);
      const shiftedWords = words.map((w) => ({
        ...w,
        timeSec: Math.max(nextSt, w.timeSec),
        endSec: w.endSec !== undefined ? Math.max(nextSt + 0.01, w.endSec) : undefined,
      }));
      updateWords(shiftedWords, nextSt, lineEnd);
    } else {
      const nextEn = Math.max(lineStart + 0.1, rounded);
      const clampedWords = words.map((w) => ({
        ...w,
        timeSec: Math.min(nextEn - 0.01, w.timeSec),
        endSec: w.endSec !== undefined ? Math.min(nextEn, w.endSec) : undefined,
      }));
      updateWords(clampedWords, lineStart, nextEn);
    }
  };

  const shiftLineBoundary = (which: 'start' | 'end', delta: number) => {
    if (which === 'start') {
      applyManualBoundary('start', String(lineStart + delta));
    } else {
      applyManualBoundary('end', String(lineEnd + delta));
    }
  };

  const handleCutAtPlayhead = () => {
    const cutPoint =
      currentPlaySec > lineStart + 0.05 && currentPlaySec < lineEnd - 0.02
        ? Math.round(currentPlaySec * 100) / 100
        : Math.round(((lineStart + lineEnd) / 2) * 100) / 100;
    onSplitNextLine(cutPoint);
  };
  const activeWord = words[selectedWordIdx] ?? null;
  const lineBandLeftPct = ((Math.max(lineStart, viewStart) - viewStart) / viewSpan) * 100;
  const lineBandRightPct = ((Math.min(lineEnd, viewEnd) - viewStart) / viewSpan) * 100;
  const playheadPct =
    currentPlaySec >= viewStart && currentPlaySec <= viewEnd
      ? ((currentPlaySec - viewStart) / viewSpan) * 100
      : null;

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="px-4 py-3 bg-slate-900 text-white border-t border-slate-700 space-y-3 select-none"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-amber-300">🎞 Строка #{lineIndex + 1}</span>

          <button
            type="button"
            onClick={onTogglePlay}
            className={`px-2.5 py-1 rounded font-bold text-xs transition ${
              isAudioPlaying
                ? 'bg-rose-500 hover:bg-rose-400 text-white'
                : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
            }`}
            title="Воспроизвести / Пауза (Пробел)"
          >
            {isAudioPlaying ? '⏸ Пауза' : '▶ Играть'}
          </button>

          <div className="inline-flex items-center gap-1 bg-slate-800 px-2 py-1 rounded">
            <span className="text-slate-400">Старт:</span>
            {canEdit && (
              <button
                type="button"
                onClick={() => shiftLineBoundary('start', -0.05)}
                className="px-1.5 py-0.5 rounded bg-slate-700 hover:bg-slate-600 font-mono"
              >
                -0.05
              </button>
            )}
            {canEdit ? (
              <input
                type="text"
                value={startInput}
                onChange={(e) => setStartInput(e.target.value)}
                onBlur={() => applyManualBoundary('start', startInput)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') applyManualBoundary('start', startInput);
                }}
                className="w-16 px-1.5 py-0.5 rounded bg-slate-950 border border-slate-600 font-mono text-emerald-300 text-center"
                title="Время начала в секундах (Enter для применения)"
              />
            ) : (
              <span className="font-mono font-bold text-emerald-300 px-1">{formatLrcTag(lineStart)}</span>
            )}
            {canEdit && (
              <button
                type="button"
                onClick={() => shiftLineBoundary('start', 0.05)}
                className="px-1.5 py-0.5 rounded bg-slate-700 hover:bg-slate-600 font-mono"
              >
                +0.05
              </button>
            )}
          </div>

          <div className="inline-flex items-center gap-1 bg-slate-800 px-2 py-1 rounded">
            <span className="text-slate-400">Конец:</span>
            {canEdit && (
              <button
                type="button"
                onClick={() => shiftLineBoundary('end', -0.05)}
                className="px-1.5 py-0.5 rounded bg-slate-700 hover:bg-slate-600 font-mono"
              >
                -0.05
              </button>
            )}
            {canEdit ? (
              <input
                type="text"
                value={endInput}
                onChange={(e) => setEndInput(e.target.value)}
                onBlur={() => applyManualBoundary('end', endInput)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') applyManualBoundary('end', endInput);
                }}
                className="w-16 px-1.5 py-0.5 rounded bg-slate-950 border border-slate-600 font-mono text-sky-300 text-center"
                title="Время конца в секундах (Enter для применения)"
              />
            ) : (
              <span className="font-mono font-bold text-sky-300 px-1">{formatLrcTag(lineEnd)}</span>
            )}
            {canEdit && (
              <button
                type="button"
                onClick={() => shiftLineBoundary('end', 0.05)}
                className="px-1.5 py-0.5 rounded bg-slate-700 hover:bg-slate-600 font-mono"
              >
                +0.05
              </button>
            )}
          </div>

          <div className="inline-flex items-center gap-1 bg-slate-800 px-2 py-1 rounded">
            <span className="text-slate-400">Длительность:</span>
            {canEdit && (
              <button
                type="button"
                onClick={() => commitLineSpan(lineStart, lineEnd - 0.1)}
                className="px-1.5 py-0.5 rounded bg-slate-700 hover:bg-slate-600 font-mono"
                title="Сжать строку на 0.1с (слова сожмутся внутри)"
              >
                -0.1
              </button>
            )}
            {canEdit ? (
              <input
                type="text"
                value={durationInput}
                onChange={(e) => setDurationInput(e.target.value)}
                onBlur={() => applyManualDuration(durationInput)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') applyManualDuration(durationInput);
                }}
                className="w-16 px-1.5 py-0.5 rounded bg-slate-950 border border-slate-600 font-mono text-amber-300 text-center"
                title="Длительность строки в секундах (Enter для применения)"
              />
            ) : (
              <span className="font-mono font-bold text-amber-300 px-1">
                {lineDurationSec.toFixed(2)}с
              </span>
            )}
            {canEdit && (
              <button
                type="button"
                onClick={() => commitLineSpan(lineStart, lineEnd + 0.1)}
                className="px-1.5 py-0.5 rounded bg-slate-700 hover:bg-slate-600 font-mono"
                title="Растянуть строку на 0.1с"
              >
                +0.1
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEdit && hasNextLine && (
            <button
              type="button"
              onClick={handleCutAtPlayhead}
              className="px-2.5 py-1 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs"
              title="Обрезать текущую строку по курсору плеера и начать следующую с этой отметки"
            >
              ✂️ Конец текущей / старт следующей ({formatLrcTag(
                currentPlaySec > lineStart + 0.05 && currentPlaySec < lineEnd - 0.02
                  ? currentPlaySec
                  : (lineStart + lineEnd) / 2
              )})
            </button>
          )}
          {canEdit && line.words.length === 0 && (
            <button
              type="button"
              onClick={handleSplitIntoWords}
              className="px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs"
            >
              ✂️ Разбить на слова
            </button>
          )}
        </div>
      </div>
      <div className="pt-14 relative">
        <div
          ref={trackRef}
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            onSeek(viewStart + ratio * viewSpan);
          }}
          className="relative h-12 rounded-lg bg-slate-800 border border-slate-700 overflow-visible cursor-pointer"
        >
          {playheadPct !== null && (
            <div
              style={{ left: `${playheadPct}%` }}
              className="absolute top-0 bottom-0 w-0.5 bg-amber-400 z-30 pointer-events-none shadow-[0_0_8px_#fbbf24]"
            />
          )}

          {words.map((w, wIdx) => {
            const wStart = Math.max(viewStart, Math.min(viewEnd, w.timeSec));
            const wEnd = Math.max(wStart + 0.01, Math.min(viewEnd, w.endSec ?? wStart + 0.25));
            const leftPct = ((wStart - viewStart) / viewSpan) * 100;
            const widthPct = Math.max(0.8, ((wEnd - wStart) / viewSpan) * 100);
            const isNarrow = widthPct < 9.5;
            const isSelected = wIdx === selectedWordIdx;
            const durMs = Math.round((wEnd - wStart) * 1000);

            return (
              <div
                key={wIdx}
                style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setSelectedWordIdx(wIdx);
                  if (!canEdit) return;
                  setDragState({
                    wordIdx: wIdx,
                    mode: 'move',
                    startX: e.clientX,
                    origStart: wStart,
                    origEnd: wEnd,
                  });
                }}
                className={`absolute top-1 bottom-1 rounded flex items-center justify-center text-xs font-semibold transition-colors ${
                  isSelected
                    ? 'bg-emerald-500 text-slate-950 ring-2 ring-white z-20'
                    : 'bg-indigo-600/85 hover:bg-indigo-500 text-white border border-indigo-400/50 z-10'
                } ${canEdit ? 'cursor-grab active:cursor-grabbing' : ''}`}
                title={`${w.text} (${wStart.toFixed(2)}с — ${wEnd.toFixed(2)}с, ${durMs} мс)`}
              >
                {canEdit && (
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setSelectedWordIdx(wIdx);
                      setDragState({
                        wordIdx: wIdx,
                        mode: 'resize-left',
                        startX: e.clientX,
                        origStart: wStart,
                        origEnd: wEnd,
                      });
                    }}
                    className={`absolute left-0 top-0 bottom-0 cursor-ew-resize rounded-l z-20 flex items-center justify-center transition-colors ${
                      isSelected
                        ? 'w-2.5 bg-white/40 hover:bg-white/70'
                        : 'w-1.5 hover:bg-white/40'
                    }`}
                    title="Потяните левый край (соседний блок сожмётся автоматически)"
                  >
                    {isSelected && <span className="w-0.5 h-4 bg-slate-950 rounded" />}
                  </div>
                )}

                {isNarrow ? (
                  <div
                    style={{ top: wIdx % 2 === 0 ? '-30px' : '-54px' }}
                    className="absolute left-1/2 -translate-x-1/2 flex flex-col items-center z-30"
                  >
                    <div
                      className={`flex items-center rounded text-[10px] shadow ${
                        isSelected
                          ? 'bg-amber-400 text-slate-950 font-bold'
                          : 'bg-slate-700 text-slate-100 border border-slate-500'
                      }`}
                    >
                      {canEdit && (
                        <span
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setSelectedWordIdx(wIdx);
                            setDragState({
                              wordIdx: wIdx,
                              mode: 'resize-left',
                              startX: e.clientX,
                              origStart: wStart,
                              origEnd: wEnd,
                            });
                          }}
                          className="px-1.5 py-0.5 cursor-ew-resize hover:bg-white/25 rounded-l border-r border-black/20"
                          title="Растянуть левый край"
                        >
                          ◀
                        </span>
                      )}
                      <span
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setSelectedWordIdx(wIdx);
                          if (!canEdit) return;
                          setDragState({
                            wordIdx: wIdx,
                            mode: 'move',
                            startX: e.clientX,
                            origStart: wStart,
                            origEnd: wEnd,
                          });
                        }}
                        className={`px-1.5 py-0.5 whitespace-nowrap ${canEdit ? 'cursor-grab active:cursor-grabbing' : ''}`}
                        title={`Перетащить слово (${durMs}мс)`}
                      >
                        {w.text}
                      </span>
                      {canEdit && (
                        <span
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setSelectedWordIdx(wIdx);
                            setDragState({
                              wordIdx: wIdx,
                              mode: 'resize-right',
                              startX: e.clientX,
                              origStart: wStart,
                              origEnd: wEnd,
                            });
                          }}
                          className="px-1.5 py-0.5 cursor-ew-resize hover:bg-white/25 rounded-r border-l border-black/20"
                          title="Растянуть правый край"
                        >
                          ▶
                        </span>
                      )}
                    </div>
                    <div
                      className={`w-px ${wIdx % 2 === 0 ? 'h-2' : 'h-8'} ${isSelected ? 'bg-amber-400/70' : 'bg-slate-500'}`}
                    />
                  </div>
                ) : (
                  <span className="truncate px-2 pointer-events-none">{w.text}</span>
                )}

                {canEdit && (
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setSelectedWordIdx(wIdx);
                      setDragState({
                        wordIdx: wIdx,
                        mode: 'resize-right',
                        startX: e.clientX,
                        origStart: wStart,
                        origEnd: wEnd,
                      });
                    }}
                    className={`absolute right-0 top-0 bottom-0 cursor-ew-resize rounded-r z-20 flex items-center justify-center transition-colors ${
                      isSelected
                        ? 'w-2.5 bg-white/40 hover:bg-white/70'
                        : 'w-1.5 hover:bg-white/40'
                    }`}
                    title="Потяните правый край (соседний блок сожмётся автоматически)"
                  >
                    {isSelected && <span className="w-0.5 h-4 bg-slate-950 rounded" />}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="relative mt-2 h-8 rounded-md bg-slate-800/90 border border-slate-700">
          <div
            style={{ left: `${lineBandLeftPct}%`, width: `${Math.max(0, lineBandRightPct - lineBandLeftPct)}%` }}
            onPointerDown={(e) => {
              e.stopPropagation();
              if (!canEdit) return;
              setLineDrag({
                mode: 'line-move',
                startX: e.clientX,
                origStart: lineStart,
                origEnd: lineEnd,
              });
            }}
            className={`absolute top-0 bottom-0 rounded bg-emerald-400/15 border border-emerald-400/45 flex items-center justify-center ${
              canEdit ? 'cursor-grab active:cursor-grabbing' : ''
            }`}
            title={
              canEdit
                ? 'Перетащить всю строку по таймлайну (длительность сохраняется)'
                : undefined
            }
          >
            <span className="pointer-events-none text-[10px] font-semibold text-emerald-200 whitespace-nowrap">
              {formatLrcTag(lineStart)} → {formatLrcTag(lineEnd)} · {lineDurationSec.toFixed(2)}с
            </span>
          </div>

          {canEdit && (
            <>
              <div
                style={{ left: `${lineBandLeftPct}%` }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setLineDrag({
                    mode: 'line-start',
                    startX: e.clientX,
                    origStart: lineStart,
                    origEnd: lineEnd,
                  });
                }}
                className="absolute top-0 bottom-0 w-5 z-20 flex items-center justify-center rounded-l bg-emerald-500 text-slate-950 text-[10px] font-bold cursor-ew-resize hover:bg-emerald-400"
                title="Потянуть начало строки"
              >
                ◀
              </div>
              <div
                style={{ left: `calc(${lineBandRightPct}% - 20px)` }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setLineDrag({
                    mode: 'line-end',
                    startX: e.clientX,
                    origStart: lineStart,
                    origEnd: lineEnd,
                  });
                }}
                className="absolute top-0 bottom-0 w-5 z-20 flex items-center justify-center rounded-r bg-emerald-500 text-slate-950 text-[10px] font-bold cursor-ew-resize hover:bg-emerald-400"
                title="Потянуть конец строки"
              >
                ▶
              </div>
            </>
          )}
        </div>
      </div>

      {activeWord && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs bg-slate-800/80 p-2 rounded-lg">
          <div className="flex flex-wrap items-center gap-1.5">
            {words.map((w, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  setSelectedWordIdx(idx);
                  onSeek(w.timeSec);
                }}
                className={`px-2 py-0.5 rounded transition ${
                  idx === selectedWordIdx
                    ? 'bg-emerald-500 text-slate-950 font-bold'
                    : 'bg-slate-700 text-slate-200 hover:bg-slate-600'
                }`}
              >
                {w.text}
              </button>
            ))}
          </div>

          {canEdit && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={activeWord.text}
                onChange={(e) => {
                  const nextWords = words.map((w, idx) =>
                    idx === selectedWordIdx ? { ...w, text: e.target.value } : w
                  );
                  updateWords(nextWords, lineStart, lineEnd);
                }}
                className="px-2 py-1 rounded bg-slate-900 border border-slate-600 text-white text-xs w-28"
                placeholder="Слово..."
              />
              <span className="font-mono text-slate-300">
                {activeWord.timeSec.toFixed(2)}с
              </span>
              <button
                type="button"
                onClick={() => {
                  const prevEnd =
                    selectedWordIdx > 0
                      ? (words[selectedWordIdx - 1].endSec ?? words[selectedWordIdx - 1].timeSec + 0.01)
                      : lineStart;
                  const nextWords = words.map((w, idx) =>
                    idx === selectedWordIdx
                      ? {
                          ...w,
                          timeSec: Math.max(prevEnd, Math.round((w.timeSec - 0.02) * 100) / 100),
                        }
                      : w
                  );
                  updateWords(nextWords, lineStart, lineEnd);
                }}
                className="px-2 py-0.5 rounded bg-slate-700 hover:bg-slate-600 font-mono"
                title="Сдвинуть слово на 20 мс раньше"
              >
                ◀ -0.02с
              </button>
              <button
                type="button"
                onClick={() => {
                  const nextStart =
                    selectedWordIdx + 1 < words.length
                      ? words[selectedWordIdx + 1].timeSec
                      : lineEnd;
                  const nextWords = words.map((w, idx) =>
                    idx === selectedWordIdx
                      ? {
                          ...w,
                          timeSec: Math.min(
                            nextStart - 0.01,
                            Math.round((w.timeSec + 0.02) * 100) / 100
                          ),
                        }
                      : w
                  );
                  updateWords(nextWords, lineStart, lineEnd);
                }}
                className="px-2 py-0.5 rounded bg-slate-700 hover:bg-slate-600 font-mono"
                title="Сдвинуть слово на 20 мс позже"
              >
                +0.02с ▶
              </button>
              {words.length > 1 && (
                <button
                  type="button"
                  onClick={() => handleDeleteWord(selectedWordIdx)}
                  className="px-2 py-0.5 rounded bg-red-600/90 hover:bg-red-500 text-white font-semibold"
                  title="Удалить выбранное слово (Delete)"
                >
                  🗑 Удалить
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
