import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpLeft,
  Clock,
  Compass,
  Play,
  Search as SearchIcon,
  Trash2,
  X,
} from 'lucide-react';
import type { SearchResults } from '../../core/types';
import { catalogRepository } from '../../data/repositories/catalogRepository';
import { libraryActions, useLibraryStore } from '../../store/libraryStore';
import { navigationActions, useNavigationStore } from '../../store/navigationStore';
import { playerActions } from '../../store/playerStore';
import { ArtworkImage } from '../../components/ArtworkImage';
import { CatalogCard } from '../../components/CatalogCard';
import { TrackRow } from '../../components/TrackRow';
import { EmptyState, ErrorState, SectionSkeleton } from '../../components/StateFeedback';

type SearchTabFilter = 'all' | 'songs' | 'artists' | 'playlists' | 'albums' | 'videos';

const GENRE_CARDS = [
  { label: 'Pop Indonesia', query: 'Lagu Pop Indonesia Terbaru', accent: 'from-crimson-700 to-obsidian-800' },
  { label: 'Tulus & Indie', query: 'Tulus', accent: 'from-rose-800 to-obsidian-800' },
  { label: 'Global Pop Hits', query: 'Bruno Mars Pop Hits', accent: 'from-red-900 to-obsidian-800' },
  { label: 'Akustik Tenang', query: 'Acoustic Chill Relax', accent: 'from-zinc-700 to-obsidian-800' },
  { label: 'R&B & Soul', query: 'R&B Hits', accent: 'from-amber-900/80 to-obsidian-800' },
  { label: 'K-Pop Hits', query: 'K-Pop Hits', accent: 'from-pink-900/80 to-obsidian-800' },
  { label: 'Band Alternatif', query: 'Perunggu Fourtwnty', accent: 'from-stone-700 to-obsidian-800' },
  { label: 'Fokus & Instrumen', query: 'Gentle Piano Focus', accent: 'from-neutral-700 to-obsidian-800' },
];

