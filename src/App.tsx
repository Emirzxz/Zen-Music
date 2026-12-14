import React, { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { navigationActions, useNavigationStore } from './store/navigationStore';
import { playerActions, usePlayerStore } from './store/playerStore';
import { downloadActions, initDownloadEventListener } from './store/downloadStore';
import { HomePage } from './features/home/HomePage';
import { SearchPage } from './features/search/SearchPage';
import { LibraryPage } from './features/library/LibraryPage';
import {
  LikedSongsView,
  RecentlyPlayedView,
  UserPlaylistView,
} from './features/library/LibrarySubViews';
import {
  ArtistDetailView,
  RemotePlaylistView,
} from './features/catalog/CatalogDetailViews';
import { ProfileSettingsPage } from './features/profile/ProfileSettingsPage';
import { ImportPage } from './features/import/ImportPage';
import { MiniPlayer } from './features/player/MiniPlayer';
import { FullScreenPlayer } from './features/player/FullScreenPlayer';
import { QueueSheet } from './features/player/QueueSheet';
import { PlaylistPickerModal, TrackActionSheet } from './features/player/TrackModals';
import { BottomNavBar } from './components/BottomNavBar';

const ToastBanner: React.FC = () => {
  const toast = useNavigationStore((s) => s.toast);
  const hasTrack = usePlayerStore((s) => Boolean(s.currentTrack));
  if (!toast) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed inset-x-0 z-[80] flex justify-center px-4 pointer-events-none ${
        hasTrack
          ? 'bottom-[calc(8.5rem+env(safe-area-inset-bottom))]'
          : 'bottom-[calc(4.75rem+env(safe-area-inset-bottom))]'
      }`}
    >
      <div className="px-4 py-2.5 rounded-full bg-obsidian-700/95 backdrop-blur-xl border border-white/15 text-xs font-semibold text-white shadow-glass">
        {toast.text}
      </div>
    </div>
  );
};

export const App: React.FC = () => {
  const activeTab = useNavigationStore((s) => s.activeTab);
  const routeStack = useNavigationStore((s) => s.routeStack);
  const hasCurrentTrack = usePlayerStore((s) => Boolean(s.currentTrack));

  useEffect(() => {
    playerActions.initialize();
    initDownloadEventListener();
    void downloadActions.refreshDownloadedTracks();

    if (Capacitor.isNativePlatform()) {
      void StatusBar.setStyle({ style: Style.Dark }).catch(() => undefined);
      void StatusBar.setBackgroundColor({ color: '#070709' }).catch(() => undefined);

      const backSub = CapApp.addListener('backButton', () => {
        const handled = navigationActions.popSubView();
        if (!handled) {
          void CapApp.minimizeApp().catch(() => undefined);
        }
      });

      return () => {
        void backSub.then((h) => h.remove());
      };
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        if (e.key === 'Escape') {
          target.blur();
        }
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        void playerActions.togglePlayPause();
      } else if (e.key === 'Escape') {
        navigationActions.popSubView();
      } else if (e.shiftKey && e.key === 'ArrowRight') {
        e.preventDefault();
        void playerActions.playNext(false);
      } else if (e.shiftKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        void playerActions.playPrevious();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const topSubRoute = routeStack.length > 0 ? routeStack[routeStack.length - 1] : null;

  const renderContent = () => {
    if (topSubRoute) {
      switch (topSubRoute.type) {
        case 'artist':
          return (
            <ArtistDetailView
              browseId={topSubRoute.browseId}
              initialName={topSubRoute.initialName}
              initialThumb={topSubRoute.initialThumb}
            />
          );
        case 'remote_playlist':
          return (
            <RemotePlaylistView
              browseId={topSubRoute.browseId}
              initialTitle={topSubRoute.initialTitle}
              initialThumb={topSubRoute.initialThumb}
            />
          );
        case 'user_playlist':
          return <UserPlaylistView playlistId={topSubRoute.playlistId} />;
        case 'liked_songs':
          return <LikedSongsView />;
        case 'recently_played':
          return <RecentlyPlayedView />;
        case 'import':
          return <ImportPage />;
      }
    }

    switch (activeTab) {
      case 'home':
        return <HomePage />;
      case 'search':
        return <SearchPage />;
      case 'library':
        return <LibraryPage />;
      case 'profile':
        return <ProfileSettingsPage />;
    }
  };

  return (
    <div className="min-h-screen bg-[#070709] text-zinc-100">
      <main
        className={`max-w-5xl mx-auto px-4 pt-[env(safe-area-inset-top)] ${
          hasCurrentTrack ? 'pb-36' : 'pb-24'
        }`}
      >
        {renderContent()}
      </main>

      <ToastBanner />
      <MiniPlayer />
      <BottomNavBar />
      <FullScreenPlayer />
      <QueueSheet />
      <TrackActionSheet />
      <PlaylistPickerModal />
    </div>
  );
};

export default App;
