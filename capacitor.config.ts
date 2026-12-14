import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.zenmusic.app',
  appName: 'Zen-Music',
  webDir: 'dist',
  backgroundColor: '#070709',
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
    backgroundColor: '#070709',
  },
  plugins: {
    CapacitorHttp: {
      enabled: true,
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#070709',
      overlaysWebView: false,
    },
  },
};

export default config;
