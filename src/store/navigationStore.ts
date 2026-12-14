import type { NavigationTab, SubViewRoute, Track } from '../core/types';
import { createStore, useStoreSelector } from './createStore';

export interface ToastMessage {
  id: number;
  text: string;
}

export interface NavigationState {
  activeTab: NavigationTab;
  routeStack: SubViewRoute[];
  isFullPlayerOpen: boolean;
  isQueueSheetOpen: boolean;
  actionSheetTrack: Track | null;
  playlistPickerTrack: Track | null;
  pendingSearchQuery: string | null;
  toast: ToastMessage | null;
}

const initialNavState: NavigationState = {
  activeTab: 'home',
  routeStack: [],
  isFullPlayerOpen: false,
  isQueueSheetOpen: false,
  actionSheetTrack: null,
  playlistPickerTrack: null,
  pendingSearchQuery: null,
  toast: null,
};

export const navigationStore = createStore<NavigationState>(initialNavState);

export function useNavigationStore<U>(selector: (state: NavigationState) => U): U {
  return useStoreSelector(navigationStore, selector);
}

let toastTimer: number | null = null;

export const navigationActions = {
  setTab(tab: NavigationTab): void {
    navigationStore.setState({
      activeTab: tab,
      routeStack: [],
    });
  },

  pushSubView(route: SubViewRoute): void {
    if (route.type === 'none') return;
    navigationStore.setState((prev) => ({
      routeStack: [...prev.routeStack, route],
      isFullPlayerOpen: false,
    }));
  },

  popSubView(): boolean {
    const state = navigationStore.getState();
    if (state.playlistPickerTrack) {
      navigationStore.setState({ playlistPickerTrack: null });
      return true;
    }
    if (state.actionSheetTrack) {
      navigationStore.setState({ actionSheetTrack: null });
      return true;
    }
    if (state.isQueueSheetOpen) {
      navigationStore.setState({ isQueueSheetOpen: false });
      return true;
    }
    if (state.isFullPlayerOpen) {
      navigationStore.setState({ isFullPlayerOpen: false });
      return true;
    }
    if (state.routeStack.length > 0) {
      navigationStore.setState({
        routeStack: state.routeStack.slice(0, -1),
      });
      return true;
    }
    if (state.activeTab !== 'home') {
      navigationStore.setState({ activeTab: 'home' });
      return true;
    }
    return false;
  },

  openArtist(browseId: string, initialName?: string, initialThumb?: string): void {
    this.pushSubView({ type: 'artist', browseId, initialName, initialThumb });
  },

  openRemotePlaylist(browseId: string, initialTitle?: string, initialThumb?: string): void {
    this.pushSubView({ type: 'remote_playlist', browseId, initialTitle, initialThumb });
  },

  openUserPlaylist(playlistId: string): void {
    this.pushSubView({ type: 'user_playlist', playlistId });
  },

  openImport(): void {
    this.pushSubView({ type: 'import' });
  },

  openSearchWithQuery(query: string): void {
    navigationStore.setState({
      activeTab: 'search',
      routeStack: [],
      isFullPlayerOpen: false,
      pendingSearchQuery: query,
    });
  },

  consumePendingSearchQuery(): void {
    navigationStore.setState({ pendingSearchQuery: null });
  },

  setFullPlayerOpen(open: boolean): void {
    navigationStore.setState({ isFullPlayerOpen: open });
  },

  setQueueSheetOpen(open: boolean): void {
    navigationStore.setState({ isQueueSheetOpen: open });
  },

  openTrackActionSheet(track: Track | null): void {
    navigationStore.setState({ actionSheetTrack: track });
  },

  openPlaylistPicker(track: Track | null): void {
    navigationStore.setState({
      actionSheetTrack: null,
      playlistPickerTrack: track,
    });
  },

  showToast(text: string): void {
    if (toastTimer !== null) {
      window.clearTimeout(toastTimer);
    }
    const id = Date.now();
    navigationStore.setState({ toast: { id, text } });
    toastTimer = window.setTimeout(() => {
      navigationStore.setState((prev) => (prev.toast?.id === id ? { toast: null } : {}));
    }, 2600);
  },
};
