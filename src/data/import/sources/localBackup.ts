import type { PlaylistImportSource, ImportedPlaylist } from '../types';
import { playlistBackupToImportedPlaylist } from '../backup';

/**
 * Local Backup source
 *
 * Reads a Zen-Music playlist backup (or single-playlist JSON export) from a
 * file the user picks / drops. No network involved. The actual file reading is
 * done by the UI layer (FileReader); this source accepts an already-read JSON
 * string so it stays trivially testable.
 */
export class LocalBackupSource implements PlaylistImportSource {
  readonly kind = 'local_backup' as const;
  readonly label = 'Backup Lokal';

  async isAvailable(): Promise<boolean> {
    return true;
  }

  async listPlaylists(): Promise<ImportedPlaylist[]> {
    // Local backup requires the user to supply a file; nothing to list.
    return [];
  }

  async fetchPlaylist(_playlistId: string): Promise<ImportedPlaylist> {
    throw new Error('LocalBackupSource menggunakan importPlaylistFromJson');
  }

  /**
   * Parse a raw JSON string (from a file picker / drag & drop) into an
   * ImportedPlaylist, validating the backup format.
   */
  importPlaylistFromJson(jsonString: string): { ok: true; playlist: ImportedPlaylist } | { ok: false; error: string } {
    return playlistBackupToImportedPlaylist(jsonString);
  }
}

export const localBackupSource = new LocalBackupSource();
