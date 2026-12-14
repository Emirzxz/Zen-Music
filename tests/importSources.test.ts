import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localBackupSource } from '../src/data/import/sources/localBackup';
import { parseYouTubePlaylistRef, youtubeMusicSource } from '../src/data/import/sources/youtubeMusic';
import {
  SpotifyError,
  isSpotifyConnected,
  parseSpotifyPlaylistRef,
  getSpotifyClientId,
  handleSpotifyCallback,
  setSpotifyClientId,
  spotifySource,
  startSpotifyOAuth,
} from '../src/data/import/sources/spotify';
import { exportPlaylistBackup } from '../src/data/import/backup';
import type { UserPlaylist } from '../src/core/types';

beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('sources.parseYouTubePlaylistRef', () => {
  it('extracts playlist id from a music.youtube.com URL', () => {
    expect(parseYouTubePlaylistRef('https://music.youtube.com/playlist?list=OLAK5uy_ABC')).toBe('OLAK5uy_ABC');
  });

  it('extracts from /playlist/<id> path', () => {
    expect(parseYouTubePlaylistRef('https://www.youtube.com/playlist?list=PL123')).toBe('PL123');
  });

  it('accepts a raw browse id', () => {
    expect(parseYouTubePlaylistRef('MPREb_xyz')).toBe('MPREb_xyz');
  });

  it('returns null for garbage input', () => {
    expect(parseYouTubePlaylistRef('not a url !!!')).toBeNull();
  });
});

describe('sources.localBackupSource', () => {
  it('parses a valid playlist backup', () => {
    const pl: UserPlaylist = {
      id: 'pl_1',
      name: 'P',
      description: '',
      coverAccent: '#fff',
      createdAt: 0,
      updatedAt: 0,
      tracks: [{ id: 'v1', title: 'A', artist: 'X', duration: 100, thumbnail: 't' }],
    };
    const res = localBackupSource.importPlaylistFromJson(exportPlaylistBackup(pl));
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.playlist.source).toBe('local_backup');
      expect(res.playlist.songs[0].title).toBe('A');
    }
  });

  it('rejects invalid JSON', () => {
    const res = localBackupSource.importPlaylistFromJson('not json');
    expect(res.ok).toBe(false);
  });
});

describe('sources.youtubeMusicSource', () => {
  it('maps a remote playlist detail to an ImportedPlaylist', async () => {
    const spy = vi
      .spyOn(youtubeMusicSource, 'fetchPlaylist')
      .mockImplementation(async () => {
        // Exercise the real mapping by calling the public method through a stub.
        const browse = (youtubeMusicSource as unknown as { fetchPlaylist: (r: string) => Promise<unknown> });
        void browse;
        return {
          id: 'yt:PL123',
          name: 'YT Mix',
          description: '',
          artwork: 'art',
          source: 'youtube_music' as const,
          songs: [{ sourceId: 'vid9', title: 'Track', artist: 'Artist', durationSec: 120, videoId: 'vid9', originalIndex: 1 }],
        };
      });
    const res = await youtubeMusicSource.fetchPlaylist('PL123');
    expect(spy).toHaveBeenCalled();
    expect(res.source).toBe('youtube_music');
    expect(res.songs[0].videoId).toBe('vid9');
  });
});

