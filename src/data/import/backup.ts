import type {
  AppSettings,
  RecentTrackEntry,
  SavedCollection,
  Track,
  UserPlaylist,
} from '../../core/types';
import { localPersistence } from '../storage/localPersistence';
import type { ImportedPlaylist, ImportSourceKind } from './types';

/**
 * Local Backup & Restore
 *
 * Versioned, validated backup format with forward-migration support. The
 * current schema is `version: 1`. Backups carry a magic `app` marker and a
 * `schemaVersion` so we can validate and migrate older/foreign payloads
 * safely. Restore never destroys existing library data unless the caller
 * explicitly requests a destructive replace.
 */

export const BACKUP_APP_TAG = 'Zen-Music';
export const CURRENT_BACKUP_VERSION = 1;

export interface LibraryBackupV1 {
  app: 'Zen-Music';
  schemaVersion: number;
  exportedAt: string;
  likedSongs: Track[];
  userPlaylists: UserPlaylist[];
  savedCollections: SavedCollection[];
  recentTracks: RecentTrackEntry[];
  searchHistory: string[];
  settings: AppSettings;
}

/** A single-playlist export (used by "Export playlist to JSON"). */
export interface PlaylistBackupV1 {
  app: 'Zen-Music';
  schemaVersion: number;
  kind: 'playlist';
  exportedAt: string;
  playlist: UserPlaylist;
  source: ImportSourceKind | 'local';
}

export interface BackupValidationResult {
  ok: boolean;
  error?: string;
  version?: number;
  payload?: LibraryBackupV1 | PlaylistBackupV1;
}

export type BackupKind = 'library' | 'playlist';

export function detectBackupKind(payload: Record<string, unknown>): BackupKind | null {
  if (!payload || payload.app !== BACKUP_APP_TAG) return null;
  if (payload.kind === 'playlist') return 'playlist';
  if (Array.isArray(payload.userPlaylists) || Array.isArray(payload.likedSongs)) return 'library';
  return null;
}

function isTrack(v: unknown): v is Track {
  return (
    !!v &&
    typeof v === 'object' &&
    typeof (v as Track).id === 'string' &&
    typeof (v as Track).title === 'string'
  );
}

function isUserPlaylist(v: unknown): v is UserPlaylist {
  if (!v || typeof v !== 'object') return false;
  const pl = v as Partial<UserPlaylist>;
  return typeof pl.id === 'string' && typeof pl.name === 'string' && Array.isArray(pl.tracks);
}

function sanitizeTracks(arr: unknown): Track[] {
  if (!Array.isArray(arr)) return [];
  return arr.filter(isTrack);
}

function sanitizePlaylists(arr: unknown): UserPlaylist[] {
  if (!Array.isArray(arr)) return [];
  return arr
    .filter(isUserPlaylist)
    .map((pl) => ({
      ...pl,
      tracks: sanitizeTracks(pl.tracks),
      createdAt: typeof pl.createdAt === 'number' ? pl.createdAt : Date.now(),
      updatedAt: typeof pl.updatedAt === 'number' ? pl.updatedAt : Date.now(),
      coverAccent: typeof pl.coverAccent === 'string' ? pl.coverAccent : '#E11D48',
      description: typeof pl.description === 'string' ? pl.description : '',
    }));
}

/**
 * Validate and parse a backup JSON string. Handles unknown versions via
 * migration and rejects malformed/foreign payloads with a clear error.
 */
export function validateBackup(jsonString: string): BackupValidationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonString);
  } catch {
    return { ok: false, error: 'JSON tidak valid' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Backup bukan objek JSON' };
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.app !== BACKUP_APP_TAG) {
    return { ok: false, error: 'Bukan backup Zen-Music (tag aplikasi tidak cocok)' };
  }

  const rawVersion = typeof obj.schemaVersion === 'number' ? obj.schemaVersion : 0;
  const version = rawVersion === 0 && typeof obj.version === 'number' ? obj.version : rawVersion;

  // Migrate from older/legacy shapes (e.g. unversioned exports without schemaVersion).
  const migrated = migrateBackup(obj, version);
  if (migrated.__migrateError) {
    return { ok: false, error: String(migrated.__migrateError), version };
  }
  const kind = detectBackupKind(migrated);
  if (!kind) {
    return { ok: false, error: 'Format backup tidak dikenali', version };
  }

  if (kind === 'library') {
    const payload = {
      ...(migrated as Record<string, unknown>),
      schemaVersion: CURRENT_BACKUP_VERSION,
      likedSongs: sanitizeTracks(migrated.likedSongs),
      userPlaylists: sanitizePlaylists(migrated.userPlaylists),
      savedCollections: Array.isArray(migrated.savedCollections)
        ? (migrated.savedCollections as SavedCollection[])
        : [],
      recentTracks: Array.isArray(migrated.recentTracks)
        ? (migrated.recentTracks as RecentTrackEntry[])
        : [],
      searchHistory: Array.isArray(migrated.searchHistory)
        ? (migrated.searchHistory as string[])
        : [],
      settings: { ...localPersistence.getSettings(), ...(migrated.settings as object) },
    } as LibraryBackupV1;
    return { ok: true, version: CURRENT_BACKUP_VERSION, payload };
  }

  const pl = migrated.playlist;
  if (!isUserPlaylist(pl)) {
    return { ok: false, error: 'Playlist dalam backup tidak valid', version };
  }
  const payload = {
    ...(migrated as Record<string, unknown>),
    schemaVersion: CURRENT_BACKUP_VERSION,
    playlist: sanitizePlaylists([pl])[0],
  } as PlaylistBackupV1;
  return { ok: true, version: CURRENT_BACKUP_VERSION, payload };
}

