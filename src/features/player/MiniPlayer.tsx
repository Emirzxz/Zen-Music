import React from 'react';
import { Heart, ListMusic, Loader2, Pause, Play, SkipForward } from 'lucide-react';
import { libraryActions, useLibraryStore } from '../../store/libraryStore';
import { navigationActions, useNavigationStore } from '../../store/navigationStore';
import { playerActions, usePlayerStore } from '../../store/playerStore';
import { ArtworkImage } from '../../components/ArtworkImage';
import { EqualizerBars } from '../../components/EqualizerBars';

const MiniProgressLine: React.FC = () => {
  const positionSec = usePlayerStore((s) => s.positionSec);
  const durationSec = usePlayerStore((s) => s.durationSec);
  const pct =
    durationSec > 0 ? Math.min(100, Math.max(0, (positionSec / durationSec) * 100)) : 0;

  return (
    <div className="h-[2.5px] w-full bg-white/[0.08] overflow-hidden">
      <div
        className="h-full bg-gradient-to-r from-crimson-500 to-crimson-400 transition-[width] duration-200 ease-linear"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
};

export const MiniPlayer: React.FC = React.memo(() => {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const status = usePlayerStore((s) => s.status);
  const isFullOpen = useNavigationStore((s) => s.isFullPlayerOpen);
  const isLiked = useLibraryStore((s) =>
    currentTrack ? s.likedSongs.some((t) => t.id === currentTrack.id) : false
  );

  if (!currentTrack || isFullOpen) return null;

  const isPlaying = status === 'playing';
  const isLoading = status === 'loading' || status === 'buffering';

  return (
    <div
      role="region"
      aria-label="Pemutar Musik Mini"
      className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-40 px-2.5 sm:px-4 pb-2 pointer-events-none"
    >
      <div className="max-w-5xl mx-auto pointer-events-auto rounded-2xl bg-[#13131A]/94 backdrop-blur-2xl border border-white/[0.09] shadow-glass overflow-hidden">
        <MiniProgressLine />

        <div
          role="button"
          tabIndex={0}
          onClick={() => navigationActions.setFullPlayerOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') navigationActions.setFullPlayerOpen(true);
          }}
          className="flex items-center gap-3 px-3 py-2 cursor-pointer"
        >
          <div className="relative w-11 h-11 shrink-0">
            <ArtworkImage
              src={currentTrack.thumbnail}
              videoId={currentTrack.id}
              alt={currentTrack.title}
              quality="low"
              className="w-full h-full border border-white/10"
              roundedClassName="rounded-xl"
            />
            {isPlaying && (
              <div className="absolute -bottom-0.5 -right-0.5 px-1 py-0.5 rounded-md bg-obsidian-900/90 border border-white/10">
                <EqualizerBars playing={isPlaying} size="sm" />
              </div>
            )}
          </div>

          <div className="flex-1 min-w-0">
            <p className="text-sm font-bold text-white truncate">{currentTrack.title}</p>
            <p className="text-xs text-zinc-400 truncate">{currentTrack.artist}</p>
          </div>

          <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => {
                const liked = libraryActions.toggleLike(currentTrack);
                navigationActions.showToast(
                  liked ? 'Disimpan ke Lagu Disukai' : 'Dihapus dari Lagu Disukai'
                );
              }}
              aria-label={isLiked ? 'Hapus dari disukai' : 'Sukai lagu'}
              className={`p-2 rounded-full transition-colors ${
                isLiked ? 'text-crimson-500' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Heart className={`w-4 h-4 ${isLiked ? 'fill-crimson-500' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => void playerActions.togglePlayPause()}
              aria-label={isPlaying ? 'Jeda' : 'Putar'}
              className="w-9 h-9 rounded-full bg-crimson-600 hover:bg-crimson-500 active:scale-95 text-white flex items-center justify-center shadow-crimson transition-all"
            >
              {isLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-4 h-4 fill-white" />
              ) : (
                <Play className="w-4 h-4 fill-white ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void playerActions.playNext(false)}
              aria-label="Lagu berikutnya"
              className="p-2 rounded-full text-zinc-300 hover:text-white transition-colors"
            >
              <SkipForward className="w-4 h-4 fill-current" />
            </button>

            <button
              type="button"
              onClick={() => navigationActions.setQueueSheetOpen(true)}
              aria-label="Buka antrean"
              className="p-2 rounded-full text-zinc-400 hover:text-white transition-colors hidden sm:inline-flex"
            >
              <ListMusic className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});

MiniPlayer.displayName = 'MiniPlayer';
