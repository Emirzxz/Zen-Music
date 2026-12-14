import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track, UserPlaylist } from '../src/core/types';
import type { ImportedPlaylist, ImportedSong, PlaylistImportSource } from '../src/data/import/types';
import { matchSong } from '../src/data/import/matching';
import {
  assignManualMatch,
  buildImportPreview,
  buildLocalMatchCatalog,
  performImport,
} from '../src/data/import/orchestrator';
import { catalogRepository } from '../src/data/repositories/catalogRepository';

const track = (id: string, title: string, artist: string, duration = 200): Track => ({
  id,
  title,
  artist,
  duration,
  thumbnail: 't',
});

const song = (sourceId: string, title: string, artist: string, videoId?: string): ImportedSong => ({
  sourceId,
  title,
  artist,
  videoId,
  originalIndex: 1,
});

function buildMatched(playlist: ImportedPlaylist, libraryPlaylists: UserPlaylist[], extraCatalog: Track[] = []) {
  const catalog = [...buildLocalMatchCatalog([], libraryPlaylists), ...extraCatalog];
  return playlist.songs.map((song) => ({ ...song, match: matchSong(song, catalog) }));
}

const stubSource: PlaylistImportSource = {
  kind: 'local_backup',
  label: 'Local',
  isAvailable: async () => true,
  listPlaylists: async () => [],
  fetchPlaylist: async () => ({ id: 'x', name: 'x', description: '', source: 'local_backup', songs: [] }),
};

beforeEach(() => {
  vi.restoreAllMocks();
});

describe('orchestrator.buildLocalMatchCatalog', () => {
  it('dedupes tracks across liked songs and playlists', () => {
    const catalog = buildLocalMatchCatalog(
      [track('a', 'A', 'X')],
      [{ id: 'p', name: 'P', description: '', coverAccent: '#fff', createdAt: 0, updatedAt: 0, tracks: [track('a', 'A', 'X'), track('b', 'B', 'Y')] }]
    );
    expect(catalog).toHaveLength(2);
  });
});

