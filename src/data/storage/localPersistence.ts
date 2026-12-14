import type {
  AppSettings,
  PersistedPlaybackSnapshot,
  RecentTrackEntry,
  SavedCollection,
  Track,
  UserPlaylist,
} from '../../core/types';

const KEYS = {
  LIKED_SONGS: 'zen_music_liked_v1',
  RECENT_TRACKS: 'zen_music_recent_v1',
  USER_PLAYLISTS: 'zen_music_playlists_v1',
  SAVED_COLLECTIONS: 'zen_music_saved_collections_v1',
  SEARCH_HISTORY: 'zen_music_search_history_v1',
  PLAYBACK_STATE: 'zen_music_playback_snapshot_v1',
  SETTINGS: 'zen_music_settings_v1',
} as const;

export const DEFAULT_APP_SETTINGS: AppSettings = {
  playbackEngine: 'hybrid',
  backgroundPlayback: true,
  autoplayRadio: true,
  highQualityArtwork: true,
  preferVideoInFullscreen: false,
  audioFocusDucking: true,
  pauseOnHeadsetDisconnect: true,
  spotifyClientId: '',
};

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as T;
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors safely
  }
}

export const localPersistence = {
  getLikedSongs(): Track[] {
    const data = readJson<Track[]>(KEYS.LIKED_SONGS, []);
    return Array.isArray(data) ? data : [];
  },

  saveLikedSongs(tracks: Track[]): void {
    writeJson(KEYS.LIKED_SONGS, tracks);
  },

  getRecentTracks(): RecentTrackEntry[] {
    const data = readJson<RecentTrackEntry[]>(KEYS.RECENT_TRACKS, []);
    return Array.isArray(data) ? data : [];
  },

  saveRecentTracks(entries: RecentTrackEntry[]): void {
    writeJson(KEYS.RECENT_TRACKS, entries.slice(0, 60));
  },

  getUserPlaylists(): UserPlaylist[] {
    const data = readJson<UserPlaylist[]>(KEYS.USER_PLAYLISTS, []);
    return Array.isArray(data) ? data : [];
  },

  saveUserPlaylists(playlists: UserPlaylist[]): void {
    writeJson(KEYS.USER_PLAYLISTS, playlists);
  },

  getSavedCollections(): SavedCollection[] {
    const data = readJson<SavedCollection[]>(KEYS.SAVED_COLLECTIONS, []);
    return Array.isArray(data) ? data : [];
  },

  saveSavedCollections(collections: SavedCollection[]): void {
    writeJson(KEYS.SAVED_COLLECTIONS, collections);
  },

  getSearchHistory(): string[] {
    const data = readJson<string[]>(KEYS.SEARCH_HISTORY, []);
    return Array.isArray(data) ? data : [];
  },

  saveSearchHistory(queries: string[]): void {
    writeJson(KEYS.SEARCH_HISTORY, queries.slice(0, 20));
  },

  getPlaybackSnapshot(): PersistedPlaybackSnapshot | null {
    const snap = readJson<PersistedPlaybackSnapshot | null>(KEYS.PLAYBACK_STATE, null);
    if (!snap || typeof snap !== 'object' || snap.version !== 1) return null;
    return snap;
  },

  savePlaybackSnapshot(snapshot: PersistedPlaybackSnapshot): void {
    writeJson(KEYS.PLAYBACK_STATE, snapshot);
  },

  getSettings(): AppSettings {
    const stored = readJson<Partial<AppSettings>>(KEYS.SETTINGS, {});
    return {
      ...DEFAULT_APP_SETTINGS,
      ...stored,
    };
  },

  saveSettings(settings: AppSettings): void {
    writeJson(KEYS.SETTINGS, settings);
  },

  exportLibraryBackup(): string {
    return JSON.stringify(
      {
        app: 'Zen-Music',
        exportedAt: new Date().toISOString(),
        likedSongs: this.getLikedSongs(),
        userPlaylists: this.getUserPlaylists(),
        savedCollections: this.getSavedCollections(),
        recentTracks: this.getRecentTracks(),
        searchHistory: this.getSearchHistory(),
        settings: this.getSettings(),
      },
      null,
      2
    );
  },

  importLibraryBackup(jsonString: string): boolean {
    try {
      const parsed = JSON.parse(jsonString) as Record<string, unknown>;
      if (!parsed || parsed.app !== 'Zen-Music') return false;
      if (Array.isArray(parsed.likedSongs)) this.saveLikedSongs(parsed.likedSongs as Track[]);
      if (Array.isArray(parsed.userPlaylists))
        this.saveUserPlaylists(parsed.userPlaylists as UserPlaylist[]);
      if (Array.isArray(parsed.savedCollections))
        this.saveSavedCollections(parsed.savedCollections as SavedCollection[]);
      if (Array.isArray(parsed.recentTracks))
        this.saveRecentTracks(parsed.recentTracks as RecentTrackEntry[]);
      if (Array.isArray(parsed.searchHistory))
        this.saveSearchHistory(parsed.searchHistory as string[]);
      if (parsed.settings && typeof parsed.settings === 'object') {
        this.saveSettings({ ...DEFAULT_APP_SETTINGS, ...(parsed.settings as Partial<AppSettings>) });
      }
      return true;
    } catch {
      return false;
    }
  },

  clearAllUserData(): void {
    Object.values(KEYS).forEach((k) => {
      try {
        localStorage.removeItem(k);
      } catch {
        // ignore
      }
    });
  },
};
