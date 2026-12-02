# Laporan Audit & Implementasi Teknis — Zen-Music

## 1. Hasil Audit Source Code Awal

Sebelum melakukan perubahan apa pun, dilakukan audit menyeluruh pada repositori `Emirzxz/Zen-Music`:

- **Isi Awal Repositori**: Hanya terdiri atas 1 file, yaitu `musicmu-scrape.js` (443 baris, commit `6a1a5d2`). Belum terdapat konfigurasi `package.json`, antarmuka pengguna, maupun struktur project Android (`android/`).
- **Analisis `musicmu-scrape.js`**:
  - Modul CommonJS Node.js (`fs`, `crypto`, `axios`) yang mengakses endpoint `https://www.musicmu.my.id/api/a` untuk katalog YouTube Music: `ythome`, `trending`, `search`, `ytsearch`, `suggest`, `track`, `radio`, `ytart` (detail artis), `ytlist` (detail playlist/album), `lyrics` (lirik LRC sinkron), `translate`, dan `audio`.
  - Memiliki validasi integritas `_ck()` yang memeriksa hash SHA-256 pada komentar header (`Creator:`, `Saluran:`, `Note:`). Oleh karena itu, `musicmu-scrape.js` **wajib dipertahankan 100% utuh tanpa modifikasi** agar integritas fungsi tetap valid dan mematuhi aturan proyek.
- **Temuan Penting Skema Respons API**:
  - Pada respons `ytsearch.top.songs`, field `artist` dari server hulu terkadang berisi string durasi (contoh `"3:33"`), sementara nama artis sebenarnya berada di `top.title`. Normalizer data (`src/data/api/normalizers.ts`) dirancang khusus untuk menangani anomali ini secara otomatis.
  - URL thumbnail `yt3.googleusercontent.com` pada daftar pencarian menggunakan resolusi rendah (`=w120-h120`). Dibuat utilitas `upgradeThumbnailUrl()` untuk meningkatkan resolusi secara proporsional (`=w544-h544` pada sampul layar penuh/kartu utama dan `=w180-h180` pada daftar lagu) demi keseimbangan ketajaman visual dan efisiensi RAM.

---

## 2. Keputusan Arsitektur & Teknologi

Berdasarkan audit dan konfirmasi spesifikasi:

1. **Platform & Stack**:
   - **Frontend & UI**: React 18 + TypeScript 5 + Vite 6 + Tailwind CSS 3 (tema utama *Dark Obsidian* `#070709`, *Charcoal* `#121218`, aksen *Crimson Red* `#E11D48`).
   - **Android Native Shell**: **Capacitor 6 (`@capacitor/android`)** dengan `CapacitorHttp` aktif (bebas batasan CORS WebView di Android) serta plugin Java Android khusus (`ZenMediaPlugin.java` & `ZenPlaybackService.java`).
   - **Backend Wrapper**: Express router (`server/apiRouter.cjs`) yang memanggil `musicmu-scrape.js` secara langsung dilengkapi *LRU TTL Cache* dan *Circuit Breaker*.