describe('orchestrator.buildImportPreview', () => {
  const playlist: ImportedPlaylist = {
    id: 'in',
    name: 'Imported',
    description: '',
    source: 'spotify',
    songs: [
      song('1', 'Shape of You', 'Ed Sheeran', 'vid1'),
      song('2', 'Completely Unrelated', 'Nobody'),
    ],
  };

  const libraryPlaylists: UserPlaylist[] = [
    { id: 'pl1', name: 'Imported', description: '', coverAccent: '#fff', createdAt: 0, updatedAt: 0, tracks: [track('vid1', 'Shape of You', 'Ed Sheeran')] },
  ];

  it('builds a preview with matched/unmatched/duplicate summary', async () => {
    const preview = await buildImportPreview(playlist, {
      likedSongs: [],
      userPlaylists: libraryPlaylists,
      searchCatalog: false,
    });
    expect(preview.summary.total).toBe(2);
    expect(preview.summary.matched).toBe(1);
    expect(preview.summary.unmatched).toBe(1);
    expect(preview.matched[0].match.track?.id).toBe('vid1');
    expect(preview.unmatched[0].sourceId).toBe('2');
    // Song 1 matches a track already in the library -> duplicate.
    expect(preview.summary.duplicate).toBe(1);
  });

  it('uses catalog search for unmatched songs when enabled', async () => {
    vi.spyOn(catalogRepository, 'searchCatalog').mockResolvedValue({
      query: 'q',
      songs: [track('found', 'Shape of You', 'Ed Sheeran')],
      videos: [],
      artists: [],
      albums: [],
      playlists: [],
      source: 'musicmu_server',
    });

    const emptyPlaylist: ImportedPlaylist = {
      id: 'in2',
      name: 'Empty Library',
      description: '',
      source: 'spotify',
      songs: [song('1', 'Shape of You', 'Ed Sheeran')],
    };
    const preview = await buildImportPreview(emptyPlaylist, {
      likedSongs: [],
      userPlaylists: [],
      searchCatalog: true,
    });
    expect(preview.summary.matched).toBe(1);
    expect(preview.matched[0].match.track?.id).toBe('found');
  });

  it('does not call catalog search when disabled', async () => {
    const spy = vi.spyOn(catalogRepository, 'searchCatalog');
    await buildImportPreview(playlist, { likedSongs: [], userPlaylists: [], searchCatalog: false });
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('orchestrator.assignManualMatch', () => {
  it('assigns a manual track and moves song from unmatched to matched', () => {
    const playlist: ImportedPlaylist = {
      id: 'in',
      name: 'X',
      description: '',
      source: 'spotify',
      songs: [song('1', 'Unknown Song', 'Nobody')],
    };
    const preview = {
      playlist,
      totalSongs: 1,
      matched: [] as never[],
      unmatched: [{ ...song('1', 'Unknown Song', 'Nobody'), match: { status: 'not_found' as const, score: 0, track: null, reasons: [] } }],
      duplicates: { isDuplicatePlaylist: false, songDuplicates: [] },
      summary: { total: 1, matched: 0, unmatched: 1, duplicate: 0 },
    };
    const next = assignManualMatch(preview, '1', track('manual', 'Unknown Song', 'Nobody'));
    expect(next.summary.matched).toBe(1);
    expect(next.summary.unmatched).toBe(0);
    expect(next.matched[0].match.track?.id).toBe('manual');
  });
});

describe('orchestrator.performImport', () => {
  const playlist: ImportedPlaylist = {
    id: 'in',
    name: 'Imported',
    description: '',
    source: 'spotify',
    songs: [
      song('1', 'Shape of You', 'Ed Sheeran', 'vid1'),
      song('2', 'Blinding Lights', 'The Weeknd', 'vid2'),
      song('3', 'Shape of You', 'Ed Sheeran', 'vid1'), // duplicate within playlist
      song('4', 'Unknown Track', 'Nobody'),
    ],
  };
  const libraryPlaylists: UserPlaylist[] = [
    { id: 'pl1', name: 'Imported', description: '', coverAccent: '#fff', createdAt: 0, updatedAt: 0, tracks: [track('vid1', 'Shape of You', 'Ed Sheeran')] },
  ];

  it('imports selected songs in original order, skipping unselected', async () => {
    const result = await performImport({
      source: stubSource,
      playlist,
      matched: buildMatched(playlist, libraryPlaylists),
      options: {
        playlistName: 'Imported',
        selectedSourceIds: ['1', '2'],
        duplicateMode: 'keep',
        mergeIntoExisting: false,
      },
      userPlaylists: libraryPlaylists,
    });
    expect(result.ok).toBe(true);
    expect(result.importedCount).toBe(2);
    expect(result.skippedCount).toBe(2); // songs 3 & 4 skipped (not selected)
  });

  it('skips in-playlist duplicates when duplicateMode=skip', async () => {
    const result = await performImport({
      source: stubSource,
      playlist,
      matched: buildMatched(playlist, libraryPlaylists),
      options: {
        playlistName: 'Imported',
        selectedSourceIds: ['1', '2', '3'],
        duplicateMode: 'skip',
        mergeIntoExisting: false,
      },
      userPlaylists: libraryPlaylists,
    });
    expect(result.importedCount).toBe(2); // 1 and 2; 3 is a duplicate of 1
    expect(result.skippedCount).toBe(2); // 3 (duplicate) + 4 (not selected)
  });

  it('reports merge target when merging into existing playlist', async () => {
    const result = await performImport({
      source: stubSource,
      playlist,
      matched: buildMatched(playlist, libraryPlaylists, [track('vid2', 'Blinding Lights', 'The Weeknd')]),
      options: {
        playlistName: 'Imported',
        selectedSourceIds: ['1', '2'],
        duplicateMode: 'keep',
        mergeIntoExisting: true,
      },
      userPlaylists: libraryPlaylists,
    });
    expect(result.ok).toBe(true);
    expect(result.playlistId).toBe('pl1');
    // vid1 already in library -> only vid2 added on merge.
    expect(result.importedCount).toBe(1);
  });
});
