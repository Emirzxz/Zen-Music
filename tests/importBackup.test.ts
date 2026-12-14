import { beforeEach, describe, expect, it } from 'vitest';
import {
  BACKUP_APP_TAG,
  CURRENT_BACKUP_VERSION,
  exportLibraryBackup,
  exportPlaylistBackup,
  playlistBackupToImportedPlaylist,
  restoreLibraryBackup,
  validateBackup,
} from '../src/data/import/backup';
import { localPersistence } from '../src/data/storage/localPersistence';
import type { UserPlaylist } from '../src/core/types';

const playlist: UserPlaylist = {
  id: 'pl_1',
  name: 'My Mix',
  description: 'test',
  coverAccent: '#E11D48',
  createdAt: 1000,
  updatedAt: 2000,
  tracks: [
    { id: 'v1', title: 'Song A', artist: 'X', duration: 200, thumbnail: 't1' },
    { id: 'v2', title: 'Song B', artist: 'Y', duration: 180, thumbnail: 't2' },
  ],
};

beforeEach(() => {
  localStorage.clear();
});

describe('backup.validateBackup', () => {
  it('accepts a valid library backup', () => {
    const json = JSON.stringify({
      app: BACKUP_APP_TAG,
      schemaVersion: CURRENT_BACKUP_VERSION,
      likedSongs: [{ id: 'a', title: 'A', artist: 'X', duration: 1, thumbnail: 't' }],
      userPlaylists: [],
      savedCollections: [],
      recentTracks: [],
      searchHistory: [],
      settings: {},
    });
    const res = validateBackup(json);
    expect(res.ok).toBe(true);
    expect(res.version).toBe(CURRENT_BACKUP_VERSION);
  });

  it('accepts a valid single-playlist backup', () => {
    const json = JSON.stringify({
      app: BACKUP_APP_TAG,
      schemaVersion: CURRENT_BACKUP_VERSION,
      kind: 'playlist',
      playlist,
    });
    const res = validateBackup(json);
    expect(res.ok).toBe(true);
  });

  it('rejects malformed JSON', () => {
    expect(validateBackup('{not json').ok).toBe(false);
  });

  it('rejects foreign backups (wrong app tag)', () => {
    const json = JSON.stringify({ app: 'OtherApp', schemaVersion: 1, userPlaylists: [] });
    expect(validateBackup(json).ok).toBe(false);
  });

  it('rejects future-version backups', () => {
    const json = JSON.stringify({
      app: BACKUP_APP_TAG,
      schemaVersion: CURRENT_BACKUP_VERSION + 5,
      userPlaylists: [],
    });
    expect(validateBackup(json).ok).toBe(false);
  });

  it('migrates legacy unversioned exports', () => {
    const json = JSON.stringify({
      app: BACKUP_APP_TAG,
      likedSongs: [{ id: 'a', title: 'A', artist: 'X', duration: 1, thumbnail: 't' }],
      userPlaylists: [],
    });
    const res = validateBackup(json);
    expect(res.ok).toBe(true);
    expect(res.version).toBe(CURRENT_BACKUP_VERSION);
  });
});

describe('backup.export / restore', () => {
  it('exports and round-trips a full library backup', () => {
    localPersistence.saveUserPlaylists([playlist]);
    const json = exportLibraryBackup();
    const parsed = JSON.parse(json);
    expect(parsed.app).toBe(BACKUP_APP_TAG);
    expect(parsed.schemaVersion).toBe(CURRENT_BACKUP_VERSION);

    // Clear and restore non-destructively.
    localPersistence.saveUserPlaylists([]);
    const result = restoreLibraryBackup(json);
    expect(result.ok).toBe(true);
    expect(localPersistence.getUserPlaylists()).toHaveLength(1);
    expect(localPersistence.getUserPlaylists()[0].name).toBe('My Mix');
  });

  it('merges on non-destructive restore without wiping existing data', () => {
    localPersistence.saveUserPlaylists([playlist]);
    const json = exportLibraryBackup();

    const existing: UserPlaylist = {
      id: 'pl_keep',
      name: 'Kept',
      description: '',
      coverAccent: '#fff',
      createdAt: 0,
      updatedAt: 0,
      tracks: [],
    };
    localPersistence.saveUserPlaylists([existing]);

    restoreLibraryBackup(json);
    const result = localPersistence.getUserPlaylists();
    expect(result.some((p) => p.id === 'pl_keep')).toBe(true);
    expect(result.some((p) => p.id === 'pl_1')).toBe(true);
  });

  it('destructively replaces only with explicit consent', () => {
    localPersistence.saveUserPlaylists([playlist]);
    const json = exportLibraryBackup();
    localPersistence.saveUserPlaylists([
      { id: 'pl_other', name: 'Other', description: '', coverAccent: '#fff', createdAt: 0, updatedAt: 0, tracks: [] },
    ]);
    restoreLibraryBackup(json, { replace: true });
    const result = localPersistence.getUserPlaylists();
    expect(result.some((p) => p.id === 'pl_other')).toBe(false);
    expect(result.some((p) => p.id === 'pl_1')).toBe(true);
  });

  it('returns error for a playlist backup passed to library restore', () => {
    const json = exportPlaylistBackup(playlist);
    const result = restoreLibraryBackup(json);
    expect(result.ok).toBe(false);
  });
});

describe('backup.playlistBackupToImportedPlaylist', () => {
  it('converts a playlist backup into an importable playlist', () => {
    const json = exportPlaylistBackup(playlist);
    const res = playlistBackupToImportedPlaylist(json);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.playlist.name).toBe('My Mix');
      expect(res.playlist.source).toBe('local_backup');
      expect(res.playlist.songs).toHaveLength(2);
      expect(res.playlist.songs[0].videoId).toBe('v1');
      expect(res.playlist.songs[0].originalIndex).toBe(1);
    }
  });

  it('rejects a library backup as a single playlist', () => {
    localPersistence.saveUserPlaylists([playlist]);
    const json = exportLibraryBackup();
    const res = playlistBackupToImportedPlaylist(json);
    expect(res.ok).toBe(false);
  });
});
