import type { Track } from '../../core/types';

export type ImportSourceKind = 'local_backup' | 'spotify' | 'youtube_music';

export type MatchStatus = 'exact' | 'high_confidence' | 'possible' | 'not_found';

/** A song as it appears inside an imported playlist, before matching. */
export interface ImportedSong {
  /** Stable id assigned by the source (e.g. Spotify track uri/id, YouTube videoId, or backup key). */
  sourceId: string;
  title: string;
  artist: string;
  album?: string;
  durationSec?: number;
  /** YouTube video id when the source provides it. */
  videoId?: string;
  /** Original position in the source playlist (1-based). */
  originalIndex: number;
  /** Artwork URL when available. */
  artwork?: string;
}

export interface ImportedPlaylist {
  id: string;
  name: string;
  description: string;
  artwork?: string;
  source: ImportSourceKind;
  songs: ImportedSong[];
  /** Raw source metadata preserved for round-trip backup. */
  meta?: Record<string, unknown>;
}

export interface MatchResult {
  status: MatchStatus;
  score: number;
  /** Matched Zen-Music track, if any. */
  track: Track | null;
  reasons: string[];
}

export type MatchedSong = ImportedSong & {
  match: MatchResult;
};

export type DuplicateKind = 'playlist' | 'song';

export interface DuplicateReport {
  isDuplicatePlaylist: boolean;
  existingPlaylistId?: string;
  existingPlaylistName?: string;
  songDuplicates: SongDuplicateEntry[];
}

export interface SongDuplicateEntry {
  sourceId: string;
  title: string;
  artist: string;
  matchedTrackId: string;
  count: number;
}

export interface ImportPreview {
  playlist: ImportedPlaylist;
  totalSongs: number;
  matched: MatchedSong[];
  unmatched: MatchedSong[];
  duplicates: DuplicateReport;
  /** Aggregate counts for the summary header. */
  summary: {
    total: number;
    matched: number;
    unmatched: number;
    duplicate: number;
  };
}

export type ImportMode = 'skip' | 'replace' | 'merge';

export interface ImportOptions {
  playlistName: string;
  /** Which songs the user selected to import (by sourceId). */
  selectedSourceIds: string[];
  /** How to handle duplicate songs within the imported playlist. */
  duplicateMode: 'skip' | 'keep';
  /** Whether to merge into an existing playlist with the same name. */
  mergeIntoExisting: boolean;
}

export interface ImportResult {
  ok: boolean;
  playlistId?: string;
  importedCount: number;
  skippedCount: number;
  error?: string;
}

export interface ImportProgress {
  phase: 'idle' | 'fetching' | 'matching' | 'duplicate_check' | 'importing' | 'done' | 'error';
  message: string;
  percent: number;
}

/** Generic interface every import source implements. */
export interface PlaylistImportSource {
  readonly kind: ImportSourceKind;
  /** Human-readable label for the source card. */
  readonly label: string;
  /** Whether this source is currently configured/available. */
  isAvailable(): Promise<boolean>;
  /** List playlists the user can pick from (for Spotify/YT). Local backup lists nothing. */
  listPlaylists(): Promise<ImportedPlaylist[]>;
  /** Fetch a single playlist's full track list (with pagination handled internally). */
  fetchPlaylist(playlistId: string): Promise<ImportedPlaylist>;
}
