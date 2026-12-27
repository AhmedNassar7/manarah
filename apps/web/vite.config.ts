import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  // Repo is "manarah", served at https://<user>.github.io/manarah/ — if a
  // custom domain is added later (via apps/web/public/CNAME), switch this
  // back to "/".
  base: "/manarah/",
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      // Registered manually in main.tsx instead, so we can poll for updates
      // on an interval — see the comment there for why.
      injectRegister: false,
      includeAssets: ["favicon.svg"],
      manifest: {
        name: "Manarah",
        short_name: "Manarah",
        description:
          "Prayer times, azkar, Quran reading/audio/tafsir, radio, and Qibla — offline-first.",
        theme_color: "#1e5c55",
        background_color: "#f1e9d8",
        display: "standalone",
        start_url: "/manarah/",
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
        ],
      },
      workbox: {
        // The notification "Snooze" button and click-to-open (public/notification-sw.js).
        importScripts: ["notification-sw.js"],
        // App shell + bundled assets are precached; Quran text/audio caching
        // strategies are added once the quran-data fetch layer exists.
        globPatterns: ["**/*.{js,css,html,svg,png,ico}"],
        runtimeCaching: [
          {
            // The adhan recording, fetched once it is switched on (adhan-player.ts) so it
            // also plays offline. Audio is asked for in ranges, which are cut from the cached file.
            urlPattern: /\/adhan-audio\/[^/]+\.mp3$/,
            handler: "CacheFirst",
            options: {
              cacheName: "adhan",
              rangeRequests: true,
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Tafsir is fetched per verse from Quran.com at runtime (far too
            // large to precache). A tafsir text never changes once published,
            // so cache-first: anything read once is instant and works offline.
            urlPattern: /^https:\/\/api\.quran\.com\/api\/v4\/tafsirs\//,
            handler: "CacheFirst",
            options: {
              cacheName: "tafsir",
              expiration: { maxEntries: 1000, maxAgeSeconds: 60 * 60 * 24 * 90 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Hadith books (one ~20–340 KB JSON per book and language) from the
            // hadith-api CDN/GitHub mirror. Published texts don't change, so
            // cache-first: a book read once opens instantly and works offline.
            urlPattern: /^https:\/\/(cdn\.jsdelivr\.net\/gh|raw\.githubusercontent\.com)\/fawazahmed0\/hadith-api/,
            handler: "CacheFirst",
            options: {
              cacheName: "hadith",
              expiration: { maxEntries: 400, maxAgeSeconds: 60 * 60 * 24 * 90 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Word-by-word meanings, per verse from Quran.com — same reasoning.
            urlPattern: /^https:\/\/api\.quran\.com\/api\/v4\/verses\/by_key\//,
            handler: "CacheFirst",
            options: {
              cacheName: "word-by-word",
              expiration: { maxEntries: 1000, maxAgeSeconds: 60 * 60 * 24 * 90 },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
      },
    }),
  ],
});
