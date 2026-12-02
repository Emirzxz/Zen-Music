import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Flame, Play, Radio, RefreshCw, Search, Sparkles } from 'lucide-react';
import type { HomeFeed, Track } from '../../core/types';
import { getIndonesianGreeting } from '../../core/formatters';
import { catalogRepository } from '../../data/repositories/catalogRepository';
import { playerActions, usePlayerStore } from '../../store/playerStore';
import { useLibraryStore } from '../../store/libraryStore';
import { navigationActions } from '../../store/navigationStore';
import { ArtworkImage } from '../../components/ArtworkImage';
import { CatalogCard } from '../../components/CatalogCard';
import { TrackRow } from '../../components/TrackRow';
import { ErrorState, SectionSkeleton } from '../../components/StateFeedback';
import { EqualizerBars } from '../../components/EqualizerBars';

export const HomePage: React.FC = () => {
  const [feed, setFeed] = useState<HomeFeed | null>(null);
  const [selectedMood, setSelectedMood] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const recentEntries = useLibraryStore((s) => s.recentTracks);
  const currentTrackId = usePlayerStore((s) => s.currentTrack?.id);
  const isPlaying = usePlayerStore(
    (s) => s.status === 'playing' || s.status === 'loading'
  );

  const loadFeed = useCallback(async (moodParam: string, force = false) => {
    setLoading(true);
    setError(null);
    try {
      const res = await catalogRepository.getHomeFeed(moodParam || undefined, force);
      setFeed(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat rekomendasi beranda');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFeed(selectedMood, false);
  }, [selectedMood, loadFeed]);

  const greeting = useMemo(() => getIndonesianGreeting(), []);

  const speedDialTracks: Track[] = useMemo(() => {
    const recent = recentEntries.map((r) => r.track);
    const trending = feed?.trendingTracks || [];
    const firstSongsSection =
      feed?.sections.find((s) => s.kind === 'songs')?.tracks || [];
    const combined = [...recent, ...trending, ...firstSongsSection];
    const seen = new Set<string>();
    const unique: Track[] = [];
    for (const t of combined) {
      if (!seen.has(t.id)) {
        seen.add(t.id);
        unique.push(t);
      }
      if (unique.length >= 6) break;
    }
    return unique;
  }, [recentEntries, feed]);

  const heroTrack: Track | null = useMemo(() => {
    if (feed?.trendingTracks && feed.trendingTracks.length > 0) {
      return feed.trendingTracks[0];
    }
    const firstSongSec = feed?.sections.find((s) => s.kind === 'songs' && s.tracks?.length);
    return firstSongSec?.tracks?.[0] || null;
  }, [feed]);

  const handleMoodSelect = (param: string) => {
    setSelectedMood((prev) => (prev === param ? '' : param));
  };

  return (
    <div className="space-y-7 pb-8">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 -mx-4 px-4 pt-3 pb-3 bg-[#070709]/85 backdrop-blur-xl border-b border-white/[0.05]">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-crimson-500 to-crimson-900 p-[1px] shadow-crimson shrink-0">
              <div className="w-full h-full rounded-[11px] bg-obsidian-900 flex items-center justify-center">
                <span className="text-sm font-extrabold tracking-tighter text-crimson-500">
                  Z
                </span>
              </div>
            </div>
            <div className="min-w-0">
              <p className="text-[11px] uppercase tracking-widest text-crimson-400 font-semibold">
                Zen-Music
              </p>
              <h1 className="text-lg sm:text-xl font-bold text-white truncate">
                {greeting}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => navigationActions.setTab('search')}
              aria-label="Cari lagu atau artis"
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-obsidian-800 hover:bg-obsidian-700 border border-white/[0.07] text-xs text-zinc-300 transition-colors"
            >
              <Search className="w-3.5 h-3.5 text-crimson-400" />
              <span className="hidden sm:inline">Cari lagu & artis...</span>
            </button>
            <button
              type="button"
              onClick={() => void loadFeed(selectedMood, true)}
              aria-label="Muat ulang rekomendasi"
              className="p-2 rounded-full bg-obsidian-800 hover:bg-obsidian-700 border border-white/[0.07] text-zinc-300 transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-crimson-400' : ''}`} />
            </button>
          </div>
        </div>

        {/* Mood Chips */}
        {feed && feed.chips.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-3">
            <button
              type="button"
              onClick={() => setSelectedMood('')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
                selectedMood === ''
                  ? 'bg-crimson-600 text-white shadow-crimson'
                  : 'bg-obsidian-800 text-zinc-300 hover:bg-obsidian-700 border border-white/[0.06]'
              }`}
            >
              Semua
            </button>
            {feed.chips.map((chip) => {
              const active = selectedMood === chip.param;
              return (
                <button
                  key={chip.title}
                  type="button"
                  onClick={() => handleMoodSelect(chip.param)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
                    active
                      ? 'bg-crimson-600 text-white shadow-crimson'
                      : 'bg-obsidian-800 text-zinc-300 hover:bg-obsidian-700 border border-white/[0.06]'
                  }`}
                >
                  {chip.title}
                </button>
              );
            })}
          </div>
        )}
      </header>

      {loading && !feed ? (
        <SectionSkeleton rows={6} />
      ) : error && !feed ? (
        <ErrorState message={error} onRetry={() => void loadFeed(selectedMood, true)} />
      ) : (
        <>
          {/* Hero Spotlight */}
          {heroTrack && !selectedMood && (
            <section className="relative overflow-hidden rounded-3xl border border-white/[0.08] bg-gradient-to-br from-[#1F0B12] via-obsidian-800 to-obsidian-900 p-5 sm:p-6 shadow-glass">
              <div className="absolute -right-12 -top-12 w-56 h-56 rounded-full bg-crimson-600/20 blur-3xl pointer-events-none" />
              <div className="relative flex flex-col sm:flex-row items-start sm:items-center gap-5">
                <ArtworkImage
                  src={heroTrack.thumbnail}
                  videoId={heroTrack.id}
                  alt={heroTrack.title}
                  quality="high"
                  eager
                  className="w-28 h-28 sm:w-36 sm:h-36 shrink-0 shadow-2xl border border-white/10"
                  roundedClassName="rounded-2xl"
                />
                <div className="flex-1 min-w-0 space-y-2">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-crimson-500/15 border border-crimson-500/30 text-[11px] font-semibold text-crimson-400">
                    <Flame className="w-3.5 h-3.5" />
                    Sorotan Utama Hari Ini
                  </div>
                  <h2 className="text-xl sm:text-2xl font-extrabold text-white leading-tight line-clamp-2">
                    {heroTrack.title}
                  </h2>
                  <p className="text-sm text-zinc-300 truncate">{heroTrack.artist}</p>
                  <div className="flex flex-wrap items-center gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={() =>
                        void playerActions.playTrack(
                          heroTrack,
                          feed?.trendingTracks?.length ? feed.trendingTracks : [heroTrack]
                        )
                      }
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-crimson-600 hover:bg-crimson-500 active:scale-[0.98] text-sm font-semibold text-white transition-all shadow-crimson"
                    >
                      <Play className="w-4 h-4 fill-white" />
                      Putar Sekarang
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        navigationActions.showToast('Menyiapkan Radio Lagu...');
                        const radio = await catalogRepository.getRadioQueue(heroTrack.id);
                        void playerActions.playCollection(
                          radio.length > 0 ? radio : [heroTrack],
                          false
                        );
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-white/[0.07] hover:bg-white/[0.12] border border-white/10 text-sm font-medium text-zinc-100 transition-colors"
                    >
                      <Radio className="w-4 h-4 text-crimson-400" />
                      Mulai Radio
                    </button>
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Speed Dial / Quick Resume Grid */}
          {speedDialTracks.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-crimson-400" />
                  <h2 className="text-base font-bold text-white">
                    {recentEntries.length > 0 ? 'Putar Cepat & Terakhir Didengar' : 'Pilihan Cepat'}
                  </h2>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {speedDialTracks.map((track, idx) => {
                  const active = currentTrackId === track.id;
                  return (
                    <button
                      key={track.id}
                      type="button"
                      onClick={() =>
                        active
                          ? void playerActions.togglePlayPause()
                          : void playerActions.playTrack(track, speedDialTracks, idx)
                      }
                      className={`group flex items-center gap-2.5 p-1.5 pr-3 rounded-xl text-left transition-all border ${
                        active
                          ? 'bg-crimson-600/15 border-crimson-500/35'
                          : 'bg-obsidian-800/85 hover:bg-obsidian-700/90 border-white/[0.06]'
                      }`}
                    >
                      <ArtworkImage
                        src={track.thumbnail}
                        videoId={track.id}
                        alt={track.title}
                        quality="low"
                        className="w-12 h-12 shrink-0"
                        roundedClassName="rounded-lg"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs sm:text-sm font-semibold text-zinc-100 truncate">
                          {track.title}
                        </p>
                        <p className="text-[11px] text-zinc-400 truncate">{track.artist}</p>
                      </div>
                      {active ? (
                        <EqualizerBars playing={isPlaying} size="sm" />
                      ) : (
                        <Play className="w-3.5 h-3.5 text-zinc-400 opacity-0 group-hover:opacity-100 transition-opacity shrink-0 fill-zinc-300" />
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Dynamic Catalog Sections */}
          {feed?.sections.map((section) => (
            <section key={section.id} className="space-y-3.5">
              <div className="flex items-end justify-between gap-2">
                <div>
                  {section.label && (
                    <p className="text-[10px] font-bold uppercase tracking-widest text-crimson-400 mb-0.5">
                      {section.label}
                    </p>
                  )}
                  <h2 className="text-lg font-bold text-white">{section.title}</h2>
                </div>
                {section.kind === 'songs' && section.tracks && section.tracks.length > 1 && (
                  <button
                    type="button"
                    onClick={() => void playerActions.playCollection(section.tracks!, false)}
                    className="text-xs font-semibold text-crimson-400 hover:text-crimson-300 px-3 py-1 rounded-full bg-crimson-500/10 border border-crimson-500/20 transition-colors"
                  >
                    Putar Semua
                  </button>
                )}
              </div>

              {section.kind === 'cards' && section.cards ? (
                <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-1 -mx-1 px-1">
                  {section.cards.map((card) => (
                    <CatalogCard key={`${card.kind}-${card.browseId}`} item={card} />
                  ))}
                </div>
              ) : section.tracks ? (
                <div className="space-y-1 rounded-2xl bg-obsidian-800/45 border border-white/[0.05] p-1.5 sm:p-2">
                  {section.tracks.slice(0, 10).map((track, idx) => (
                    <TrackRow
                      key={`${section.id}-${track.id}`}
                      track={track}
                      contextQueue={section.tracks}
                      index={idx}
                    />
                  ))}
                </div>
              ) : null}
            </section>
          ))}
        </>
      )}
    </div>
  );
};
