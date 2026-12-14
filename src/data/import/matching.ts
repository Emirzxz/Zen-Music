import type { Track } from '../../core/types';
import type { ImportedSong, MatchedSong, MatchResult, MatchStatus } from './types';

/**
 * Smart Song Matching
 *
 * Matches an imported song against the Zen-Music catalog using, in priority
 * order: YouTube video id, title, artist, album and duration. The matcher is
 * deterministic and purely synchronous so it can be unit-tested without a
 * network. It never silently swaps in an irrelevant song — below the
 * "possible" threshold the result is `not_found` and the user is prompted to
 * pick a match manually.
 */

const FEAT_PATTERN =
  /\s*[-–—(]?\s*(feat\.?|ft\.?|featuring|with|remaster(ed)?|version|vol\.?|volume|edition|live|acoustic|instrumental|sped\s*up|slowed|remix)\b[^)]*\)?/gi;

/** Lowercase, strip punctuation, collapse whitespace, drop feat/remaster tags. */
export function normalizeTitle(input: string): string {
  return (input || '')
    .toLowerCase()
    .replace(FEAT_PATTERN, ' ')
    .replace(/[.,/#!$%^&*;:{}=\-_`~()'"<>[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeArtist(input: string): string {
  return (input || '')
    .toLowerCase()
    .replace(/[.,/#!$%^&*;:{}=\-_`~()'"<>[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(value: string): string[] {
  return normalizeTitle(value).split(' ').filter(Boolean);
}

/** Ratio of shared tokens (Jaccard) between two strings. */
export function tokenSimilarity(a: string, b: string): number {
  const ta = new Set(tokenize(a));
  const tb = new Set(tokenize(b));
  if (ta.size === 0 || tb.size === 0) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter += 1;
  const union = ta.size + tb.size - inter;
  return union === 0 ? 0 : inter / union;
}

function durationDiff(a?: number, b?: number): number | null {
  if (typeof a !== 'number' || typeof b !== 'number' || !isFinite(a) || !isFinite(b)) return null;
  return Math.abs(a - b);
}

function leadingTokenSimilarity(a: string, b: string): number {
  const ta = tokenize(a).slice(0, 3);
  const tb = tokenize(b).slice(0, 3);
  const shorter = Math.min(ta.length, tb.length);
  if (shorter === 0) return 0;
  let shared = 0;
  for (let i = 0; i < shorter; i += 1) {
    if (ta[i] === tb[i]) shared += 1;
    else break;
  }
  return shared / shorter;
}

export interface MatchThresholds {
  exactTitle: number;
  highTitle: number;
  possibleTitle: number;
  highArtist: number;
  possibleArtist: number;
  exactDurationSec: number;
  looseDurationSec: number;
}

export const DEFAULT_THRESHOLDS: MatchThresholds = {
  exactTitle: 1.0,
  highTitle: 0.9,
  possibleTitle: 0.7,
  highArtist: 0.85,
  possibleArtist: 0.6,
  exactDurationSec: 2,
  looseDurationSec: 12,
};

/**
 * Match a single imported song against a catalog of Zen-Music tracks.
 * Returns the best scoring candidate with an explanation of why.
 */
export function matchSong(
  song: ImportedSong,
  catalog: Track[],
  thresholds: MatchThresholds = DEFAULT_THRESHOLDS
): MatchResult {
  if (!catalog || catalog.length === 0) {
    return { status: 'not_found', score: 0, track: null, reasons: ['Katalog kosong'] };
  }

  const songTitleNorm = normalizeTitle(song.title);
  const songArtistNorm = normalizeArtist(song.artist);

  let best: { track: Track; score: number; status: MatchStatus; reasons: string[] } | null = null;

  for (const track of catalog) {
    const reasons: string[] = [];
    let score = 0;
    let status: MatchStatus = 'not_found';

    const dur = durationDiff(song.durationSec, track.duration);

    // 1. YouTube video id — exact, unambiguous match.
    if (song.videoId && track.id === song.videoId) {
      score = 1;
      status = 'exact';
      reasons.push('Video ID cocok');
    } else {
      const titleSim = tokenSimilarity(songTitleNorm, normalizeTitle(track.title));
      const artistSim = tokenSimilarity(songArtistNorm, normalizeArtist(track.artist));
      const leadTitle = leadingTokenSimilarity(songTitleNorm, normalizeTitle(track.title));

      if (titleSim >= thresholds.exactTitle && artistSim >= thresholds.highArtist) {
        score = 0.98;
        status = 'exact';
        reasons.push('Judul & artis persis');
      } else if (
        (titleSim >= thresholds.highTitle || leadTitle >= thresholds.highTitle) &&
        artistSim >= thresholds.highArtist
      ) {
        score = 0.9;
        status = 'high_confidence';
        reasons.push('Judul & artis sangat cocok');
      } else if (
        titleSim >= thresholds.highTitle &&
        artistSim >= thresholds.possibleArtist &&
        (dur === null || dur <= thresholds.exactDurationSec)
      ) {
        score = 0.8;
        status = 'high_confidence';
        reasons.push('Judul cocok, artis mirip');
      } else if (
        (titleSim >= thresholds.possibleTitle || leadTitle >= thresholds.possibleTitle) &&
        artistSim >= thresholds.possibleArtist
      ) {
        score = 0.65;
        status = 'possible';
        reasons.push('Judul & artis mungkin cocok');
      } else if (
        artistSim >= thresholds.highArtist &&
        leadTitle >= thresholds.possibleTitle &&
        (dur === null || dur <= thresholds.looseDurationSec)
      ) {
        score = 0.6;
        status = 'possible';
        reasons.push('Artis cocok, judul mendekati');
      } else {
        score = Math.max(titleSim, artistSim * 0.5);
        status = 'not_found';
        reasons.push('Tidak cukup relevan');
      }
    }

    // Duration is a tie-breaker, never the sole justification for a match.
    if (dur !== null && status !== 'exact' && status !== 'high_confidence') {
      if (dur > thresholds.looseDurationSec) {
        score *= 0.5;
        reasons.push(`Durasi berbeda (${dur.toFixed(0)}s)`);
      } else if (dur <= thresholds.exactDurationSec) {
        score *= 1.05;
      }
    }

    if (!best || score > best.score) {
      best = { track, score, status, reasons };
    }
  }

  if (!best) {
    return { status: 'not_found', score: 0, track: null, reasons: ['Tidak ditemukan'] };
  }

  return {
    status: best.status,
    score: Math.min(1, best.score),
    track: best.status === 'not_found' ? null : best.track,
    reasons: best.reasons,
  };
}

/**
 * Match every imported song against the catalog, preserving source order.
 * Songs below `possible` are reported as `not_found` with `track: null` so the
 * UI can offer manual matching.
 */
export function matchPlaylist(
  songs: ImportedSong[],
  catalog: Track[],
  thresholds: MatchThresholds = DEFAULT_THRESHOLDS
): MatchedSong[] {
  return songs.map((song) => ({ ...song, match: matchSong(song, catalog, thresholds) }));
}

export type { MatchedSong } from './types';
