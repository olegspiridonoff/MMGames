/**
 * karaokeCountdown — автоматический визуальный обратный отсчёт 3 → 2 → 1
 * перед вступлением вокала в караоке-суфлёре.
 *
 * Отсчёт показывается в двух случаях:
 *  1) перед первой строкой песни (если между стартом воспроизведения и её временем >= 3 с);
 *  2) после длинного инструментального проигрыша (> 10 с) перед очередной строкой.
 */

import type { LrcLine } from './lrcParser';

export interface KaraokeCountdown {
  /** Отобразить 3, 2 или 1. */
  count: 3 | 2 | 1;
  /** Индекс строки, перед вступлением которой показывается отсчёт. */
  targetLineIndex: number;
  /** 0..1 — доля прошедшего времени окна отсчёта (для плавной анимации). */
  progress: number;
}

const COUNTDOWN_WINDOW_SEC = 3.0;
const INSTRUMENTAL_GAP_SEC = 10.0;

/**
 * Конец предыдущей строки: явный endSec → конец последнего слова → грубая оценка timeSec + 2.5.
 * Для строк со словами значение дополнительно ограничивается моментом начала последнего слова:
 * parseEnhancedLrc растягивает endSec строки (и последнего слова) до начала следующей строки,
 * поэтому иначе пауза между строками всегда была бы нулевой и отсчёт после проигрыша не сработал бы.
 */
function previousLineEndSec(line: LrcLine): number {
  const declaredEnd =
    line.endSec ??
    (line.words.length > 0
      ? (line.words[line.words.length - 1].endSec ?? line.words[line.words.length - 1].timeSec + 0.5)
      : (line.timeSec ?? 0) + 2.5);

  if (line.words.length === 0) return declaredEnd;
  return Math.min(declaredEnd, line.words[line.words.length - 1].timeSec);
}

/** Индекс ближайшей предыдущей строки с ненулевым timeSec. */
function previousTimedLineIndex(lines: LrcLine[], fromIndex: number): number {
  for (let i = fromIndex - 1; i >= 0; i--) {
    if (lines[i].timeSec !== null) return i;
  }
  return -1;
}

export function getKaraokeCountdown(
  lines: LrcLine[],
  currentSec: number
): KaraokeCountdown | null {
  if (lines.length === 0) return null;

  const firstLineIdx = lines.findIndex((line) => line.timeSec !== null);
  if (firstLineIdx === -1) return null;

  const candidates: Array<{ index: number; startSec: number }> = [];

  const firstStartSec = lines[firstLineIdx].timeSec!;
  if (firstStartSec >= COUNTDOWN_WINDOW_SEC) {
    candidates.push({ index: firstLineIdx, startSec: firstStartSec });
  }

  for (let i = firstLineIdx + 1; i < lines.length; i++) {
    const startSec = lines[i].timeSec;
    if (startSec === null) continue;
    const prevIdx = previousTimedLineIndex(lines, i);
    if (prevIdx === -1) continue;
    if (startSec - previousLineEndSec(lines[prevIdx]) > INSTRUMENTAL_GAP_SEC) {
      candidates.push({ index: i, startSec });
    }
  }

  for (const target of candidates) {
    const remaining = target.startSec - currentSec;
    if (remaining <= 0 || remaining > COUNTDOWN_WINDOW_SEC) continue;

    return {
      count: Math.min(3, Math.max(1, Math.ceil(remaining))) as 3 | 2 | 1,
      targetLineIndex: target.index,
      progress: Math.min(1, Math.max(0, 1 - remaining / COUNTDOWN_WINDOW_SEC)),
    };
  }

  return null;
}
