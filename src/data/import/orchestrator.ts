import type { Track, UserPlaylist } from '../../core/types';
import type {
  ImportedPlaylist,
  ImportOptions,
  ImportPreview,
  ImportResult,
  ImportedSong,
  MatchedSong,
  PlaylistImportSource,
} from './types';
import { matchPlaylist, matchSong } from './matching';
import { buildDuplicateReport } from './duplicates';
import { catalogRepository } from '../repositories/catalogRepository';

/**
 * Import Orchestrator
 *
 * Ties sources, smart matching, duplicate detection, preview and the actual
 * import together with asynchronous processing, retry and clear error
 * handling. The catalog used for matching is the user's local library; songs
 * not resolved locally are given a second chance via a catalog search (bounded
 * concurrency) so that imported tracks can still be matched to Zen-Music
 * content they haven't touched before.
 */

const DEFAULT_CONCURRENCY = 3;

async function withRetry<T>(fn: () => Promise<T>, retries = 2, delayMs = 600): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, delayMs * (attempt + 1)));
      }
    }
  }
  throw lastError;
}

/** Collect candidate tracks from the local library for matching. */
export function buildLocalMatchCatalog(
  likedSongs: Track[],
  userPlaylists: UserPlaylist[]
): Track[] {
  const seen = new Set<string>();
  const catalog: Track[] = [];
  for (const t of likedSongs) {
    if (!seen.has(t.id)) {
      seen.add(t.id);
      catalog.push(t);
    }
  }
  for (const pl of userPlaylists) {
    for (const t of pl.tracks) {
      if (!seen.has(t.id)) {
        seen.add(t.id);
        catalog.push(t);
      }
    }
  }
  return catalog;
}

/**
 * Search the catalog for a single song and return any plausible candidate.
 * Used only for songs that didn't match the local library.
 */
