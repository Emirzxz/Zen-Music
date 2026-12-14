import React, { useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  Activity,
  BatteryCharging,
  CheckCircle2,
  Database,
  Download,
  Headphones,
  Info,
  Moon,
  PlayCircle,
  Radio,
  ShieldCheck,
  Sliders,
  Trash2,
  Upload,
} from 'lucide-react';
import { getLastDetectedSource } from '../../data/api/musicmuClient';
import { catalogRepository } from '../../data/repositories/catalogRepository';
import { localPersistence } from '../../data/storage/localPersistence';
import { zenMediaBridge } from '../../plugins/zenMediaPlugin';
import { libraryActions, useLibraryStore } from '../../store/libraryStore';
import { navigationActions } from '../../store/navigationStore';
import { playerActions, usePlayerStore } from '../../store/playerStore';

const SOURCE_LABELS: Record<string, string> = {
  capacitor_native: 'Android Native HTTP (Musicmu YouTube API)',
  musicmu_server: 'Node Scraper Server (musicmu-scrape.js)',
  musicmu_direct: 'Direct Musicmu YouTube Endpoint',
  resilient_catalog: 'Verified YouTube Catalog (Fallback Aktif)',
};

export const ProfileSettingsPage: React.FC = () => {
  const likedCount = useLibraryStore((s) => s.likedSongs.length);
  const playlistCount = useLibraryStore((s) => s.userPlaylists.length);
  const recentTracks = useLibraryStore((s) => s.recentTracks);
  const settings = useLibraryStore((s) => s.settings);

  const activeEngine = usePlayerStore((s) => s.activeEngine);
  const sleepTimerTargetMs = usePlayerStore((s) => s.sleepTimerTargetMs);
  const sleepAtEndOfTrack = usePlayerStore((s) => s.sleepAtEndOfTrack);

  const [confirmReset, setConfirmReset] = useState(false);
  const [cacheVersion, setCacheVersion] = useState(0);
  const [batteryUnrestricted, setBatteryUnrestricted] = useState<boolean | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      void zenMediaBridge.getBatteryOptimizationStatus().then(setBatteryUnrestricted);
    }
  }, []);

  const totalPlays = recentTracks.reduce((acc, r) => acc + r.playCount, 0);
  const cacheStats = catalogRepository.getCacheStats();
  const totalCacheEntries = Object.values(cacheStats).reduce((a, b) => a + b, 0);
  void cacheVersion;

  const handleExportBackup = () => {
    const json = localPersistence.exportLibraryBackup();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `zen-music-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    navigationActions.showToast('Backup pustaka berhasil diunduh');
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const ok = localPersistence.importLibraryBackup(String(reader.result || ''));
      if (ok) {
        libraryActions.reloadFromStorage();
        navigationActions.showToast('Pustaka berhasil dipulihkan dari backup');
      } else {
        navigationActions.showToast('File backup tidak valid');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-6 pb-10">
      {/* Profile Header */}
      <header className="pt-3 space-y-4">
        <div className="flex items-center gap-4 p-5 rounded-3xl bg-gradient-to-br from-[#1C0B12] via-obsidian-800 to-obsidian-900 border border-white/[0.08] shadow-glass">
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-crimson-500 to-crimson-900 flex items-center justify-center text-white shadow-crimson shrink-0">
            <Headphones className="w-8 h-8" />
          </div>
          <div className="flex-1 min-w-0">
            <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-widest text-crimson-400">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Zen-Music Listener
            </span>
            <h1 className="text-xl font-extrabold text-white truncate">Profil & Pengaturan</h1>
            <p className="text-xs text-zinc-400 mt-0.5">
              {Capacitor.isNativePlatform()
                ? 'Aplikasi Android Native (Capacitor)'
                : 'Mode Web & Pratinjau Interaktif'}
            </p>
          </div>
        </div>

        {/* Listening Metrics */}
        <div className="grid grid-cols-3 gap-2.5">
          <div className="p-3.5 rounded-2xl bg-obsidian-800/75 border border-white/[0.06] text-center">
            <p className="text-xl font-extrabold font-mono text-white">{likedCount}</p>
            <p className="text-[11px] text-zinc-400 mt-0.5">Disukai</p>
          </div>
          <div className="p-3.5 rounded-2xl bg-obsidian-800/75 border border-white/[0.06] text-center">
            <p className="text-xl font-extrabold font-mono text-white">{playlistCount}</p>
            <p className="text-[11px] text-zinc-400 mt-0.5">Playlist</p>
          </div>
          <div className="p-3.5 rounded-2xl bg-obsidian-800/75 border border-white/[0.06] text-center">
            <p className="text-xl font-extrabold font-mono text-crimson-400">{totalPlays}</p>
            <p className="text-[11px] text-zinc-400 mt-0.5">Total Putar</p>
          </div>
        </div>
      </header>

      {/* Playback Engine Selection */}
      <section className="rounded-3xl bg-obsidian-800/65 border border-white/[0.07] p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Sliders className="w-4 h-4 text-crimson-400" />
          <h2 className="text-base font-bold text-white">Mesin Pemutar & Integrasi YouTube</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => {
              libraryActions.updateSettings({ playbackEngine: 'hybrid' });
              navigationActions.showToast('Mesin pemutar diatur ke Hybrid');
            }}
            className={`p-4 rounded-2xl border text-left transition-all ${
              settings.playbackEngine === 'hybrid'
                ? 'bg-crimson-600/15 border-crimson-500/50'
                : 'bg-obsidian-900/60 border-white/[0.06] hover:border-white/15'
            }`}
          >
            <div className="flex items-center justify-between mb-1">
              <span className="text-sm font-bold text-white">Hybrid Audio + YouTube</span>
              {settings.playbackEngine === 'hybrid' && (
                <span className="w-2.5 h-2.5 rounded-full bg-crimson-500" />
              )}
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Menggunakan stream audio langsung bila tersedia untuk background playback hemat daya, dengan fallback otomatis ke YouTube IFrame resmi.
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              libraryActions.updateSettings({ playbackEngine: 'youtube_official' });
              navigationActions.showToast('Mesin pemutar diatur ke YouTube IFrame Resmi');
            }}
            className={`p-4 rounded-2xl border text-left transition-all ${
              settings.playbackEngine === 'youtube_official'
                ? 'bg-crimson-600/15 border-crimson-500/50'
                : 'bg-obsidian-900/60 border-white/[0.06] hover:border-white/15'
            }`}
          >
            <div className="flex items-center justify-between mb-1">
              <span className="text-sm font-bold text-white">YouTube IFrame Resmi</span>
              {settings.playbackEngine === 'youtube_official' && (
                <span className="w-2.5 h-2.5 rounded-full bg-crimson-500" />
              )}
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Selalu memutar melalui pemutar tersemat resmi YouTube sesuai ketentuan platform standar.
            </p>
          </button>
        </div>

        {/* Toggles */}
        <div className="divide-y divide-white/[0.06] pt-1">
          <SettingToggleRow
            icon={<PlayCircle className="w-4 h-4 text-crimson-400" />}
            title="Pemutaran Latar Belakang & Layar Mati"
            description="Lagu tetap berputar tanpa henti saat berpindah aplikasi, kembali ke Home, atau layar terkunci."
            checked={settings.backgroundPlayback}
            onChange={(v) => {
              libraryActions.updateSettings({ backgroundPlayback: v });
              navigationActions.showToast(
                v
                  ? 'Pemutaran latar belakang diaktifkan'
                  : 'Pemutaran latar belakang dinonaktifkan'
              );
            }}
          />
          {Capacitor.isNativePlatform() && (
            <div className="flex items-center justify-between gap-4 py-3.5">
              <div className="flex items-start gap-3 min-w-0">
                <div className="mt-0.5 shrink-0">
                  <BatteryCharging className="w-4 h-4 text-crimson-400" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-zinc-100">
                    Proteksi Anti-Henti Baterai (Android)
                  </p>
                  <p className="text-xs text-zinc-400 leading-relaxed mt-0.5">
                    {batteryUnrestricted
                      ? 'Aktif — sistem Android mengizinkan musik terus berjalan saat layar mati lama.'
                      : 'Izinkan berjalan tanpa batas agar sistem penghemat baterai tidak menghentikan musik.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  const granted = await zenMediaBridge.requestIgnoreBatteryOptimizations();
                  setBatteryUnrestricted(granted);
                  if (granted) {
                    navigationActions.showToast('Proteksi pemutaran latar belakang aktif');
                  }
                }}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 transition-colors ${
                  batteryUnrestricted
                    ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-300'
                    : 'bg-crimson-600 hover:bg-crimson-500 text-white'
                }`}
              >
                {batteryUnrestricted ? 'Aktif' : 'Izinkan'}
              </button>
            </div>
          )}
          <SettingToggleRow
            icon={<Radio className="w-4 h-4 text-crimson-400" />}
            title="Autoplay Radio Otomatis"
            description="Tambahkan rekomendasi lagu serupa saat antrean hampir habis."
            checked={settings.autoplayRadio}
            onChange={(v) => libraryActions.updateSettings({ autoplayRadio: v })}
          />
          <SettingToggleRow
            icon={<ShieldCheck className="w-4 h-4 text-crimson-400" />}
            title="Audio Focus Ducking (Android)"
            description="Kecilkan volume sementara saat notifikasi masuk, lalu pulihkan otomatis."
            checked={settings.audioFocusDucking}
            onChange={(v) => libraryActions.updateSettings({ audioFocusDucking: v })}
          />
          <SettingToggleRow
            icon={<Headphones className="w-4 h-4 text-crimson-400" />}
            title="Jeda Saat Headset Terlepas"
            description="Hentikan musik seketika ketika earphone kabel atau Bluetooth terputus."
            checked={settings.pauseOnHeadsetDisconnect}
            onChange={(v) => libraryActions.updateSettings({ pauseOnHeadsetDisconnect: v })}
          />
        </div>
      </section>

      {/* Sleep Timer */}
      <section className="rounded-3xl bg-obsidian-800/65 border border-white/[0.07] p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Moon className="w-4 h-4 text-crimson-400" />
            <h2 className="text-base font-bold text-white">Pengatur Waktu Tidur (Sleep Timer)</h2>
          </div>
          {(sleepTimerTargetMs || sleepAtEndOfTrack) && (
            <span className="text-xs font-semibold text-crimson-400">
              {sleepAtEndOfTrack
                ? 'Berhenti di akhir lagu'
                : `${Math.max(1, Math.ceil((sleepTimerTargetMs! - Date.now()) / 60000))} mnt tersisa`}
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {[
            { label: 'Mati', val: null as null },
            { label: '15 Menit', val: 15 },
            { label: '30 Menit', val: 30 },
            { label: '45 Menit', val: 45 },
            { label: '60 Menit', val: 60 },
            { label: 'Akhir Lagu', val: 'end_of_track' as const },
          ].map((opt) => (
            <button
              key={opt.label}
              type="button"
              onClick={() => playerActions.setSleepTimer(opt.val)}
              className="px-3.5 py-2 rounded-xl bg-obsidian-900 hover:bg-obsidian-700 border border-white/[0.08] text-xs font-semibold text-zinc-200 transition-colors"
            >
              {opt.label}
            </button>
          ))}
        </div>
      </section>

      {/* Data, Cache & Backup */}
      <section className="rounded-3xl bg-obsidian-800/65 border border-white/[0.07] p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Database className="w-4 h-4 text-crimson-400" />
          <h2 className="text-base font-bold text-white">Penyimpanan, Cache & Cadangan</h2>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => {
              catalogRepository.clearAllCaches();
              setCacheVersion((v) => v + 1);
              navigationActions.showToast('Cache katalog berhasil dibersihkan');
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-obsidian-900 hover:bg-obsidian-700 border border-white/10 text-xs font-semibold text-zinc-200"
          >
            <Trash2 className="w-3.5 h-3.5 text-crimson-400" />
            Bersihkan Cache API ({totalCacheEntries} item)
          </button>

          <button
            type="button"
            onClick={handleExportBackup}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-obsidian-900 hover:bg-obsidian-700 border border-white/10 text-xs font-semibold text-zinc-200"
          >
            <Download className="w-3.5 h-3.5 text-crimson-400" />
            Ekspor Backup JSON
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-obsidian-900 hover:bg-obsidian-700 border border-white/10 text-xs font-semibold text-zinc-200"
          >
            <Upload className="w-3.5 h-3.5 text-crimson-400" />
            Impor Backup JSON
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            onChange={handleImportFile}
            className="hidden"
          />
        </div>

        <div className="pt-2 border-t border-white/[0.06]">
          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="text-xs font-semibold text-crimson-400 hover:text-crimson-300"
            >
              Reset Seluruh Data Pustaka Lokal...
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-xs text-zinc-300">
                Yakin ingin menghapus seluruh favorit, playlist, dan riwayat?
              </span>
              <button
                type="button"
                onClick={() => {
                  localPersistence.clearAllUserData();
                  libraryActions.reloadFromStorage();
                  setConfirmReset(false);
                  navigationActions.showToast('Seluruh data lokal telah direset');
                }}
                className="px-3.5 py-1.5 rounded-full bg-crimson-600 text-xs font-semibold text-white"
              >
                Ya, Hapus Semua
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="px-3 py-1.5 rounded-full bg-white/10 text-xs text-zinc-300"
              >
                Batal
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Diagnostics & About */}
      <section className="rounded-3xl bg-obsidian-800/45 border border-white/[0.06] p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-crimson-400" />
          <h2 className="text-sm font-bold text-white">Diagnostik & Informasi Platform</h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          <div className="p-3 rounded-xl bg-obsidian-900/70 border border-white/[0.05]">
            <span className="text-zinc-500 block">Sumber Katalog Aktif</span>
            <span className="text-zinc-200 font-medium mt-0.5 block">
              {SOURCE_LABELS[getLastDetectedSource()] || getLastDetectedSource()}
            </span>
          </div>
          <div className="p-3 rounded-xl bg-obsidian-900/70 border border-white/[0.05]">
            <span className="text-zinc-500 block">Stream Engine Saat Ini</span>
            <span className="text-zinc-200 font-medium mt-0.5 block">
              {activeEngine === 'native_exo'
                ? 'Android Native ExoPlayer (Foreground Service)'
                : activeEngine === 'musicmu_audio'
                  ? 'Direct Audio Stream (Background Ready)'
                  : 'YouTube IFrame Player API'}
            </span>
          </div>
          <div className="p-3 rounded-xl bg-obsidian-900/70 border border-white/[0.05]">
            <span className="text-zinc-500 block">MediaSession & Lock Screen</span>
            <span className="text-zinc-200 font-medium mt-0.5 block">
              {typeof navigator !== 'undefined' && 'mediaSession' in navigator
                ? 'Aktif (Notifikasi & Kontrol Media)'
                : 'Mode Standar'}
            </span>
          </div>
          <div className="p-3 rounded-xl bg-obsidian-900/70 border border-white/[0.05]">
            <span className="text-zinc-500 block">Versi Aplikasi</span>
            <span className="text-zinc-200 font-medium mt-0.5 block">
              Zen-Music v1.0.0 (Android / Capacitor 6)
            </span>
          </div>
        </div>
        <p className="text-[11px] text-zinc-500 flex items-start gap-1.5 pt-1 leading-relaxed">
          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-zinc-400" />
          <span>
            Zen-Music menggunakan katalog musik YouTube melalui modul integrasi{' '}
            <code className="text-zinc-300">musicmu-scrape.js</code> (kredit scraper: IzzXd) serta pemutar resmi YouTube IFrame API sesuai ketentuan platform.
          </span>
        </p>
      </section>
    </div>
  );
};

const SettingToggleRow: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}> = ({ icon, title, description, checked, onChange }) => (
  <div className="flex items-center justify-between gap-4 py-3.5">
    <div className="flex items-start gap-3 min-w-0">
      <div className="mt-0.5 shrink-0">{icon}</div>
      <div className="min-w-0">
        <p className="text-sm font-semibold text-zinc-100">{title}</p>
        <p className="text-xs text-zinc-400 leading-relaxed mt-0.5">{description}</p>
      </div>
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${
        checked ? 'bg-crimson-600' : 'bg-obsidian-600'
      }`}
    >
      <span
        className={`block w-4 h-4 rounded-full bg-white transition-transform transform ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  </div>
);
