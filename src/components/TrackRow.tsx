import React from 'react';
import { Download, DownloadCloud, Heart, Loader2, MoreVertical, Play } from 'lucide-react';
import type { Track } from '../core/types';
import { formatDuration } from '../core/formatters';
import { usePlayerStore, playerActions } from '../store/playerStore';
import { useLibraryStore, libraryActions } from '../store/libraryStore';
import { useDownloadStore, downloadActions } from '../store/downloadStore';
import { navigationActions } from '../store/navigationStore';
import { ArtworkImage } from './ArtworkImage';
import { EqualizerBars } from './EqualizerBars';

interface TrackRowProps {
  track: Track;
  index?: number;
  contextQueue?: Track[];
  subtitleExtra?: string;
  rightSlot?: React.ReactNode;
  compact?: boolean;
}

export const TrackRow: React.FC<TrackRowProps> = React.memo(
  ({ track, index, contextQueue, subtitleExtra, rightSlot, compact = false }) => {
    const isCurrent = usePlayerStore((s) => s.currentTrack?.id === track.id);
    const isPlaying = usePlayerStore(
      (s) => s.currentTrack?.id === track.id && (s.status === 'playing' || s.status === 'loading')
    );
    const isLiked = useLibraryStore((s) => s.likedSongs.some((item) => item.id === track.id));

    const handleRowClick = () => {
      if (isCurrent) {
        void playerActions.togglePlayPause();
      } else {
        void playerActions.playTrack(track, contextQueue, index);
      }
    };

    const handleLike = (e: React.MouseEvent) => {
      e.stopPropagation();
      const liked = libraryActions.toggleLike(track);
      navigationActions.showToast(liked ? 'Disimpan ke Lagu Disukai' : 'Dihapus dari Lagu Disukai');
    };

    const handleMore = (e: React.MouseEvent) => {
      e.stopPropagation();
      navigationActions.openTrackActionSheet(track);
    };

    const downloadStatus = useDownloadStore((s) => s.statuses[track.id]);

    const handleDownload = (e: React.MouseEvent) => {
      e.stopPropagation();
      if (downloadStatus === 'completed') {
        void downloadActions.deleteDownload(track.id);
        navigationActions.showToast('Lagu dihapus dari unduhan');
        return;
      }
      if (downloadStatus === 'downloading') {
        void downloadActions.cancelDownload(track.id);
        navigationActions.showToast('Download dibatalkan');
        return;
      }
      void downloadActions.downloadTrack(track).then((status) => {
        if (status === 'completed') {
          navigationActions.showToast('Lagu berhasil di-download');
        } else if (status === 'downloading') {
          navigationActions.showToast('Sedang men-download lagu...');
        } else {
          navigationActions.showToast('Gagal men-download lagu');
        }
      });
    };

    return (
      <div
        role="button"
        tabIndex={0}
        onClick={handleRowClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleRowClick();
          }
        }}
        className={`group flex items-center gap-3 ${
          compact ? 'p-2' : 'p-2.5'
        } rounded-xl transition-colors cursor-pointer ${
          isCurrent
            ? 'bg-crimson-600/[0.12] border border-crimson-500/25'
            : 'hover:bg-white/[0.045] active:bg-white/[0.07] border border-transparent'
        }`}
      >
        {typeof index === 'number' && (
          <div className="w-6 text-center shrink-0">
            {isCurrent ? (
              <EqualizerBars playing={isPlaying} size="sm" />
            ) : (
              <span className="text-xs font-mono text-zinc-500 group-hover:hidden">
                {index + 1}
              </span>
            )}
            {!isCurrent && (
              <Play className="w-3.5 h-3.5 mx-auto text-zinc-200 hidden group-hover:block fill-zinc-200" />
            )}
          </div>
        )}

        <div className={`relative shrink-0 ${compact ? 'w-11 h-11' : 'w-12 h-12'}`}>
          <ArtworkImage
            src={track.thumbnail}
            videoId={track.id}
            alt={track.title}
            quality="low"
            className="w-full h-full"
            roundedClassName="rounded-lg"
          />
          {isCurrent && typeof index !== 'number' && (
            <div className="absolute inset-0 bg-black/55 rounded-lg flex items-center justify-center">
              <EqualizerBars playing={isPlaying} size="sm" />
            </div>
          )}
        </div>

        <div className="flex-1 min-w-0">
          <p
            className={`text-sm font-semibold truncate ${
              isCurrent ? 'text-crimson-400' : 'text-zinc-100'
            }`}
          >
            {track.title}
          </p>
          <p className="text-xs text-zinc-400 truncate mt-0.5">
            {track.artist}
            {subtitleExtra ? ` • ${subtitleExtra}` : ''}
          </p>
        </div>

        {track.duration > 0 && (
          <span className="text-xs font-mono tabular-nums text-zinc-500 hidden sm:inline shrink-0">
            {formatDuration(track.duration)}
          </span>
        )}

        <button
          type="button"
          onClick={handleLike}
          aria-label={isLiked ? 'Hapus dari favorit' : 'Tambah ke favorit'}
          className={`p-2 rounded-full transition-colors shrink-0 ${
            isLiked
              ? 'text-crimson-500 hover:bg-crimson-500/10'
              : 'text-zinc-500 opacity-75 sm:opacity-0 sm:group-hover:opacity-100 hover:text-zinc-200 hover:bg-white/5'
          }`}
        >
          <Heart className={`w-4 h-4 ${isLiked ? 'fill-crimson-500' : ''}`} />
        </button>

        {rightSlot}

        <button
          type="button"
          onClick={handleDownload}
          aria-label={
            downloadStatus === 'completed'
              ? 'Hapus dari unduhan'
              : downloadStatus === 'downloading'
                ? 'Batalkan download'
                : 'Download untuk offline'
          }
          className={`p-2 rounded-full transition-colors shrink-0 ${
            downloadStatus === 'completed' || downloadStatus === 'downloading'
              ? 'text-crimson-400 hover:bg-crimson-500/10'
              : 'text-zinc-500 opacity-75 sm:opacity-0 sm:group-hover:opacity-100 hover:text-zinc-200 hover:bg-white/5'
          }`}
        >
          {downloadStatus === 'completed' ? (
            <Download className="w-4 h-4 fill-current" />
          ) : downloadStatus === 'downloading' ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <DownloadCloud className="w-4 h-4" />
          )}
        </button>

        <button
          type="button"
          onClick={handleMore}
          aria-label="Opsi lagu lainnya"
          className="p-2 rounded-full text-zinc-400 hover:text-zinc-100 hover:bg-white/5 transition-colors shrink-0"
        >
          <MoreVertical className="w-4 h-4" />
        </button>
      </div>
    );
  }
);

TrackRow.displayName = 'TrackRow';
