/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// `--mode demo`: self-contained preview build (no service worker, relative paths, simulators auto-connected).
export default defineConfig(({ mode }) => ({
  base: mode === 'demo' ? './' : '/',
  build: mode === 'demo' ? { outDir: 'dist-demo', assetsInlineLimit: 100_000_000 } : undefined,
  plugins: [
    react(),
    mode !== 'demo' &&
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg', 'apple-touch-icon.png'],
        // App shell is precached; navigations fall back to index.html. No runtime caching, so
        // /api and the Strava worker origin always go to the network.
        workbox: {
          navigateFallback: 'index.html',
          navigateFallbackDenylist: [/^\/api\//],
          runtimeCaching: [],
        },
        manifest: {
          name: 'Zwoft',
          short_name: 'Zwoft',
          description:
            'Indoor cycling with a smart trainer: free rides, structured workouts, Strava upload.',
          start_url: '/#/ride',
          scope: '/',
          display: 'standalone',
          orientation: 'any',
          theme_color: '#0b0d10',
          background_color: '#0b0d10',
          icons: [
            { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            {
              src: 'icon-maskable-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
      }),
  ],
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
}));
