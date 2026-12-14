import type { Track, UserPlaylist } from '../../core/types';
import type {
  DuplicateReport,
  ImportedPlaylist,
  ImportedSong,
  SongDuplicateEntry,
} from './types';
import { matchSong } from './matching';

/**
 * Duplicate Detection
 *
 * Two levels:
 *  - Playlist level: an identical playlist (same name, same ordered track set)
 *    already exists in the library.
 *  - Song level: imported songs that resolve to a track already present in the
 *    target library (liked songs + user playlists).
 *
 * The original song order is always preserved; duplicates are reported, never
 * silently reordered or dropped.
 */

function trackSignature(t: { id: string; title: string; artist: string }): string {
  return `${t.id.toLowerCase()}|${t.title.toLowerCase()}|${t.artist.toLowerCase()}`;
}

function songSignature(s: ImportedSong): string {
  return `${(s.videoId || s.sourceId).toLowerCase()}|${s.title.toLowerCase()}|${s.artist.toLowerCase()}`;
}

function playlistSignature(songs: ImportedSong[]): string {
  return songs.map(songSignature).join(';;');
}

/** All track ids already present in the library (liked + user playlists). */
export function collectLibraryTrackIds(
  likedSongs: Track[],
  userPlaylists: UserPlaylist[]
): Set<string> {
  const ids = new Set<string>();
  for (const t of likedSongs) ids.add(t.id.toLowerCase());
  for (const pl of userPlaylists) for (const t of pl.tracks) ids.add(t.id.toLowerCase());
  return ids;
}

/**
 * Determine whether the imported playlist is a duplicate of an existing one.
 * Returns the matching playlist id/name when found.
 */
export function detectDuplicatePlaylist(
  playlist: ImportedPlaylist,
  userPlaylists: UserPlaylist[]
): { isDuplicate: boolean; playlistId?: string; playlistName?: string } {
  if (!playlist) return { isDuplicate: false };

  const nameMatches = userPlaylists.filter(
    (pl) => pl.name.trim().toLowerCase() === playlist.name.trim().toLowerCase()
  );

  // Exact ordered-track-set match is the strongest duplicate signal.
  const incomingSig = playlistSignature(playlist.songs);
  for (const pl of userPlaylists) {
    const localSig = pl.tracks.map(trackSignature).join(';;');
    if (localSig.length > 0 && localSig === incomingSig) {
      return { isDuplicate: true, playlistId: pl.id, playlistName: pl.name };
    }
  }

  // Fall back to a name-only match so the user is warned (and offered
  // skip / replace / merge) rather than silently creating a duplicate.
  if (nameMatches.length > 0) {
    return {
      isDuplicate: true,
      playlistId: nameMatches[0].id,
      playlistName: nameMatches[0].name,
    };
  }

  return { isDuplicate: false };
}

/**
 * Report song-level duplicates: imported songs whose best catalog match is a
 * track already present in the library.
 */
export function detectSongDuplicates(
  songs: ImportedSong[],
  catalog: Track[],
  libraryTrackIds: Set<string>
): SongDuplicateEntry[] {
  const entries = new Map<string, SongDuplicateEntry>();

  for (const song of songs) {
    const result = matchSong(song, catalog);
    if (!result.track) continue;
    const matchedId = result.track.id.toLowerCase();
    if (!libraryTrackIds.has(matchedId)) continue;

    const existing = entries.get(song.sourceId);
    if (existing) {
      existing.count += 1;
    } else {
      entries.set(song.sourceId, {
        sourceId: song.sourceId,
        title: song.title,
        artist: song.artist,
        matchedTrackId: result.track.id,
        count: 1,
      });
    }
  }

  return [...entries.values()];
}

export function buildDuplicateReport(
  playlist: ImportedPlaylist,
  userPlaylists: UserPlaylist[],
  catalog: Track[],
  likedSongs: Track[]
): DuplicateReport {
  const plMatch = detectDuplicatePlaylist(playlist, userPlaylists);
  const libraryIds = collectLibraryTrackIds(likedSongs, userPlaylists);
  const songDuplicates = detectSongDuplicates(playlist.songs, catalog, libraryIds);

  return {
    isDuplicatePlaylist: plMatch.isDuplicate,
    existingPlaylistId: plMatch.playlistId,
    existingPlaylistName: plMatch.playlistName,
    songDuplicates,
  };
}
