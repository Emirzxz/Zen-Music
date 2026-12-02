import type { LyricLine } from './types';

const LRC_TAG_REGEX = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

export function parseSyncedLyrics(lrcText: string | undefined | null): LyricLine[] {
  if (!lrcText || typeof lrcText !== 'string') return [];

  const lines: LyricLine[] = [];
  const rawRows = lrcText.split(/\r?\n/);

  for (const row of rawRows) {
    const matches = [...row.matchAll(LRC_TAG_REGEX)];
    if (matches.length === 0) continue;

    const cleanText = row.replace(LRC_TAG_REGEX, '').trim();
    if (!cleanText) continue;

    for (const m of matches) {
      const minutes = parseInt(m[1], 10);
      const seconds = parseInt(m[2], 10);
      const fractionRaw = m[3] || '0';
      const fraction =
        fractionRaw.length === 1
          ? parseInt(fractionRaw, 10) / 10
          : fractionRaw.length === 2
            ? parseInt(fractionRaw, 10) / 100
            : parseInt(fractionRaw.slice(0, 3), 10) / 1000;

      const timeSec = minutes * 60 + seconds + fraction;
      if (Number.isFinite(timeSec) && timeSec >= 0) {
        lines.push({ timeSec, text: cleanText });
      }
    }
  }

  lines.sort((a, b) => a.timeSec - b.timeSec);
  return lines;
}

/**
 * Binary search O(log n) to locate active lyric line index for current playback second.
 */
export function findActiveLyricIndex(lines: LyricLine[], currentTimeSec: number): number {
  if (lines.length === 0 || currentTimeSec < lines[0].timeSec - 0.15) {
    return -1;
  }

  let low = 0;
  let high = lines.length - 1;
  let result = 0;

  while (low <= high) {
    const mid = (low + high) >>> 1;
    if (lines[mid].timeSec <= currentTimeSec + 0.15) {
      result = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return result;
}