export const SearchPage: React.FC = () => {
  const [inputValue, setInputValue] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [activeFilter, setActiveFilter] = useState<SearchTabFilter>('all');
  const [results, setResults] = useState<SearchResults | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const searchHistory = useLibraryStore((s) => s.searchHistory);
  const pendingSearchQuery = useNavigationStore((s) => s.pendingSearchQuery);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const executeSearch = useCallback(async (query: string) => {
    const clean = query.trim();
    if (!clean) {
      setSubmittedQuery('');
      setResults(null);
      return;
    }

    setInputValue(clean);
    setSubmittedQuery(clean);
    setShowSuggestions(false);
    setLoading(true);
    setError(null);
    libraryActions.addSearchHistory(clean);

    try {
      const res = await catalogRepository.searchCatalog(clean);
      setResults(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mencari lagu');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (pendingSearchQuery) {
      navigationActions.consumePendingSearchQuery();
      void executeSearch(pendingSearchQuery);
    }
  }, [pendingSearchQuery, executeSearch]);

  // Debounced autocomplete suggestions
  useEffect(() => {
    const clean = inputValue.trim();
    if (clean.length < 2 || clean === submittedQuery) {
      setSuggestions([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const sugs = await catalogRepository.getSuggestions(clean);
      if (!cancelled) {
        setSuggestions(sugs);
      }
    }, 260);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [inputValue, submittedQuery]);

  const handleClearInput = () => {
    setInputValue('');
    setSubmittedQuery('');
    setResults(null);
    setSuggestions([]);
    inputRef.current?.focus();
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Sticky Search Header */}
      <div className="sticky top-0 z-30 -mx-4 px-4 pt-3 pb-3 bg-[#070709]/90 backdrop-blur-xl border-b border-white/[0.05]">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void executeSearch(inputValue);
          }}
          className="relative"
        >
          <SearchIcon className="w-4 h-4 text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            ref={inputRef}
            type="search"
            value={inputValue}
            onFocus={() => setShowSuggestions(true)}
            onChange={(e) => {
              setInputValue(e.target.value);
              setShowSuggestions(true);
            }}
            placeholder="Cari lagu, artis, album, atau lirik..."
            aria-label="Kolom pencarian musik"
            className="w-full pl-11 pr-10 py-3 rounded-2xl bg-obsidian-800 border border-white/[0.08] focus:border-crimson-500/60 focus:outline-none text-sm text-white placeholder:text-zinc-500 transition-colors"
          />
          {inputValue && (
            <button
              type="button"
              onClick={handleClearInput}
              aria-label="Hapus teks pencarian"
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-full text-zinc-400 hover:text-white hover:bg-white/10"
            >
              <X className="w-4 h-4" />
            </button>
          )}

          {/* Autocomplete Dropdown */}
          {showSuggestions && suggestions.length > 0 && (
            <div className="absolute left-0 right-0 top-full mt-2 rounded-2xl bg-obsidian-800/98 backdrop-blur-xl border border-white/10 shadow-glass overflow-hidden z-40">
              {suggestions.map((sug) => (
                <div
                  key={sug}
                  className="flex items-center justify-between px-4 py-2.5 hover:bg-white/[0.06] border-b border-white/[0.04] last:border-b-0"
                >
                  <button
                    type="button"
                    onClick={() => void executeSearch(sug)}
                    className="flex items-center gap-3 flex-1 text-left min-w-0"
                  >
                    <SearchIcon className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                    <span className="text-sm text-zinc-200 truncate">{sug}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setInputValue(sug)}
                    aria-label={`Isi pencarian ${sug}`}
                    className="p-1 text-zinc-500 hover:text-zinc-200"
                  >
                    <ArrowUpLeft className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </form>

        {/* Category Filter Tabs when results exist */}
        {submittedQuery && (
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-3">
            {(
              [
                ['all', 'Semua'],
                ['songs', 'Lagu'],
                ['artists', 'Artis'],
                ['playlists', 'Playlist'],
                ['albums', 'Album'],
                ['videos', 'Video'],
              ] as Array<[SearchTabFilter, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveFilter(id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
                  activeFilter === id
                    ? 'bg-crimson-600 text-white shadow-crimson'
                    : 'bg-obsidian-800 text-zinc-300 hover:bg-obsidian-700 border border-white/[0.06]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Empty Query View: Search History + Genre Discovery */}
      {!submittedQuery && (
        <div className="space-y-7" onClick={() => setShowSuggestions(false)}>
          {searchHistory.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-crimson-400" />
                  <h2 className="text-base font-bold text-white">Riwayat Pencarian</h2>
                </div>
                <button
                  type="button"
                  onClick={() => libraryActions.clearSearchHistory()}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-crimson-400 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Hapus Semua
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {searchHistory.map((item) => (
                  <div
                    key={item}
                    className="inline-flex items-center gap-1.5 pl-3.5 pr-2 py-1.5 rounded-full bg-obsidian-800 border border-white/[0.07] hover:border-white/15 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => void executeSearch(item)}
                      className="text-xs font-medium text-zinc-200 hover:text-white"
                    >
                      {item}
                    </button>
                    <button
                      type="button"
                      onClick={() => libraryActions.removeSearchHistoryItem(item)}
                      aria-label={`Hapus ${item} dari riwayat`}
                      className="p-0.5 rounded-full text-zinc-500 hover:text-zinc-200"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <Compass className="w-4 h-4 text-crimson-400" />
              <h2 className="text-base font-bold text-white">Jelajahi Kategori & Suasana</h2>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {GENRE_CARDS.map((g) => (
                <button
                  key={g.label}
                  type="button"
                  onClick={() => void executeSearch(g.query)}
                  className={`relative overflow-hidden h-24 rounded-2xl p-4 text-left bg-gradient-to-br ${g.accent} border border-white/[0.08] hover:scale-[1.01] active:scale-[0.99] transition-transform`}
                >
                  <span className="text-sm font-bold text-white leading-snug block">
                    {g.label}
                  </span>
                  <span className="text-[11px] text-zinc-300/80 mt-1 block truncate">
                    {g.query}
                  </span>
                </button>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* Search Results View */}
      {submittedQuery && (
        <div className="space-y-7" onClick={() => setShowSuggestions(false)}>
          {loading ? (
            <SectionSkeleton rows={7} />
          ) : error ? (
            <ErrorState message={error} onRetry={() => void executeSearch(submittedQuery)} />
          ) : results ? (
            <>
              {/* Top Artist Spotlight */}
              {activeFilter === 'all' && results.topArtist && (
                <section className="rounded-2xl bg-gradient-to-br from-obsidian-800 to-obsidian-900 border border-white/[0.07] p-4 sm:p-5 space-y-4">
                  <div className="flex items-center justify-between gap-4">
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() =>
                        navigationActions.openArtist(
                          results.topArtist!.browseId,
                          results.topArtist!.title,
                          results.topArtist!.thumbnail
                        )
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          navigationActions.openArtist(
                            results.topArtist!.browseId,
                            results.topArtist!.title,
                            results.topArtist!.thumbnail
                          );
                        }
                      }}
                      className="flex items-center gap-4 cursor-pointer min-w-0"
                    >
                      <ArtworkImage
                        src={results.topArtist.thumbnail}
                        alt={results.topArtist.title}
                        quality="high"
                        className="w-16 h-16 sm:w-20 sm:h-20 shrink-0 border border-white/10"
                        roundedClassName="rounded-full"
                      />
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-crimson-400">
                          Hasil Teratas • Artis
                        </span>
                        <h3 className="text-lg sm:text-xl font-bold text-white truncate">
                          {results.topArtist.title}
                        </h3>
                        <p className="text-xs text-zinc-400 truncate">
                          {results.topArtist.subtitle}
                        </p>
                      </div>
                    </div>
                    {results.topArtist.topSongs.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          void playerActions.playCollection(results.topArtist!.topSongs, false)
                        }
                        className="w-11 h-11 rounded-full bg-crimson-600 hover:bg-crimson-500 text-white flex items-center justify-center shadow-crimson shrink-0"
                        aria-label={`Putar lagu ${results.topArtist.title}`}
                      >
                        <Play className="w-5 h-5 fill-white ml-0.5" />
                      </button>
                    )}
                  </div>
                </section>
              )}

              {/* Songs Section */}
              {(activeFilter === 'all' || activeFilter === 'songs') &&
                results.songs.length > 0 && (
                  <section className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="text-base font-bold text-white">Lagu</h2>
                      <button
                        type="button"
                        onClick={() => void playerActions.playCollection(results.songs, false)}
                        className="text-xs font-semibold text-crimson-400 hover:text-crimson-300"
                      >
                        Putar Semua
                      </button>
                    </div>
                    <div className="space-y-1 rounded-2xl bg-obsidian-800/45 border border-white/[0.05] p-1.5 sm:p-2">
                      {results.songs
                        .slice(0, activeFilter === 'songs' ? 30 : 8)
                        .map((song, idx) => (
                          <TrackRow
                            key={`song-${song.id}`}
                            track={song}
                            contextQueue={results.songs}
                            index={idx}
                          />
                        ))}
                    </div>
                  </section>
                )}

              {/* Artists Section */}
              {(activeFilter === 'all' || activeFilter === 'artists') &&
                results.artists.length > 0 && (
                  <section className="space-y-3">
                    <h2 className="text-base font-bold text-white">Artis</h2>
                    <div className="flex gap-4 overflow-x-auto no-scrollbar pb-1">
                      {results.artists.map((artist) => (
                        <CatalogCard key={artist.browseId} item={artist} />
                      ))}
                    </div>
                  </section>
                )}

              {/* Playlists Section */}
              {(activeFilter === 'all' || activeFilter === 'playlists') &&
                results.playlists.length > 0 && (
                  <section className="space-y-3">
                    <h2 className="text-base font-bold text-white">Playlist</h2>
                    <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-1">
                      {results.playlists.map((pl) => (
                        <CatalogCard key={pl.browseId} item={pl} />
                      ))}
                    </div>
                  </section>
                )}

              {/* Albums Section */}
              {(activeFilter === 'all' || activeFilter === 'albums') &&
                results.albums.length > 0 && (
                  <section className="space-y-3">
                    <h2 className="text-base font-bold text-white">Album</h2>
                    <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-1">
                      {results.albums.map((al) => (
                        <CatalogCard key={al.browseId} item={al} />
                      ))}
                    </div>
                  </section>
                )}

              {/* Videos Section */}
              {(activeFilter === 'all' || activeFilter === 'videos') &&
                results.videos.length > 0 && (
                  <section className="space-y-3">
                    <h2 className="text-base font-bold text-white">Video Musik YouTube</h2>
                    <div className="space-y-1 rounded-2xl bg-obsidian-800/45 border border-white/[0.05] p-1.5 sm:p-2">
                      {results.videos
                        .slice(0, activeFilter === 'videos' ? 25 : 5)
                        .map((vid, idx) => (
                          <TrackRow
                            key={`vid-${vid.id}`}
                            track={vid}
                            contextQueue={results.videos}
                            index={idx}
                            subtitleExtra={vid.views}
                          />
                        ))}
                    </div>
                  </section>
                )}

              {results.songs.length === 0 &&
                results.artists.length === 0 &&
                results.playlists.length === 0 &&
                results.videos.length === 0 && (
                  <EmptyState
                    icon={<SearchIcon className="w-6 h-6" />}
                    title="Tidak Ada Hasil Ditemukan"
                    description={`Kami tidak menemukan lagu atau artis untuk "${submittedQuery}". Coba kata kunci lain.`}
                  />
                )}
            </>
          ) : null}
        </div>
      )}
    </div>
  );
};
