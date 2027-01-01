export type DataSourceKind =
  | 'capacitor_native'
  | 'musicmu_server'
  | 'musicmu_direct'
  | 'youtube_innertube'
  | 'resilient_catalog';

export interface Track {
  id: string;
  title: string;
  artist: string;
  artistBrowseId?: string;
  duration: number; // in seconds; 0 if unknown until loaded
  thumbnail: string;
  albumTitle?: string;
  views?: string;
}

export type CatalogCardKind = 'playlist' | 'album' | 'artist' | 'podcast' | 'profile';

export interface CatalogCardItem {
  kind: CatalogCardKind;
  browseId: string;
  title: string;
  subtitle: string;
  thumbnail: string;
}

export interface HomeMoodChip {
  title: string;
  param: string;
  selected: boolean;
}

export interface HomeSection {
  id: string;
  kind: 'cards' | 'songs';
  title: string;
  label?: string;
  tracks?: Track[];
  cards?: CatalogCardItem[];
}

export interface HomeFeed {
  chips: HomeMoodChip[];
  sections: HomeSection[];
  trendingTracks: Track[];
  source: DataSourceKind;
}

export interface SearchTopArtist extends CatalogCardItem {
  topSongs: Track[];
}

export interface SearchResults {
  query: string;
  topArtist?: SearchTopArtist;
  songs: Track[];
  videos: Track[];
  artists: CatalogCardItem[];
  albums: CatalogCardItem[];
  playlists: CatalogCardItem[];
  source: DataSourceKind;
}

export interface ArtistDetail {
  browseId: string;
  name: string;
  subtitle: string;
  bannerUrl: string;
  description: string;
  songs: Track[];
  source: DataSourceKind;
}

export interface RemotePlaylistDetail {
  browseId: string;
  title: string;
  author: string;
  description: string;
  thumbnail: string;
  tracks: Track[];
  source: DataSourceKind;
}

export interface LyricLine {
  timeSec: number;
  text: string;
}

export interface LyricsData {
  syncedLines: LyricLine[];
  plainText: string;
  duration?: number;
  translatedText?: string;
}

export interface UserPlaylist {
  id: string;
  name: string;
  description: string;
  coverAccent: string;
  createdAt: number;
  updatedAt: number;
  tracks: Track[];
}

export interface SavedCollection {
  browseId: string;
  kind: 'playlist' | 'album' | 'artist';
  title: string;
  subtitle: string;
  thumbnail: string;
  savedAt: number;
}

export interface RecentTrackEntry {
  track: Track;
  playedAt: number;
  playCount: number;
}

export type RepeatMode = 'off' | 'all' | 'one';

export type PlaybackEnginePreference = 'hybrid' | 'youtube_official';

export type ActiveStreamEngine = 'native_exo' | 'musicmu_audio' | 'youtube_iframe';

export type PlayerVisualTab = 'artwork' | 'video' | 'lyrics';

export type PlaybackStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'buffering' | 'error';

export type NavigationTab = 'home' | 'search' | 'library' | 'profile';

export type SubViewRoute =
  | { type: 'none' }
  | { type: 'artist'; browseId: string; initialName?: string; initialThumb?: string }
  | { type: 'remote_playlist'; browseId: string; initialTitle?: string; initialThumb?: string }
  | { type: 'user_playlist'; playlistId: string }
  | { type: 'liked_songs' }
  | { type: 'recently_played' }
  | { type: 'import' };

export interface PersistedPlaybackSnapshot {
  version: number;
  currentTrack: Track | null;
  queue: Track[];
  queueIndex: number;
  positionSec: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
  volume: number;
  muted: boolean;
  savedAt: number;
}

export type DownloadStatus = 'not_downloaded' | 'downloading' | 'completed' | 'failed';

export interface DownloadedTrack {
  videoId: string;
  id: string;
  title: string;
  artist: string;
  artwork: string;
  durationSec: number;
  sizeBytes: number;
  downloadedAt: number;
}

export interface DownloadEvent {
  videoId: string;
  status: DownloadStatus;
  progress?: number;
  bytesDownloaded?: number;
  totalBytes?: number;
  sizeBytes?: number;
  title?: string;
  artist?: string;
  artwork?: string;
  durationSec?: number;
  errorMessage?: string;
}

export interface DownloadManifest {
  tracks: DownloadedTrack[];
  count: number;
  totalSizeBytes: number;
}

export interface AppSettings {
  playbackEngine: PlaybackEnginePreference;
  backgroundPlayback: boolean;
  autoplayRadio: boolean;
  highQualityArtwork: boolean;
  preferVideoInFullscreen: boolean;
  audioFocusDucking: boolean;
  pauseOnHeadsetDisconnect: boolean;
  spotifyClientId: string;
}
