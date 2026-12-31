import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { copyFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * dist/404.html = the app shell. vercel.json rewrites only the routes App.tsx knows; any other
 * path gets Vercel's 404 status with this page, and the app then shows its NotFound screen.
 */
function notFoundPage(): Plugin {
  let outDir = 'dist';
  return {
    name: 'router-404-page',
    apply: 'build',
    configResolved(c) { outDir = resolve(c.root, c.build.outDir); },
    closeBundle() { copyFileSync(resolve(outDir, 'index.html'), resolve(outDir, '404.html')); },
  };
}

export default defineConfig({
  plugins: [
    react(),
    notFoundPage(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',

      workbox: {
        // Pre-cache all build output
        globPatterns: ['**/*.{js,css,html,ico,png,jpg,jpeg,svg,webp,woff,woff2}'],

        // iOS launch screens are fetched only by iOS at install time — don't precache ~3MB of them
        globIgnores: ['**/icons/splash/**', '404.html'],

        // SPA: serve index.html for all navigation requests
        navigateFallback: 'index.html',
        // Never intercept API calls or real files (sitemap.xml, robots.txt, privacy.html)
        navigateFallbackDenylist: [/^\/api\//, /\.(xml|txt|html)$/],

        runtimeCaching: [
          {
            // Esri basemap tiles (utils/mapTiles.tsx) — rarely change, cache aggressively
            urlPattern: /^https:\/\/server\.arcgisonline\.com\/ArcGIS\/rest\/services\/World_Street_Map\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'basemap-tiles-v2',
              // Also holds tiles saved for offline trips (utils/offlineTrips.ts writes into this
              // cache by name). Workbox treats a tile older than maxAgeSeconds as a miss, so this
              // must outlast the gap between saving a trip and taking it.
              expiration: { maxEntries: 5000, maxAgeSeconds: 30 * 24 * 60 * 60 },
              // Real tiles only. The map asks with CORS, so a failure is no longer an unreadable
              // "status 0" answer that would be kept, and shown as a grey square, for 30 days.
              cacheableResponse: { statuses: [200] },
              plugins: [{
                // One entry per tile, with or without ?blankTile (the offline trips' keys have none).
                cacheKeyWillBeUsed: async ({ request }) => request.url.split('?')[0],
                // Unreadable answers kept by earlier versions: fetch the tile again.
                cachedResponseWillBeUsed: async ({ cachedResponse }) => (cachedResponse?.type === 'opaque' ? null : cachedResponse),
              }],
            },
          },
          {
            // Supabase storage images — cache 30 days, max 300 images
            urlPattern: /https:\/\/.*\.supabase\.co\/storage\/v1\/(object|render)\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'supabase-images-v1',
              expiration: { maxEntries: 300, maxAgeSeconds: 30 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },

      manifest: {
        name: 'Router — טיולים בטבע ישראל',
        short_name: 'Router',
        description: 'גלו אתרי טבע, צרו מסלולים ושתפו חוויות בטבע הישראלי',
        theme_color: '#0d9e6e',
        background_color: '#f7f3e8',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        scope: '/',
        lang: 'he',
        dir: 'rtl',
        categories: ['travel', 'navigation', 'lifestyle'],
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          // Maskable: emblem kept inside the 80% safe zone so Android's circle/squircle crop never cuts it
          { src: '/icons/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],

  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom', 'react-router-dom'],
          'vendor-query': ['@tanstack/react-query'],
          'vendor-map':   ['leaflet', 'react-leaflet'],
        },
      },
    },
  },

  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        // No rewrite — Next.js serves routes under /api/...
      },
    },
  },
});
