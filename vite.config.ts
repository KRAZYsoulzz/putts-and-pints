import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

/** Start the two fonts that paint the first screen before the CSS is parsed. */
function preloadCriticalFonts(): Plugin {
  return {
    name: 'preload-critical-fonts',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const bundle = ctx.bundle
        if (!bundle) return html
        const files = Object.values(bundle)
          .map(item => ('fileName' in item ? item.fileName : ''))
          .filter(file => /(?:inter-latin-wght-normal|barlow-condensed-latin-700-normal)/.test(file) && file.endsWith('.woff2') && !file.includes('ext'))
        if (files.length === 0) return html
        const links = files
          .map(file => `<link rel="preload" href="/${file}" as="font" type="font/woff2" crossorigin>`)
          .join('\n    ')
        return html.replace('</head>', `    ${links}\n  </head>`)
      },
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    preloadCriticalFonts(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [
        'favicon.svg',
        'icons.svg',
        'logo.webp',
        'favicon-64.png',
        'apple-touch-icon.png',
        'icon-192.png',
        'icon-512.png',
        'icon-maskable-512.png',
      ],
      devOptions: {
        enabled: true,
      },
      workbox: {
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/robots\.txt$/],
        globPatterns: ['**/*.{js,css,html,svg,ico,woff2,webp}'],
        cleanupOutdatedCaches: true,
      },
      manifest: {
        id: '/',
        name: 'Putts & Pints | Tournament Manager',
        short_name: 'Putts & Pints',
        description: 'Putts and Pints Tournament Manager and Season Standings',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#0B1220',
        theme_color: '#0B1220',
        categories: ['sports', 'games'],
        icons: [
          {
            src: '/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
    }),
  ],
})
