import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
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

export default defineConfig({
  plugins: [react(), zenMusicApiPlugin()],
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
    rollupOptions: {
      output: {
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
});
