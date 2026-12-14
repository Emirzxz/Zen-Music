import { describe, expect, it } from 'vitest';
import type { Track, UserPlaylist } from '../src/core/types';
import type { ImportedPlaylist, ImportedSong } from '../src/data/import/types';
import {
  buildDuplicateReport,
  collectLibraryTrackIds,
  detectDuplicatePlaylist,
  detectSongDuplicates,
} from '../src/data/import/duplicates';

const track = (id: string, title: string, artist: string): Track => ({
  id,
  title,
  artist,
  duration: 200,
  thumbnail: 't',
});

const song = (sourceId: string, title: string, artist: string, videoId?: string): ImportedSong => ({
  sourceId,
  title,
  artist,
  videoId,
  originalIndex: 1,
});

describe('duplicates.collectLibraryTrackIds', () => {
  it('collects ids from liked songs and user playlists', () => {
    const liked = [track('a', 'A', 'X')];
    const playlists: UserPlaylist[] = [{ id: 'p1', name: 'P', description: '', coverAccent: '#fff', createdAt: 0, updatedAt: 0, tracks: [track('b', 'B', 'Y')] }];
    const ids = collectLibraryTrackIds(liked, playlists);
    expect(ids.has('a')).toBe(true);
    expect(ids.has('b')).toBe(true);
  });
});

describe('duplicates.detectDuplicatePlaylist', () => {
  it('flags an exact ordered-track-set duplicate', () => {
    const incoming: ImportedPlaylist = {
      id: 'in',
      name: 'My Mix',
      description: '',
      source: 'local_backup',
      songs: [song('1', 'A', 'X', 'vidA'), song('2', 'B', 'Y', 'vidB')],
    };
    const existing: UserPlaylist[] = [
      { id: 'p1', name: 'My Mix', description: '', coverAccent: '#fff', createdAt: 0, updatedAt: 0, tracks: [track('vidA', 'A', 'X'), track('vidB', 'B', 'Y')] },
    ];
    const res = detectDuplicatePlaylist(incoming, existing);
    expect(res.isDuplicate).toBe(true);
    expect(res.playlistId).toBe('p1');
  });

  it('flags a name-only duplicate for skip/replace/merge', () => {
    const incoming: ImportedPlaylist = {
      id: 'in',
      name: 'My Mix',
      description: '',
      source: 'spotify',
      songs: [song('1', 'New Song', 'Z')],
    };
    const existing: UserPlaylist[] = [
      { id: 'p1', name: 'my mix', description: '', coverAccent: '#fff', createdAt: 0, updatedAt: 0, tracks: [track('other', 'Old', 'Q')] },
    ];
    const res = detectDuplicatePlaylist(incoming, existing);
    expect(res.isDuplicate).toBe(true);
    expect(res.playlistId).toBe('p1');
  });

  it('does not flag a genuinely new playlist', () => {
    const incoming: ImportedPlaylist = {
      id: 'in',
      name: 'Fresh',
      description: '',
      source: 'youtube_music',
      songs: [song('1', 'A', 'X')],
    };
    const res = detectDuplicatePlaylist(incoming, []);
    expect(res.isDuplicate).toBe(false);
  });
});

describe('duplicates.detectSongDuplicates', () => {
  it('reports imported songs already in the library', () => {
    const catalog = [track('vidA', 'A', 'X')];
    const libraryIds = new Set(['vida']);
    const songs = [song('1', 'A', 'X', 'vidA'), song('2', 'B', 'Y', 'vidB')];
    const entries = detectSongDuplicates(songs, catalog, libraryIds);
    expect(entries).toHaveLength(1);
    expect(entries[0].sourceId).toBe('1');
    expect(entries[0].matchedTrackId).toBe('vidA');
  });

  it('does not flag songs not in the library', () => {
    const catalog = [track('vidA', 'A', 'X'), track('vidB', 'B', 'Y')];
    const libraryIds = new Set<string>();
    const entries = detectSongDuplicates([song('1', 'A', 'X', 'vidA')], catalog, libraryIds);
    expect(entries).toHaveLength(0);
  });
});

describe('duplicates.buildDuplicateReport', () => {
  it('combines playlist and song duplicate info', () => {
    const incoming: ImportedPlaylist = {
      id: 'in',
      name: 'My Mix',
      description: '',
      source: 'local_backup',
      songs: [song('1', 'A', 'X', 'vidA')],
    };
    const existing: UserPlaylist[] = [
      { id: 'p1', name: 'My Mix', description: '', coverAccent: '#fff', createdAt: 0, updatedAt: 0, tracks: [track('vidA', 'A', 'X')] },
    ];
    const report = buildDuplicateReport(incoming, existing, [track('vidA', 'A', 'X')], []);
    expect(report.isDuplicatePlaylist).toBe(true);
    expect(report.songDuplicates).toHaveLength(1);
  });
});