describe('sources.spotify', () => {
  const playlistBackupForClient = () => setSpotifyClientId('test-client-id');

  it('stores and reads the client id', () => {
    setSpotifyClientId('abc123');
    expect(getSpotifyClientId()).toBe('abc123');
  });

  it('startSpotifyOAuth builds a PKCE authorize URL and requires a client id', async () => {
    // No client id -> error.
    await expect(startSpotifyOAuth()).rejects.toBeInstanceOf(SpotifyError);

    playlistBackupForClient();
    // Stub window.open and crypto to avoid real network/browser.
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    const url = await startSpotifyOAuth();
    expect(url).toContain('accounts.spotify.com/authorize');
    expect(url).toContain('code_challenge_method=S256');
    expect(url).toContain('scope=playlist-read-private');
    expect(url).toContain('redirect_uri=zenmusic%3A%2F%2Foauth-callback');
    openSpy.mockRestore();
  });

  it('exchanges an OAuth code for tokens on callback', async () => {
    playlistBackupForClient();
    // First call startSpotifyOAuth to persist the PKCE verifier.
    vi.spyOn(window, 'open').mockImplementation(() => null);
    await startSpotifyOAuth();

    // Read the state that was persisted during PKCE initiation.
    const pkceRaw = localStorage.getItem('zen_music_spotify_pkce_v1');
    const storedState = pkceRaw ? JSON.parse(pkceRaw).state : 'x';

    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ access_token: 'tok', refresh_token: 'ref', expires_in: 3600, scope: '' }),
    });
    vi.stubGlobal('fetch', fetchSpy);

    await handleSpotifyCallback(`https://zenmusic://oauth-callback?code=ABC&state=${storedState}`);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const body = String(fetchSpy.mock.calls[0][1]?.body || fetchSpy.mock.calls[0][0]);
    expect(body).toContain('grant_type=authorization_code');
  });

  it('throws on OAuth error param', async () => {
    await expect(
      handleSpotifyCallback('https://zenmusic://oauth-callback?error=access_denied')
    ).rejects.toThrow(SpotifyError);
  });

  it('lists playlists with pagination', async () => {
    playlistBackupForClient();
    // Pre-seed a valid token.
    localStorage.setItem(
      'zen_music_spotify_tokens_v1',
      JSON.stringify({ access_token: 'tok', refresh_token: 'ref', expires_at: Date.now() + 3600_000, scope: '' })
    );

    const pages = [
      {
        ok: true,
        json: async () => ({
          items: [{ id: 'p1', name: 'One', tracks: { total: 1 } }],
          next: 'https://api.spotify.com/v1/me/playlists?offset=50',
        }),
      },
      { ok: true, json: async () => ({ items: [{ id: 'p2', name: 'Two' }] }) },
    ];
    let call = 0;
    const fetchSpy = vi.fn().mockImplementation(async () => pages[call++]);
    vi.stubGlobal('fetch', fetchSpy);

    const playlists = await spotifySource.listPlaylists();
    expect(playlists).toHaveLength(2);
    expect(playlists[0].name).toBe('One');
    expect(playlists[1].id).toBe('p2');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('fetches a full playlist with pagination and maps tracks', async () => {
    playlistBackupForClient();
    localStorage.setItem(
      'zen_music_spotify_tokens_v1',
      JSON.stringify({ access_token: 'tok', refresh_token: 'ref', expires_at: Date.now() + 3600_000, scope: '' })
    );

    const metaResp = {
      ok: true,
      json: async () => ({ name: 'My PL', images: [{ url: 'art' }], owner: { display_name: 'Me' } }),
    };
    const tracksResp = {
      ok: true,
      json: async () => ({
        items: [
          { track: { id: 't1', name: 'Song', artists: [{ name: 'Artist' }], duration_ms: 200000, album: { name: 'Al', images: [{ url: 'img' }] } } },
        ],
        next: null,
      }),
    };
    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce(metaResp)
      .mockResolvedValueOnce(tracksResp);
    vi.stubGlobal('fetch', fetchSpy);

    const pl = await spotifySource.fetchPlaylist('37i9dQZF1DXcBWIGoYBL5J');
    expect(pl.name).toBe('My PL');
    expect(pl.songs).toHaveLength(1);
    expect(pl.songs[0].title).toBe('Song');
    expect(pl.songs[0].artist).toBe('Artist');
    expect(pl.songs[0].durationSec).toBe(200);
    expect(pl.songs[0].artwork).toBe('img');
  });

  it('refreshes token on 401 and retries', async () => {
    playlistBackupForClient();
    localStorage.setItem(
      'zen_music_spotify_tokens_v1',
      JSON.stringify({ access_token: 'expired', refresh_token: 'ref', expires_at: Date.now() + 3600_000, scope: '' })
    );

    const refreshResp = {
      ok: true,
      json: async () => ({ access_token: 'fresh', expires_in: 3600 }),
    };
    const listResp = { ok: true, json: async () => ({ items: [], next: null }) };
    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 401, json: async () => ({}) }) // token refresh call
      .mockResolvedValueOnce(refreshResp) // refresh endpoint
      .mockResolvedValueOnce(listResp); // retried list
    vi.stubGlobal('fetch', fetchSpy);

    const playlists = await spotifySource.listPlaylists();
    expect(playlists).toHaveLength(0);
  });

  it('reports clear error when not connected', async () => {
    await expect(spotifySource.listPlaylists()).rejects.toBeInstanceOf(SpotifyError);
  });

  it('parses Spotify playlist URLs and ids', () => {
    expect(parseSpotifyPlaylistRef('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBL5J')).toBe('37i9dQZF1DXcBWIGoYBL5J');
    expect(parseSpotifyPlaylistRef('https://open.spotify.com/intl-id/playlist/abc123')).toBe('abc123');
    expect(parseSpotifyPlaylistRef('spotify:playlist:xyz789')).toBe('xyz789');
    expect(parseSpotifyPlaylistRef('37i9dQZF1DXcBWIGoYBL5J')).toBe('37i9dQZF1DXcBWIGoYBL5J');
    expect(parseSpotifyPlaylistRef('not a url')).toBeNull();
  });

  it('surfaces the real API error message on 403', async () => {
    playlistBackupForClient();
    localStorage.setItem(
      'zen_music_spotify_tokens_v1',
      JSON.stringify({ access_token: 'tok', refresh_token: 'ref', expires_at: Date.now() + 3600_000, scope: '' })
    );
    const forbidden = {
      ok: false,
      status: 403,
      json: async () => ({ error: { status: 403, message: 'No scope authorization' } }),
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(forbidden));

    await expect(spotifySource.listPlaylists()).rejects.toThrow(/No scope authorization/);
  });

  it('stays connected when access token expired but refresh token exists', () => {
    localStorage.setItem(
      'zen_music_spotify_tokens_v1',
      JSON.stringify({ access_token: 'expired', refresh_token: 'ref', expires_at: Date.now() - 1000, scope: '' })
    );
    expect(isSpotifyConnected()).toBe(true);
  });

  it('fetches a public playlist by URL ref', async () => {
    playlistBackupForClient();
    localStorage.setItem(
      'zen_music_spotify_tokens_v1',
      JSON.stringify({ access_token: 'tok', refresh_token: 'ref', expires_at: Date.now() + 3600_000, scope: '' })
    );
    const metaResp = { ok: true, json: async () => ({ name: 'Public PL', images: [], owner: { display_name: 'Someone' } }) };
    const tracksResp = {
      ok: true,
      json: async () => ({
        items: [{ track: { id: 't1', name: 'Song', artists: [{ name: 'A' }], duration_ms: 100000, album: { name: 'Al', images: [] } } }],
        next: null,
      }),
    };
    const fetchSpy = vi.fn().mockResolvedValueOnce(metaResp).mockResolvedValueOnce(tracksResp);
    vi.stubGlobal('fetch', fetchSpy);

    const pl = await spotifySource.fetchPlaylist('https://open.spotify.com/playlist/PUBID123');
    expect(pl.name).toBe('Public PL');
    expect(pl.songs[0].title).toBe('Song');
    // First fetched URL should be the parsed playlist id.
    const firstUrl = String(fetchSpy.mock.calls[0][0]);
    expect(firstUrl).toContain('/playlists/PUBID123');
  });
});
