import type {
  AppSettings,
  RecentTrackEntry,
  SavedCollection,
  Track,
  UserPlaylist,
} from '../core/types';
import { localPersistence } from '../data/storage/localPersistence';
import { createStore, useStoreSelector } from './createStore';

const PLAYLIST_ACCENTS = [
  '#E11D48',
  '#BE123C',
  '#9F1239',
  '#EA580C',
  '#DC2626',
  '#4F46E5',
  '#0D9488',
];

export interface LibraryState {
  likedSongs: Track[];
  recentTracks: RecentTrackEntry[];
  userPlaylists: UserPlaylist[];
  savedCollections: SavedCollection[];
  searchHistory: string[];
  settings: AppSettings;
}

const initialLibraryState: LibraryState = {
  likedSongs: localPersistence.getLikedSongs(),
  recentTracks: localPersistence.getRecentTracks(),
  userPlaylists: localPersistence.getUserPlaylists(),
  savedCollections: localPersistence.getSavedCollections(),
  searchHistory: localPersistence.getSearchHistory(),
  settings: localPersistence.getSettings(),
};

export const libraryStore = createStore<LibraryState>(initialLibraryState);

export function useLibraryStore<U>(selector: (state: LibraryState) => U): U {
  return useStoreSelector(libraryStore, selector);
}

export const libraryActions = {
  isLiked(trackId: string): boolean {
    return libraryStore.getState().likedSongs.some((t) => t.id === trackId);
  },

  toggleLike(track: Track): boolean {
    const current = libraryStore.getState().likedSongs;
    const exists = current.some((t) => t.id === track.id);
    const next = exists
      ? current.filter((t) => t.id !== track.id)
      : [track, ...current];
    libraryStore.setState({ likedSongs: next });
    localPersistence.saveLikedSongs(next);
    return !exists;
  },

  recordRecentlyPlayed(track: Track): void {
    const current = libraryStore.getState().recentTracks;
    const existing = current.find((e) => e.track.id === track.id);
    const entry: RecentTrackEntry = {
      track,
      playedAt: Date.now(),
      playCount: existing ? existing.playCount + 1 : 1,
    };
    const next = [entry, ...current.filter((e) => e.track.id !== track.id)].slice(0, 60);
    libraryStore.setState({ recentTracks: next });
    localPersistence.saveRecentTracks(next);
  },

  clearRecentlyPlayed(): void {
    libraryStore.setState({ recentTracks: [] });
    localPersistence.saveRecentTracks([]);
  },

  createPlaylist(name: string, description = '', initialTracks: Track[] = []): UserPlaylist {
    const cleanName = name.trim() || 'Playlist Baru';
    const playlists = libraryStore.getState().userPlaylists;
    const accent = PLAYLIST_ACCENTS[playlists.length % PLAYLIST_ACCENTS.length];
    const now = Date.now();
    const created: UserPlaylist = {
      id: `pl_${now}_${Math.random().toString(36).slice(2, 7)}`,
      name: cleanName,
      description: description.trim(),
      coverAccent: accent,
      createdAt: now,
      updatedAt: now,
      tracks: initialTracks,
    };
    const next = [created, ...playlists];
    libraryStore.setState({ userPlaylists: next });
    localPersistence.saveUserPlaylists(next);
    return created;
  },

  updatePlaylistMeta(playlistId: string, name: string, description: string): void {
    const next = libraryStore.getState().userPlaylists.map((pl) =>
      pl.id === playlistId
        ? {
            ...pl,
            name: name.trim() || pl.name,
            description: description.trim(),
            updatedAt: Date.now(),
          }
        : pl
    );
    libraryStore.setState({ userPlaylists: next });
    localPersistence.saveUserPlaylists(next);
  },

  deletePlaylist(playlistId: string): void {
    const next = libraryStore.getState().userPlaylists.filter((pl) => pl.id !== playlistId);
    libraryStore.setState({ userPlaylists: next });
    localPersistence.saveUserPlaylists(next);
  },

  addTrackToPlaylist(playlistId: string, track: Track): boolean {
    let added = false;
    const next = libraryStore.getState().userPlaylists.map((pl) => {
      if (pl.id !== playlistId) return pl;
      if (pl.tracks.some((t) => t.id === track.id)) return pl;
      added = true;
      return {
        ...pl,
        updatedAt: Date.now(),
        tracks: [...pl.tracks, track],
      };
    });
    if (added) {
      libraryStore.setState({ userPlaylists: next });
      localPersistence.saveUserPlaylists(next);
    }
    return added;
  },

  removeTrackFromPlaylist(playlistId: string, trackId: string): void {
    const next = libraryStore.getState().userPlaylists.map((pl) =>
      pl.id === playlistId
        ? {
            ...pl,
            updatedAt: Date.now(),
            tracks: pl.tracks.filter((t) => t.id !== trackId),
          }
        : pl
    );
    libraryStore.setState({ userPlaylists: next });
    localPersistence.saveUserPlaylists(next);
  },

  moveTrackInPlaylist(playlistId: string, fromIdx: number, toIdx: number): void {
    const next = libraryStore.getState().userPlaylists.map((pl) => {
      if (pl.id !== playlistId) return pl;
      if (fromIdx < 0 || toIdx < 0 || fromIdx >= pl.tracks.length || toIdx >= pl.tracks.length) {
        return pl;
      }
      const copy = [...pl.tracks];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      return { ...pl, updatedAt: Date.now(), tracks: copy };
    });
    libraryStore.setState({ userPlaylists: next });
    localPersistence.saveUserPlaylists(next);
  },

  isCollectionSaved(browseId: string): boolean {
    return libraryStore.getState().savedCollections.some((c) => c.browseId === browseId);
  },

  toggleSaveCollection(item: Omit<SavedCollection, 'savedAt'>): boolean {
    const current = libraryStore.getState().savedCollections;
    const exists = current.some((c) => c.browseId === item.browseId);
    const next = exists
      ? current.filter((c) => c.browseId !== item.browseId)
      : [{ ...item, savedAt: Date.now() }, ...current];
    libraryStore.setState({ savedCollections: next });
    localPersistence.saveSavedCollections(next);
    return !exists;
  },

  addSearchHistory(query: string): void {
    const clean = query.trim();
    if (!clean) return;
    const current = libraryStore.getState().searchHistory;
    const next = [
      clean,
      ...current.filter((q) => q.toLowerCase() !== clean.toLowerCase()),
    ].slice(0, 20);
    libraryStore.setState({ searchHistory: next });
    localPersistence.saveSearchHistory(next);
  },

  removeSearchHistoryItem(query: string): void {
    const next = libraryStore
      .getState()
      .searchHistory.filter((q) => q.toLowerCase() !== query.toLowerCase());
    libraryStore.setState({ searchHistory: next });
    localPersistence.saveSearchHistory(next);
  },

  clearSearchHistory(): void {
    libraryStore.setState({ searchHistory: [] });
    localPersistence.saveSearchHistory([]);
  },

  updateSettings(partial: Partial<AppSettings>): void {
    const merged = {
      ...libraryStore.getState().settings,
      ...partial,
    };
    libraryStore.setState({ settings: merged });
    localPersistence.saveSettings(merged);
  },

  reloadFromStorage(): void {
    libraryStore.setState({
      likedSongs: localPersistence.getLikedSongs(),
      recentTracks: localPersistence.getRecentTracks(),
      userPlaylists: localPersistence.getUserPlaylists(),
      savedCollections: localPersistence.getSavedCollections(),
      searchHistory: localPersistence.getSearchHistory(),
      settings: localPersistence.getSettings(),
    });
  },
};
