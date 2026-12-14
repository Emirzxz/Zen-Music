import { describe, expect, it } from 'vitest';
import {
  formatDuration,
  parseDurationValue,
  upgradeThumbnailUrl,
} from '../src/core/formatters';
import { findActiveLyricIndex, parseSyncedLyrics } from '../src/core/lrcParser';

describe('Core Formatters & LRC Synced Lyrics Engine', () => {
  it('formats track durations accurately including hours', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(213)).toBe('3:33');
    expect(formatDuration(3725)).toBe('1:02:05');
  });

  it('parses numeric and string durations safely', () => {
    expect(parseDurationValue(242)).toBe(242);
    expect(parseDurationValue('3:33')).toBe(213);
    expect(parseDurationValue('1:00:05')).toBe(3605);
    expect(parseDurationValue('')).toBe(0);
  });

  it('upgrades low-res YouTube Music thumbnails to high-res without breaking valid URLs', () => {
    const raw =
      'https://yt3.googleusercontent.com/xrGDyYO3umAVFdsdyIM2G451=w120-h120-l90-rj';
    expect(upgradeThumbnailUrl(raw, '5F28ye50-Kc', 'high')).toContain('=w544-h544');
    expect(upgradeThumbnailUrl('', '5F28ye50-Kc', 'high')).toBe(
      'https://i.ytimg.com/vi/5F28ye50-Kc/hqdefault.jpg'
    );
  });

  it('parses LRC timestamps and finds active line via binary search', () => {
    const sampleLrc = `[00:04.46] Hari-hari berulang
[00:06.76] Misteri lenyap senang
[00:11.22] Lebih sering keluar ke alam`;

    const lines = parseSyncedLyrics(sampleLrc);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toEqual({ timeSec: 4.46, text: 'Hari-hari berulang' });
    expect(findActiveLyricIndex(lines, 1.0)).toBe(-1);
    expect(findActiveLyricIndex(lines, 5.0)).toBe(0);
    expect(findActiveLyricIndex(lines, 7.2)).toBe(1);
    expect(findActiveLyricIndex(lines, 25.0)).toBe(2);
  });
});
