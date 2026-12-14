import { createStore, useStoreSelector } from './createStore';
import type {
  ImportPreview,
  ImportProgress,
  ImportedPlaylist,
  ImportSourceKind,
} from '../data/import/types';

export interface ImportState {
  activeSource: ImportSourceKind | null;
  /** Playlists listed by a source (Spotify/YT). */
  availablePlaylists: ImportedPlaylist[];
  /** The playlist currently being processed. */
  currentPlaylist: ImportedPlaylist | null;
  preview: ImportPreview | null;
  progress: ImportProgress;
  error: string | null;
  isBusy: boolean;
}

const initialImportState: ImportState = {
  activeSource: null,
  availablePlaylists: [],
  currentPlaylist: null,
  preview: null,
  progress: { phase: 'idle', message: '', percent: 0 },
  error: null,
  isBusy: false,
};

export const importStore = createStore<ImportState>(initialImportState);

export function useImportStore<U>(selector: (state: ImportState) => U): U {
  return useStoreSelector(importStore, selector);
}

export const importActions = {
  setActiveSource(source: ImportSourceKind | null): void {
    importStore.setState({ activeSource: source, error: null });
  },
  setAvailablePlaylists(playlists: ImportedPlaylist[]): void {
    importStore.setState({ availablePlaylists: playlists });
  },
  setCurrentPlaylist(playlist: ImportedPlaylist | null): void {
    importStore.setState({ currentPlaylist: playlist, preview: null, error: null });
  },
  setPreview(preview: ImportPreview | null): void {
    importStore.setState({ preview });
  },
  setProgress(progress: ImportProgress): void {
    importStore.setState({ progress });
  },
  setError(error: string | null): void {
    importStore.setState({ error });
  },
  setBusy(busy: boolean): void {
    importStore.setState({ isBusy: busy });
  },
  reset(): void {
    importStore.setState(initialImportState);
  },
};
