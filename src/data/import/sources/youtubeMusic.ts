import type { PlaylistImportSource, ImportedPlaylist } from '../types';
import { catalogRepository } from '../../repositories/catalogRepository';

/**
 * YouTube Music source
 *
 * Imports a playlist via its playlist URL or browse id using the existing,
 * already-working Zen-Music → YouTube Music catalog integration
 * (`catalogRepository.getRemotePlaylistDetail`). No authentication bypass is
 * performed — public playlists and any playlist the user has a URL/access to
 * are resolved through the standard catalog pipeline.
 */

/** Extract a YouTube Music playlist browse id from a URL or raw id. */
export function parseYouTubePlaylistRef(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;

  // Direct browse ids already usable (e.g. "MPREb_...").
  if (/^[A-Za-z0-9_-]+$/.test(raw) && !raw.includes('/') && !raw.includes(':')) {
    return raw;
  }

  try {
    const url = new URL(raw.startsWith('http') ? raw : `https://${raw}`);
    const parts = url.pathname.split('/').filter(Boolean);
    // /playlist/<id>  or  /playlist?list=<id>
    const idx = parts.findIndex((p) => p === 'playlist');
    if (idx >= 0 && parts[idx + 1]) return parts[idx + 1];
    const list = url.searchParams.get('list');
    if (list) return list;
  } catch {
    return null;
  }
  return null;
}

export class YouTubeMusicSource implements PlaylistImportSource {
  readonly kind = 'youtube_music' as const;
  readonly label = 'YouTube Music';

  async isAvailable(): Promise<boolean> {
    // Depends on the catalog upstream being reachable; attempt a cheap resolve.
    try {
      await catalogRepository.getRemotePlaylistDetail('zen-probe', undefined);
      return true;
    } catch {
      return false;
    }
  }

  async listPlaylists(): Promise<ImportedPlaylist[]> {
    // Playlist selection is URL-driven for public/accessible playlists.
    return [];
  }

  async fetchPlaylist(playlistRef: string): Promise<ImportedPlaylist> {
    const browseId = parseYouTubePlaylistRef(playlistRef);
    if (!browseId) {
      throw new Error('URL playlist YouTube tidak valid');
    }

    const detail = await catalogRepository.getRemotePlaylistDetail(browseId);
    const songs = detail.tracks.map((t, i) => ({
      sourceId: t.id || `yt:${i}`,
      title: t.title,
      artist: t.artist,
      album: t.albumTitle,
      durationSec: t.duration,
      videoId: t.id,
      originalIndex: i + 1,
      artwork: t.thumbnail,
    }));

    return {
      id: `yt:${browseId}`,
      name: detail.title || 'Playlist YouTube Music',
      description: detail.description || '',
      artwork: detail.thumbnail,
      source: 'youtube_music',
      songs,
      meta: { browseId, author: detail.author },
    };
  }
}

export const youtubeMusicSource = new YouTubeMusicSource();