2. **Arsitektur Berlapis (Clean Modular Separation)**:
   - `src/core/`: Tipe domain, pemformat waktu/relatif, pengoptimal thumbnail, dan parser lirik LRC berbasis *binary search* `O(log n)`.
   - `src/data/`: Multi-tier transport (`CapacitorHttp` -> `Node Proxy` -> `Direct Fetch` -> `Verified YouTube Catalog Fallback`), normalizer data, LRU cache + *inflight request deduplication*, dan `localPersistence`.
   - `src/services/player/`: Singleton `HybridPlayerEngine` yang terpisah sepenuhnya dari siklus hidup komponen React agar pemutaran **tidak pernah terputus saat berpindah halaman**.
   - `src/store/`: Manajemen state berbasis `useSyncExternalStore` dengan selektor granular sehingga pembaruan progres 4x/detik hanya me-render ulang komponen *SeekBar*/*Progress* tanpa membebani daftar lagu.
   - `src/features/` & `src/components/`: Komponen UI modular dengan `React.memo`, *lazy image decoding*, serta penanganan kondisi *loading*, *error*, dan *empty state*.

---

## 3. Pengelolaan Lifecycle Player, Background Playback & Audio Focus

1. **Singleton DOM Host untuk YouTube IFrame**:
   - Memindahkan elemen `<iframe>` di dalam pohon DOM browser/WebView menyebabkan iframe dimuat ulang dan menghentikan musik. `HybridPlayerEngine` menempatkan `#zen-yt-singleton-host` secara permanen di `document.body` dan menyinkronkan posisi kotak tampilan menggunakan `ResizeObserver` saat tab **Video** dibuka di *Full-Screen Player*.
2. **Hybrid Audio + YouTube Official**:
   - Dalam mode **Hybrid**, mesin mencoba memuat stream audio langsung (`op=audio`) untuk pemutaran latar belakang yang hemat CPU/RAM, dan secara otomatis beralih ke **Official YouTube IFrame Player API** pada detik yang sama apabila stream langsung tidak tersedia.
   - Pengguna juga dapat memilih mode **YouTube IFrame Resmi** kapan saja melalui halaman **Profile / Settings**.
3. **Android Native Background Playback (`ExoPlayer` Media3 + `ZenPlaybackService` + `ZenBackgroundWebView`)**:
   - **Native Foreground Audio Engine**: `ZenPlaybackService.java` menjalankan **Jetpack Media3 `ExoPlayer` (`1.3.1`)** secara langsung di dalam *Foreground Service* (`FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK`) dengan `C.WAKE_MODE_NETWORK` (`PARTIAL_WAKE_LOCK` CPU + `WifiLock`), bebas dari pembekuan WebView saat aplikasi diminimalkan atau layar mati berjam-jam.
   - **Smart Stream Resolver (`ZenStreamResolver.java`)**: Menyelesaikan stream `zentrack://stream/<videoId>` melalui `op=audio` Musicmu (mendukung *binary stream* langsung, *redirect* CDN HTTP 302, maupun respons JSON) lengkap dengan *fallback* otomatis, manajemen antrean native tanpa memutus lagu aktif, serta pengambilan rekomendasi **Autoplay Radio** (`op=radio`) langsung dari Java saat layar terkunci.
   - **Hand-Off Video-ke-Audio & WebView Guard (`ZenBackgroundWebView.java`)**: Saat pengguna menonton tab **Video** (`YouTube IFrame`) lalu menekan tombol Home atau mematikan layar, `HybridPlayerEngine` otomatis memindahkan pemutaran pada detik yang sama ke mesin audio latar belakang, disertai `ZenBackgroundWebView` untuk menjaga kelangsungan pemutaran pada mode *fallback* dan kontrol penuh `MediaSessionCompat` di *Lock Screen*.

---

## 4. Hasil Verifikasi Build & Pengujian

1. **Pemeriksaan Tipe Statis (`tsc --noEmit`)**: Lulus dengan **0 error**.
2. **Unit & Integration Testing (`npm test` / Vitest)**: **5 suite, 15 pengujian lulus 100%**, mencakup:
   - Validasi integritas `musicmu-scrape.js` (`_ck()` SHA-256 header).
   - Akurasi parser lirik sinkron LRC, pemformatan durasi, dan peningkatan resolusi thumbnail.
   - Deduplikasi request konkuren pada `LruTtlCache` dan normalisasi data API hulu.
   - Manajemen *Favorites*, *Recently Played*, *Custom Playlists*, *Search History*, *Queue Reordering*, *Backup Export/Import*, pemulihan *Playback Snapshot*, serta ketahanan *lifecycle* pemutar saat berpindah antar halaman (`Home` -> `Search` -> `Library` -> `Profile` -> `FullScreenPlayer`).
3. **Production Build & Sinkronisasi Android (`npm run build:android`)**:
   - Bundle produksi terkompilasi dalam ~3 detik (< 100 kB gzip total) dan tersinkronisasi penuh ke `android/app/src/main/assets/public`.
