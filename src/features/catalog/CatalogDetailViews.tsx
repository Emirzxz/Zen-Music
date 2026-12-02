import React, { useEffect, useState } from 'react';
import { ArrowLeft, Bookmark, Play, Radio, Shuffle } from 'lucide-react';
import type { ArtistDetail, RemotePlaylistDetail } from '../../core/types';
import { formatDuration } from '../../core/formatters';
import { catalogRepository } from '../../data/repositories/catalogRepository';
import { libraryActions, useLibraryStore } from '../../store/libraryStore';
import { navigationActions } from '../../store/navigationStore';
import { playerActions } from '../../store/playerStore';
import { ArtworkImage } from '../../components/ArtworkImage';
import { TrackRow } from '../../components/TrackRow';
import { ErrorState, SectionSkeleton } from '../../components/StateFeedback';

export const ArtistDetailView: React.FC<{
  browseId: string;
  initialName?: string;
  initialThumb?: string;
}> = ({ browseId, initialName, initialThumb }) => {
  const [detail, setDetail] = useState<ArtistDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedBio, setExpandedBio] = useState(false);

  const isSaved = useLibraryStore((s) =>
    s.savedCollections.some((c) => c.browseId === browseId)
  );

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    catalogRepository
      .getArtistDetail(browseId, initialName)
      .then((res) => {
        if (active) setDetail(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Gagal memuat profil artis');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [browseId, initialName]);

  const displayTitle = detail?.name || initialName || 'Artis';
  const displayThumb = detail?.bannerUrl || initialThumb;

  return (
    <div className="space-y-6 pb-8">
      <button
        type="button"
        onClick={() => navigationActions.popSubView()}
        className="inline-flex items-center gap-2 text-sm font-medium text-zinc-300 hover:text-white"
      >
        <ArrowLeft className="w-4 h-4" />
        Kembali
      </button>

      {/* Hero Header */}
      <div className="relative overflow-hidden rounded-3xl border border-white/[0.08] bg-gradient-to-b from-crimson-950/40 via-obsidian-800 to-obsidian-900 p-6 shadow-glass">
        <div className="flex flex-col sm:flex-row items-center sm:items-end gap-5">
          <ArtworkImage
            src={displayThumb}
            alt={displayTitle}
            quality="high"
            className="w-28 h-28 sm:w-36 sm:h-36 shrink-0 border-2 border-white/15 shadow-2xl"
            roundedClassName="rounded-full"
          />
          <div className="flex-1 text-center sm:text-left min-w-0 space-y-2">
            <span className="text-[11px] font-bold uppercase tracking-widest text-crimson-400">
              Artis Terverifikasi
            </span>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white truncate">
              {displayTitle}
            </h1>
            {detail?.subtitle && (
              <p className="text-xs sm:text-sm text-zinc-300">{detail.subtitle}</p>
            )}

            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2.5 pt-2">
              {detail && detail.songs.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => void playerActions.playCollection(detail.songs, false)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-crimson-600 hover:bg-crimson-500 text-xs font-semibold text-white shadow-crimson"
                  >
                    <Play className="w-4 h-4 fill-white" />
                    Putar Populer
                  </button>
                  <button
                    type="button"
                    onClick={() => void playerActions.playCollection(detail.songs, true)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-white"
                  >
                    <Shuffle className="w-4 h-4" />
                    Acak
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const radio = await catalogRepository.getRadioQueue(detail.songs[0].id);
                      void playerActions.playCollection(
                        radio.length > 0 ? radio : detail.songs,
                        false
                      );
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-white"
                  >
                    <Radio className="w-4 h-4 text-crimson-400" />
                    Radio Artis
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  const saved = libraryActions.toggleSaveCollection({
                    browseId,
                    kind: 'artist',
                    title: displayTitle,
                    subtitle: detail?.subtitle || 'Artis YouTube Music',
                    thumbnail: displayThumb || '/zen-icon.svg',
                  });
                  navigationActions.showToast(
                    saved ? 'Artis disimpan ke Pustaka' : 'Artis dihapus dari Pustaka'
                  );
                }}
                className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full border text-xs font-semibold transition-colors ${
                  isSaved
                    ? 'bg-crimson-500/20 border-crimson-500/40 text-crimson-300'
                    : 'bg-transparent border-white/15 text-zinc-200 hover:bg-white/5'
                }`}
              >
                <Bookmark className={`w-3.5 h-3.5 ${isSaved ? 'fill-crimson-400' : ''}`} />
                {isSaved ? 'Tersimpan' : 'Simpan'}
              </button>
            </div>
          </div>
        </div>

        {detail?.description && (
          <div className="mt-5 pt-4 border-t border-white/[0.07]">
            <p
              className={`text-xs text-zinc-400 leading-relaxed ${
                expandedBio ? '' : 'line-clamp-2'
              }`}
            >
              {detail.description}
            </p>
            {detail.description.length > 140 && (
              <button
                type="button"
                onClick={() => setExpandedBio((v) => !v)}
                className="text-xs font-semibold text-crimson-400 mt-1"
              >
                {expandedBio ? 'Sembunyikan' : 'Selengkapnya'}
              </button>
            )}
          </div>
        )}
      </div>

      {loading ? (
        <SectionSkeleton rows={6} />
      ) : error ? (
        <ErrorState message={error} />
      ) : detail ? (
        <section className="space-y-3">
          <h2 className="text-base font-bold text-white">Lagu Terpopuler</h2>
          <div className="space-y-1 rounded-2xl bg-obsidian-800/45 border border-white/[0.05] p-1.5 sm:p-2">
            {detail.songs.map((track, idx) => (
              <TrackRow
                key={track.id}
                track={track}
                contextQueue={detail.songs}
                index={idx}
              />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
};

export const RemotePlaylistView: React.FC<{
  browseId: string;
  initialTitle?: string;
  initialThumb?: string;
}> = ({ browseId, initialTitle, initialThumb }) => {
  const [detail, setDetail] = useState<RemotePlaylistDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const isSaved = useLibraryStore((s) =>
    s.savedCollections.some((c) => c.browseId === browseId)
  );

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    catalogRepository
      .getRemotePlaylistDetail(browseId, initialTitle)
      .then((res) => {
        if (active) setDetail(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Gagal memuat daftar putar');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [browseId, initialTitle]);

  const title = detail?.title || initialTitle || 'Koleksi Musik';
  const thumb = detail?.thumbnail || initialThumb;
  const totalSec = detail?.tracks.reduce((sum, t) => sum + (t.duration || 0), 0) || 0;
  const isAlbum = browseId.startsWith('MPREb_');

  return (
    <div className="space-y-6 pb-8">
      <button
        type="button"
        onClick={() => navigationActions.popSubView()}
        className="inline-flex items-center gap-2 text-sm font-medium text-zinc-300 hover:text-white"
      >
        <ArrowLeft className="w-4 h-4" />
        Kembali
      </button>

      <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5 p-5 sm:p-6 rounded-3xl bg-gradient-to-br from-obsidian-800 via-obsidian-800 to-obsidian-900 border border-white/[0.08] shadow-glass">
        <ArtworkImage
          src={thumb}
          alt={title}
          quality="high"
          className="w-32 h-32 sm:w-40 sm:h-40 shrink-0 shadow-2xl border border-white/10"
          roundedClassName="rounded-2xl"
        />
        <div className="flex-1 min-w-0 space-y-2">
          <span className="text-[11px] font-bold uppercase tracking-widest text-crimson-400">
            {isAlbum ? 'Album YouTube Music' : 'Playlist Kurasi'}
          </span>
          <h1 className="text-2xl font-extrabold text-white leading-tight">{title}</h1>
          {detail?.author && <p className="text-sm text-zinc-300">{detail.author}</p>}
          {detail?.description && (
            <p className="text-xs text-zinc-400 line-clamp-2">{detail.description}</p>
          )}
          {detail && (
            <p className="text-xs text-zinc-500">
              {detail.tracks.length} lagu
              {totalSec > 0 ? ` • ${formatDuration(totalSec)}` : ''}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            {detail && detail.tracks.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => void playerActions.playCollection(detail.tracks, false)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-crimson-600 hover:bg-crimson-500 text-xs font-semibold text-white shadow-crimson"
                >
                  <Play className="w-4 h-4 fill-white" />
                  Putar Semua
                </button>
                <button
                  type="button"
                  onClick={() => void playerActions.playCollection(detail.tracks, true)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-white"
                >
                  <Shuffle className="w-4 h-4" />
                  Acak
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                const saved = libraryActions.toggleSaveCollection({
                  browseId,
                  kind: isAlbum ? 'album' : 'playlist',
                  title,
                  subtitle: detail?.author || 'YouTube Music',
                  thumbnail: thumb || '/zen-icon.svg',
                });
                navigationActions.showToast(
                  saved ? 'Disimpan ke Pustaka' : 'Dihapus dari Pustaka'
                );
              }}
              className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full border text-xs font-semibold transition-colors ${
                isSaved
                  ? 'bg-crimson-500/20 border-crimson-500/40 text-crimson-300'
                  : 'bg-transparent border-white/15 text-zinc-200 hover:bg-white/5'
              }`}
            >
              <Bookmark className={`w-3.5 h-3.5 ${isSaved ? 'fill-crimson-400' : ''}`} />
              {isSaved ? 'Tersimpan' : 'Simpan'}
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <SectionSkeleton rows={7} />
      ) : error ? (
        <ErrorState message={error} />
      ) : detail ? (
        <div className="space-y-1 rounded-2xl bg-obsidian-800/45 border border-white/[0.05] p-1.5 sm:p-2">
          {detail.tracks.map((track, idx) => (
            <TrackRow
              key={`${track.id}-${idx}`}
              track={track}
              contextQueue={detail.tracks}
              index={idx}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
};
