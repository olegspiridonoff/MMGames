export interface LrcWord {
  timeSec: number;
  endSec?: number;
  text: string;
}

export interface LrcLine {
  timeSec: number | null;
  endSec?: number | null;
  text: string;
  words: LrcWord[];
}

function parseTagTime(minStr: string, secStr: string, fracStr?: string): number {
  const min = parseInt(minStr, 10);
  const sec = parseInt(secStr, 10);
  const msStr = (fracStr || '0').padEnd(3, '0').slice(0, 3);
  return min * 60 + sec + parseInt(msStr, 10) / 1000;
}

export function parseEnhancedLrc(raw: string | null | undefined): LrcLine[] {
  if (!raw) return [];
  const normalized = raw.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  if (normalized.includes('-->')) {
    const blocks = normalized.split(/\n\s*\n/);
    const result: LrcLine[] = [];
    for (const block of blocks) {
      const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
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
          if (text) result.push({ timeSec, text, words: [] });
        }
      }
    }
    if (result.length > 0) return result;
  }

  const parsed = normalized
    .split('\n')
    .map((line): LrcLine | null => {
      const lineMatch = line.match(/^\[(\d{1,3}):(\d{2})(?:[.,](\d{1,3}))?\]\s*(.*)$/);
      const timeSec = lineMatch ? parseTagTime(lineMatch[1], lineMatch[2], lineMatch[3]) : null;
      const body = lineMatch ? lineMatch[4].trim() : line.trim();
      if (!body) return null;

      let explicitEndSec: number | null = null;
      const trailingTagMatch = body.match(/<(\d{1,3}):(\d{2})(?:[.,](\d{1,3}))?>\s*$/);
      if (trailingTagMatch) {
        explicitEndSec = parseTagTime(
          trailingTagMatch[1],
          trailingTagMatch[2],
          trailingTagMatch[3]
        );
      }

      const wordRegex = /<(\d{1,3}):(\d{2})(?:[.,](\d{1,3}))?>\s*([^<]+)/g;
      const words: LrcWord[] = [];
      let wMatch: RegExpExecArray | null;
      while ((wMatch = wordRegex.exec(body)) !== null) {
        const wText = wMatch[4].trim();
        if (wText) {
          words.push({
            timeSec: parseTagTime(wMatch[1], wMatch[2], wMatch[3]),
            text: wText,
          });
        }
      }

      const plainText =
        words.length > 0
          ? words.map((w) => w.text).join(' ')
          : body.replace(/<\d{1,3}:\d{2}(?:[.,]\d{1,3})?>/g, '').trim();

      const resolvedStart = timeSec ?? (words[0]?.timeSec ?? null);
      if (
        explicitEndSec !== null &&
        resolvedStart !== null &&
        explicitEndSec <= resolvedStart + 0.05
      ) {
        explicitEndSec = null;
      }

      return {
        timeSec: resolvedStart,
        endSec: explicitEndSec,
        text: plainText,
        words,
      };
    })
    .filter((item): item is LrcLine => item !== null && item.text.length > 0);
  for (let i = 0; i < parsed.length; i++) {
    const line = parsed[i];
    const nextLineStart =
      i + 1 < parsed.length && parsed[i + 1].timeSec !== null
        ? parsed[i + 1].timeSec!
        : (line.timeSec ?? 0) + Math.max(2.5, line.words.length * 0.45);

    if (line.timeSec !== null && (line.endSec === undefined || line.endSec === null)) {
      line.endSec = Math.max(line.timeSec + 0.3, nextLineStart);
    }

    for (let j = 0; j < line.words.length; j++) {
      const w = line.words[j];
      if (w.endSec === undefined) {
        const nextWStart =
          j + 1 < line.words.length ? line.words[j + 1].timeSec : (line.endSec ?? w.timeSec + 0.4);
        w.endSec = Math.max(w.timeSec + 0.02, nextWStart);
      }
    }
  }

  return parsed;
}

export function formatLrcTag(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const hundredths = Math.floor((safe - Math.floor(safe)) * 100);
  return `[${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}]`;
}

export function formatWordTag(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const hundredths = Math.floor((safe - Math.floor(safe)) * 100);
  return `<${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}>`;
}

export function serializeEnhancedLrc(lines: LrcLine[]): string {
  return lines
    .map((l) => {
      if (l.words && l.words.length > 0 && l.timeSec !== null) {
        const wordsPart = l.words.map((w) => `${formatWordTag(w.timeSec)}${w.text}`).join(' ');
        const lastW = l.words[l.words.length - 1];
        const resolvedEnd = l.endSec ?? lastW.endSec;
        const endPart =
          resolvedEnd !== undefined && resolvedEnd !== null && resolvedEnd > lastW.timeSec + 0.02
            ? ` ${formatWordTag(resolvedEnd)}`
            : '';
        return `${formatLrcTag(l.timeSec)} ${wordsPart}${endPart}`;
      }
      if (l.timeSec !== null) {
        const endPart =
          l.endSec !== undefined && l.endSec !== null && l.endSec > l.timeSec + 0.05
            ? ` ${formatWordTag(l.endSec)}`
            : '';
        return `${formatLrcTag(l.timeSec)} ${l.text}${endPart}`;
      }
      return l.text;
    })
    .join('\n');
}
