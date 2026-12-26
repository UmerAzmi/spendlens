import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.spendlens.offline',
  appName: 'SpendLens',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    StatusBar: {
      backgroundColor: '#0f172a',
      style: 'DARK',
      overlaysWebView: false,
    },
  },
};

export default config;
