import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { createRequire } from 'node:module';
import express from 'express';

const require = createRequire(import.meta.url);
const { createApiRouter } = require('./server/apiRouter.cjs');

function zenMusicApiPlugin() {
  return {
    name: 'zen-music-api-middleware',
    configureServer(server: { middlewares: { use: (path: string, handler: unknown) => void } }) {
      const apiApp = express();
      apiApp.disable('x-powered-by');
      apiApp.use('/', createApiRouter());
      server.middlewares.use('/api/musicmu', apiApp);
    },
  };
}

export default defineConfig(({ mode }) => {
  // Standalone single-file web build (no Spotify import).
  const isWebNoSpotify = mode === 'web-no-spotify';

  return {
    plugins: [
      react(),
      zenMusicApiPlugin(),
      // Inline all JS/CSS into a single index.html for the web version.
      ...(isWebNoSpotify ? [viteSingleFile()] : []),
    ],
    server: {
      host: '0.0.0.0',
      port: 5173,
      strictPort: true,
      allowedHosts: true,
    },
    preview: {
      host: '0.0.0.0',
      port: 5173,
      allowedHosts: true,
    },
    build: {
      target: 'es2020',
      sourcemap: false,
      // Single-file build: inline everything, no separate chunks.
      cssCodeSplit: !isWebNoSpotify,
      assetsInlineLimit: isWebNoSpotify ? 100_000_000 : 4096,
      rollupOptions: {
        output: isWebNoSpotify
          ? { inlineDynamicImports: true }
          : {
              manualChunks: {
                vendor: ['react', 'react-dom'],
                icons: ['lucide-react'],
              },
            },
      },
    },
    test: {
      environment: 'jsdom',
      globals: true,
      testTimeout: 15000,
      hookTimeout: 15000,
      include: ['tests/**/*.test.{ts,tsx}'],
    },
  };
});