async function searchCatalogForSong(song: ImportedSong): Promise<Track[]> {
  try {
    const query = `${song.title} ${song.artist}`.trim();
    const results = await withRetry(() => catalogRepository.searchCatalog(query), 2, 500);
    return [...results.songs, ...results.videos].slice(0, 5);
  } catch {
    return [];
  }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await fn(items[index], index);
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

export interface BuildPreviewOptions {
  likedSongs: Track[];
  userPlaylists: UserPlaylist[];
  /** Also attempt catalog search for unmatched songs (network). */
  searchCatalog?: boolean;
}

/** Build a full import preview (matching + duplicates). */
export async function buildImportPreview(
  playlist: ImportedPlaylist,
  options: BuildPreviewOptions
): Promise<ImportPreview> {
  const localCatalog = buildLocalMatchCatalog(options.likedSongs, options.userPlaylists);

  // First pass: match against the local library.
  let matched = matchPlaylist(playlist.songs, localCatalog);

  // Second pass: for songs still unmatched, try a catalog search.
  if (options.searchCatalog) {
    const unresolved = matched
      .map((m, i) => ({ m, i }))
      .filter((x) => x.m.match.status === 'not_found');

    const searchResults = await mapWithConcurrency(
      unresolved,
      DEFAULT_CONCURRENCY,
      async ({ m }) => {
        const candidates = await searchCatalogForSong(m);
        if (candidates.length === 0) return { m, candidates } as const;
        const best = matchSong(m, candidates);
        return { m, candidates, best } as const;
      }
    );

    matched = matched.map((m) => {
      const found = searchResults.find((r) => r.m.sourceId === m.sourceId);
      if (!found) return m;
      if ('best' in found && found.best && found.best.track) {
        return { ...m, match: found.best };
      }
      return m;
    });
  }

  const matchedSongs = matched;
  const matchedList = matchedSongs.filter((m) => m.match.track && m.match.status !== 'not_found');
  const unmatchedList = matchedSongs.filter((m) => !m.match.track || m.match.status === 'not_found');

  const duplicates = buildDuplicateReport(
    playlist,
    options.userPlaylists,
    [...localCatalog, ...matchedList.map((m) => m.match.track!).filter(Boolean)],
    options.likedSongs
  );

  const duplicateSourceIds = new Set(duplicates.songDuplicates.map((d) => d.sourceId));

  return {
    playlist,
    totalSongs: playlist.songs.length,
    matched: matchedList,
    unmatched: unmatchedList,
    duplicates,
    summary: {
      total: playlist.songs.length,
      matched: matchedList.length,
      unmatched: unmatchedList.length,
      duplicate: [...duplicateSourceIds].length,
    },
  };
}

/** Manually assign a catalog track to an unmatched song. */
export function assignManualMatch(
  preview: ImportPreview,
  sourceId: string,
  track: Track
): ImportPreview {
  const matched = preview.matched
    .map((m) =>
      m.sourceId === sourceId
        ? { ...m, match: { status: 'exact' as const, score: 1, track, reasons: ['Penugasan manual'] } }
        : m
    )
    .concat(
      preview.unmatched
        .filter((m) => m.sourceId === sourceId)
        .map((m) => ({
          ...m,
          match: { status: 'exact' as const, score: 1, track, reasons: ['Penugasan manual'] },
        }))
    );

  const stillUnmatched = preview.unmatched.filter((m) => m.sourceId !== sourceId);
  return {
    ...preview,
    matched: matched.filter((m) => m.match.track),
    unmatched: stillUnmatched,
    summary: {
      total: preview.summary.total,
      matched: preview.summary.matched + 1,
      unmatched: stillUnmatched.length,
      duplicate: preview.summary.duplicate,
    },
  };
}

export interface PerformImportInput {
  source: PlaylistImportSource;
  playlist: ImportedPlaylist;
  /** Songs already matched during preview (includes catalog-search results). */
  matched: MatchedSong[];
  options: ImportOptions;
  userPlaylists: UserPlaylist[];
  onProgress?: (message: string, percent: number) => void;
}

/**
 * Execute the import: select songs, dedupe, preserve original order, and
 * resolve merge targets. Persistence is performed by the caller via the
 * library store, keeping this orchestrator testable.
 */
export async function performImport(input: PerformImportInput): Promise<ImportResult> {
  const { playlist, matched, options, userPlaylists, onProgress } = input;

  onProgress?.('Menyiapkan daftar lagu', 10);

  // Map matched songs back to their original playlist order.
  const bySourceId = new Map(matched.map((m) => [m.sourceId, m]));

  const selected = new Set(options.selectedSourceIds);
  const ordered: MatchedSong[] = [];
  const seenTrackIds = new Set<string>();
  let skippedCount = 0;

  for (const song of playlist.songs) {
    if (!selected.has(song.sourceId)) {
      skippedCount += 1;
      continue;
    }
    if (options.duplicateMode === 'skip' && songDuplicateWithin(song, ordered)) {
      skippedCount += 1;
      continue;
    }
    const m = bySourceId.get(song.sourceId);
    const result = m?.match ?? { status: 'not_found' as const, score: 0, track: null, reasons: ['Tidak ditemukan'] };
    const track = result.track ?? null;
    if (track && seenTrackIds.has(track.id)) {
      skippedCount += 1;
      continue;
    }
    if (track) seenTrackIds.add(track.id);
    ordered.push({ ...song, match: result });
  }

  onProgress?.('Menyimpan playlist', 80);

  const existing = options.mergeIntoExisting
    ? userPlaylists.find(
        (pl) => pl.name.trim().toLowerCase() === options.playlistName.trim().toLowerCase()
      )
    : undefined;

  if (existing) {
    const existingIds = new Set(existing.tracks.map((t) => t.id));
    const added = ordered
      .map((m) => m.match.track)
      .filter((t): t is Track => !!t && !existingIds.has(t.id));
    await input.onProgress?.('Menggabungkan ke playlist', 90);
    return {
      ok: true,
      playlistId: existing.id,
      importedCount: added.length,
      skippedCount,
    };
  }

  // A new playlist is created by the caller via persist (libraryActions).
  return {
    ok: true,
    importedCount: ordered.length,
    skippedCount,
  };
}

function songDuplicateWithin(song: ImportedSong, ordered: MatchedSong[]): boolean {
  const sig = `${song.title.toLowerCase()}|${song.artist.toLowerCase()}`;
  return ordered.some(
    (m) => `${m.title.toLowerCase()}|${m.artist.toLowerCase()}` === sig
  );
}