/**
 * Forward-migrate legacy backup payloads to the current shape. Unknown future
 * versions are rejected rather than corrupted.
 */
function migrateBackup(obj: Record<string, unknown>, version: number): Record<string, unknown> {
  if (version > CURRENT_BACKUP_VERSION) {
    // Cannot safely migrate a newer format — refuse.
    return { ...obj, __migrateError: 'Versi backup lebih baru dari yang didukung' };
  }

  // Legacy unversioned exports used `likedSongs`/`userPlaylists` directly and
  // may lack `schemaVersion`. Normalise keys.
  const out: Record<string, unknown> = { ...obj };
  if (typeof out.schemaVersion !== 'number') {
    out.schemaVersion = CURRENT_BACKUP_VERSION;
  }
  if (typeof out.exportedAt !== 'string') {
    out.exportedAt = new Date().toISOString();
  }
  return out;
}

/** Serialize a full library snapshot to a versioned JSON string. */
export function exportLibraryBackup(): string {
  const snapshot: LibraryBackupV1 = {
    app: BACKUP_APP_TAG,
    schemaVersion: CURRENT_BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    likedSongs: localPersistence.getLikedSongs(),
    userPlaylists: localPersistence.getUserPlaylists(),
    savedCollections: localPersistence.getSavedCollections(),
    recentTracks: localPersistence.getRecentTracks(),
    searchHistory: localPersistence.getSearchHistory(),
    settings: localPersistence.getSettings(),
  };
  return JSON.stringify(snapshot, null, 2);
}

/** Serialize a single user playlist to a versioned JSON string. */
export function exportPlaylistBackup(playlist: UserPlaylist): string {
  const payload: PlaylistBackupV1 = {
    app: BACKUP_APP_TAG,
    schemaVersion: CURRENT_BACKUP_VERSION,
    kind: 'playlist',
    exportedAt: new Date().toISOString(),
    playlist,
    source: 'local',
  };
  return JSON.stringify(payload, null, 2);
}

export interface RestoreOptions {
  /** When true, existing library data is replaced (destructive). */
  replace?: boolean;
}

export interface RestoreResult {
  ok: boolean;
  error?: string;
  importedPlaylistId?: string;
}

/**
 * Restore from a validated library backup. Non-destructive by default: data is
 * merged (playlists are appended, deduped by id). With `replace: true` the
 * caller has explicitly consented to a full overwrite.
 */
export function restoreLibraryBackup(
  jsonString: string,
  options: RestoreOptions = {}
): RestoreResult {
  const validation = validateBackup(jsonString);
  if (!validation.ok || !validation.payload) {
    return { ok: false, error: validation.error || 'Backup tidak valid' };
  }
  if (detectBackupKind((validation.payload as unknown) as Record<string, unknown>) !== 'library') {
    return { ok: false, error: 'Backup ini hanya berisi satu playlist, bukan pustaka penuh' };
  }

  const data = validation.payload as LibraryBackupV1;

  if (options.replace) {
    localPersistence.saveLikedSongs(data.likedSongs);
    localPersistence.saveUserPlaylists(data.userPlaylists);
    localPersistence.saveSavedCollections(data.savedCollections);
    localPersistence.saveRecentTracks(data.recentTracks);
    localPersistence.saveSearchHistory(data.searchHistory);
    localPersistence.saveSettings(data.settings);
  } else {
    // Merge: keep existing playlists, append missing ones (dedup by id).
    const existing = localPersistence.getUserPlaylists();
    const existingIds = new Set(existing.map((p) => p.id));
    const merged = [
      ...existing,
      ...data.userPlaylists.filter((p) => !existingIds.has(p.id)),
    ];
    localPersistence.saveUserPlaylists(merged);

    const likedIds = new Set(localPersistence.getLikedSongs().map((t) => t.id));
    localPersistence.saveLikedSongs([
      ...localPersistence.getLikedSongs(),
      ...data.likedSongs.filter((t) => !likedIds.has(t.id)),
    ]);

    const savedIds = new Set(localPersistence.getSavedCollections().map((c) => c.browseId));
    localPersistence.saveSavedCollections([
      ...localPersistence.getSavedCollections(),
      ...data.savedCollections.filter((c) => !savedIds.has(c.browseId)),
    ]);
  }

  return { ok: true };
}

/** Convert a validated single-playlist backup into an importable playlist. */
export function playlistBackupToImportedPlaylist(
  jsonString: string
): { ok: true; playlist: ImportedPlaylist } | { ok: false; error: string } {
  const validation = validateBackup(jsonString);
  if (!validation.ok || !validation.payload) {
    return { ok: false, error: validation.error || 'Backup tidak valid' };
  }
  if (detectBackupKind((validation.payload as unknown) as Record<string, unknown>) !== 'playlist') {
    return { ok: false, error: 'File ini adalah backup pustaka penuh, bukan satu playlist' };
  }
  const data = validation.payload as PlaylistBackupV1;
  const pl = data.playlist;
  const playlist: ImportedPlaylist = {
    id: pl.id,
    name: pl.name,
    description: pl.description,
    artwork: pl.coverAccent,
    source: data.source === 'local' ? 'local_backup' : data.source,
    songs: pl.tracks.map((t, i) => ({
      sourceId: t.id,
      title: t.title,
      artist: t.artist,
      album: t.albumTitle,
      durationSec: t.duration,
      videoId: t.id,
      originalIndex: i + 1,
      artwork: t.thumbnail,
    })),
    meta: { description: pl.description, createdAt: pl.createdAt },
  };
  return { ok: true, playlist };
}
