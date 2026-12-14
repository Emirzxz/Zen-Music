# Zen-Music

**Zen-Music** adalah aplikasi streaming musik modern berbasis **Android (Capacitor 6 + Native Android MediaSession Service)** dan **React + TypeScript + Tailwind CSS**, menggunakan katalog musik **YouTube** melalui modul `musicmu-scrape.js` serta **Hybrid Dual-Engine Player** (Official YouTube IFrame Player API + Direct Audio Stream).

---

## Fitur Utama

- **Home & Rekomendasi Musik**:
  - Sapaan dinamis sesuai waktu, filter suasana (*Mood Chips*), *Sorotan Utama Hari Ini*, grid *Putar Cepat*, karusel playlist/album kurasi, dan daftar *Trending*.
- **Pencarian Lagu, Artis, Album, Playlist & Video**:
  - Autocomplete *real-time* dengan *debounce* (`op=suggest`), *Top Artist Spotlight*, filter kategori, penjelajahan genre, serta **Riwayat Pencarian** lokal.
- **Pemutar Musik Hybrid (Mini Player & Expandable Full-Screen Player)**:
  - **Mini Player** melayang di atas navigasi bawah dengan bilah progres *real-time*, indikator animasi equalizer, tombol *Like*, *Play/Pause*, *Next*, dan *Queue*.
  - **Full-Screen Player** dengan 3 tab tampilan: **Sampul** (*High-Res Artwork*), **Video** (*Official YouTube IFrame* tanpa me-reload iframe saat berpindah tampilan), dan **Lirik Sinkron Real-Time** (`op=lyrics` LRC + terjemahan Bahasa Indonesia `op=translate`).
  - Kontrol lengkap: *Seek bar* interaktif, *Shuffle*, *Repeat* (`Off` / `All` / `One`), *Volume*, dan *Sleep Timer*.
- **Manajemen Antrean (Queue) & Autoplay Radio**:
  - *Putar Berikutnya*, *Tambahkan ke Antrean*, ubah urutan lagu (*Move Up/Down*), hapus item, simpan antrean menjadi playlist, serta **Autoplay Radio** otomatis (`op=radio`).
- **Pustaka Pribadi (Library)**:
  - **Lagu Disukai (Favorites)**, **Baru Diputar (Recently Played)** beserta hitungan putar, **Manajemen Playlist Pribadi** (buat, ubah judul/deskripsi, urutkan lagu, hapus), serta koleksi artis/playlist YouTube tersimpan.
- **Pemutaran Latar Belakang Penuh (Background Playback), Lock Screen, Notifikasi & Audio Focus**:
  - **Android Native Foreground ExoPlayer (`ZenPlaybackService.java` + `androidx.media3`)**: Memutar stream audio langsung di dalam *Foreground Service* native Android (`FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK`) dengan `WakeMode.NETWORK` (`PARTIAL_WAKE_LOCK` + `WifiLock`), perpindahan antrean otomatis (*auto-advance*) saat layar mati, perpanjangan **Autoplay Radio** native di latar belakang, *Sleep Timer* native, serta proteksi optimasi baterai Android.
  - **Hand-Off Otomatis Video ke Background Audio & `ZenBackgroundWebView`**: Beralih mulus pada detik yang sama dari tampilan Video ke mesin audio latar belakang saat aplikasi diminimalkan atau layar dikunci, didukung kontrol penuh di *Lock Screen* & panel notifikasi (`MediaSessionCompat` + Web `navigator.mediaSession`).
- **Musik Offline (Download & Putar Tanpa Internet)**:
  - Tombol **Download** di setiap daftar lagu untuk menyimpan audio ke penyimpanan perangkat.
  - **Pemutaran offline otomatis**: lagu yang sudah di-download diputar dari file lokal via ExoPlayer, tanpa perlu koneksi internet.
  - Halaman **Unduhan** di Pustaka untuk melihat semua lagu offline, dengan total ukuran penyimpanan.
  - Status download real-time (men-download / selesai / gagal), bisa dibatalkan atau dihapus.
- **Pemulihan Status Pemutaran (Restore Playback State)**:
  - Menyimpan lagu aktif, daftar antrean, posisi detik terakhir, *shuffle*, *repeat*, dan volume secara lokal sehingga siap dilanjutkan kapan saja.

---

## Arsitektur Direktori

```text
Zen-Music/
├── musicmu-scrape.js                 # Modul scraper katalog YouTube asli (dipertahankan utuh)
├── server/
│   ├── apiRouter.cjs                 # Express router membungkus musicmu-scrape.js + LRU cache + circuit breaker
│   └── index.cjs                     # Production HTTP server untuk web & proxy API
├── src/
│   ├── core/                         # Tipe domain, formatter durasi/thumbnail, parser lirik LRC O(log n)
│   ├── data/
│   │   ├── api/                      # Multi-tier Musicmu client, normalizer JSON, & katalog fallback terverifikasi
│   │   ├── cache/                    # Memory-bounded LRU + TTL cache & request deduplication
│   │   ├── repositories/             # CatalogRepository (abstraksi akses data & caching)
│   │   └── storage/                  # LocalPersistence (favorit, playlist, riwayat, snapshot player, backup JSON)
│   ├── plugins/                      # Bridge TypeScript Capacitor ke plugin Android ZenMedia
│   ├── services/player/              # HybridPlayerEngine singleton (YouTube IFrame + HTML5 Audio + MediaSession)
│   ├── store/                        # Store reaktif granular berbasis useSyncExternalStore
│   ├── components/                   # Komponen UI reusable (ArtworkImage, TrackRow, CatalogCard, BottomNavBar)
│   └── features/                     # Modul halaman: home, search, library, catalog, player, profile
├── android/                          # Project Android Studio lengkap (@capacitor/android + ZenPlaybackService)
├── tests/                            # Unit & integration test suite (Vitest + Testing Library)
├── .github/workflows/android-apk.yml # GitHub Actions CI untuk kompilasi APK Android otomatis
└── docs/IMPLEMENTATION_REPORT.md     # Laporan audit & dokumentasi teknis lengkap
```

---

## Cara Menjalankan & Build

### 1. Instalasi Dependency
```bash
npm install
```

### 2. Menjalankan Mode Pengembangan (Web + API Scraper)
```bash
npm run dev
```

### 3. Menjalankan Unit & Integration Test
```bash
npm test
```

### 4. Build Production & Sinkronisasi ke Project Android
```bash
npm run build:android
```

### 5. Build APK Android (Android Studio / Gradle CLI)
Buka folder `android/` di **Android Studio**, atau jalankan melalui terminal dengan JDK 17 + Android SDK (API 34):
```bash
cd android
./gradlew assembleDebug
```
File APK hasil build akan tersedia di `android/app/build/outputs/apk/debug/app-debug.apk` (juga otomatis dibangun pada setiap *push* melalui GitHub Actions `.github/workflows/android-apk.yml`).

---

## Kredit & Kepatuhan Platform

- **Branding & Aplikasi**: Zen-Music (`com.zenmusic.app`)
- **Modul Katalog**: `musicmu-scrape.js` (Creator: `IzzXd` — header atribusi dipertahankan utuh)
- **Pemutaran Media**: Mendukung **YouTube IFrame Player API** resmi sesuai ketentuan platform serta mode **Hybrid** sesuai dukungan perangkat.
