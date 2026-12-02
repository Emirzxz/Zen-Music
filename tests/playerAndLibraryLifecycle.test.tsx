import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { App } from '../src/App';
import { VERIFIED_TRACKS } from '../src/data/api/resilientCatalog';
import { catalogRepository } from '../src/data/repositories/catalogRepository';
import { localPersistence } from '../src/data/storage/localPersistence';
import { libraryActions, libraryStore } from '../src/store/libraryStore';
import { navigationActions, navigationStore } from '../src/store/navigationStore';
import { playerActions, playerStore } from '../src/store/playerStore';
import { hybridPlayerEngine } from '../src/services/player/hybridPlayerEngine';

describe('Zen-Music Navigation, Library, Queue & Player Lifecycle', () => {
  beforeEach(() => {
    // Hermetic offline network stub so tests never block on external network latency in CI
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('HERMETIC_CI_TEST'));
    catalogRepository.clearAllCaches();
    localStorage.clear();
    libraryActions.reloadFromStorage();
    navigationActions.setTab('home');
    navigationActions.setFullPlayerOpen(false);
    navigationActions.setQueueSheetOpen(false);

    vi.spyOn(hybridPlayerEngine, 'loadTrack').mockImplementation(async () => {
      playerStore.setState({ status: 'playing' });
    });
    vi.spyOn(hybridPlayerEngine, 'play').mockImplementation(async () => {
      playerStore.setState({ status: 'playing' });
    });
    vi.spyOn(hybridPlayerEngine, 'pause').mockImplementation(() => {
      playerStore.setState({ status: 'paused' });
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('manages Favorites, Recently Played, Playlists, Search History, and Backup Export/Import', () => {
    const sample = VERIFIED_TRACKS[0];
    const second = VERIFIED_TRACKS[1];

    expect(libraryActions.toggleLike(sample)).toBe(true);
    expect(libraryActions.isLiked(sample.id)).toBe(true);

    const pl = libraryActions.createPlaylist('Malam Tenang', 'Akustik pilihan');
    expect(libraryActions.addTrackToPlaylist(pl.id, sample)).toBe(true);
    expect(libraryActions.addTrackToPlaylist(pl.id, second)).toBe(true);
    libraryActions.moveTrackInPlaylist(pl.id, 1, 0);
    expect(libraryStore.getState().userPlaylists[0].tracks[0].id).toBe(second.id);

    libraryActions.recordRecentlyPlayed(sample);
    libraryActions.recordRecentlyPlayed(sample);
    expect(libraryStore.getState().recentTracks[0].playCount).toBe(2);

    libraryActions.addSearchHistory('Tulus');
    libraryActions.addSearchHistory('Monokrom');
    libraryActions.addSearchHistory('tulus');
    expect(libraryStore.getState().searchHistory).toEqual(['tulus', 'Monokrom']);

    const exported = localPersistence.exportLibraryBackup();
    localPersistence.clearAllUserData();
    libraryActions.reloadFromStorage();
    expect(libraryStore.getState().likedSongs).toHaveLength(0);

    expect(localPersistence.importLibraryBackup(exported)).toBe(true);
    libraryActions.reloadFromStorage();
    expect(libraryStore.getState().likedSongs).toHaveLength(1);
    expect(libraryStore.getState().userPlaylists).toHaveLength(1);
  });

  it('manages Queue operations and persists playback snapshot for state restoration', async () => {
    const [t1, t2, t3] = VERIFIED_TRACKS;
    await playerActions.playTrack(t1, [t1, t2], 0);
    expect(playerStore.getState().currentTrack?.id).toBe(t1.id);
    expect(playerStore.getState().queue).toHaveLength(2);

    playerActions.playNextInQueue(t3);
    expect(playerStore.getState().queue.map((t) => t.id)).toEqual([t1.id, t3.id, t2.id]);

    playerActions.moveQueueItem(2, 1);
    expect(playerStore.getState().queue.map((t) => t.id)).toEqual([t1.id, t2.id, t3.id]);

    playerActions.cycleRepeatMode();
    expect(playerStore.getState().repeatMode).toBe('all');
    playerActions.cycleRepeatMode();
    expect(playerStore.getState().repeatMode).toBe('one');

    playerActions.removeFromQueue(2);
    expect(playerStore.getState().queue.map((t) => t.id)).toEqual([t1.id, t2.id]);

    const snapshot = localPersistence.getPlaybackSnapshot();
    expect(snapshot).not.toBeNull();
    expect(snapshot?.currentTrack?.id).toBe(t1.id);
    expect(snapshot?.repeatMode).toBe('one');
  });

  it('preserves active playback lifecycle across Home -> Search -> Library -> Profile & FullScreen Player', async () => {
    render(<App />);

    await waitFor(
      () => {
        expect(screen.getByText(/Sorotan Utama Hari Ini/i)).toBeInTheDocument();
      },
      { timeout: 8000 }
    );

    const sampleTrack = VERIFIED_TRACKS[0];
    await act(async () => {
      await playerActions.playTrack(sampleTrack, VERIFIED_TRACKS.slice(0, 4), 0);
    });

    const miniPlayer = await screen.findByRole(
      'region',
      { name: /Pemutar Musik Mini/i },
      { timeout: 8000 }
    );
    expect(miniPlayer).toBeInTheDocument();

    // Navigate to Search and run a search query
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(navigationStore.getState().activeTab).toBe('search');

    const searchInput = screen.getByRole('searchbox', { name: /Kolom pencarian musik/i });
    fireEvent.change(searchInput, { target: { value: 'Tulus' } });
    fireEvent.submit(searchInput.closest('form')!);

    await waitFor(
      () => {
        expect(screen.getByText(/Hasil Teratas/i)).toBeInTheDocument();
      },
      { timeout: 8000 }
    );
    expect(playerStore.getState().currentTrack?.id).toBe(sampleTrack.id);
    expect(playerStore.getState().status).toBe('playing');

    // Navigate to Library
    fireEvent.click(screen.getByRole('button', { name: 'Library' }));
    expect(navigationStore.getState().activeTab).toBe('library');
    expect(screen.getByText('Pustaka Musik')).toBeInTheDocument();

    // Navigate to Profile
    fireEvent.click(screen.getByRole('button', { name: 'Profile' }));
    expect(navigationStore.getState().activeTab).toBe('profile');
    expect(screen.getByText('Profil & Pengaturan')).toBeInTheDocument();
    expect(playerStore.getState().status).toBe('playing');

    // Expand FullScreen Player and collapse back
    act(() => {
      navigationActions.setFullPlayerOpen(true);
    });
    expect(
      screen.getByRole('dialog', { name: /Pemutar Musik Layar Penuh/i })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Tutup pemutar layar penuh/i }));
    expect(navigationStore.getState().isFullPlayerOpen).toBe(false);
    expect(playerStore.getState().status).toBe('playing');
  });
});
