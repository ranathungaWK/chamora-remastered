/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// In development the dev server proxies the two backends so the browser
// talks to one origin (no CORS, same paths as production behind a gateway).
const API = process.env.CHAMORA_API_URL ?? 'http://localhost:8000'
const COMPARE = process.env.CHAMORA_COMPARE_URL ?? 'http://localhost:8030'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: API, changeOrigin: true },
      '/compare-api': {
        target: COMPARE,
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/compare-api/, ''),
      },
    },
  },
  preview: {
    port: 4173,
    proxy: {
      '/api': { target: API, changeOrigin: true },
      '/compare-api': {
        target: COMPARE,
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/compare-api/, ''),
      },
    },
  },
  build: {
    sourcemap: false,
    // Fonts ship as files, never data: URIs, so the CSP can stay font-src 'self'.
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        manualChunks: (id) => {
          if (id.includes('node_modules')) {
            if (id.includes('react-router') || id.includes('react-dom') || id.includes('/react/') || id.includes('scheduler'))
              return 'react'
            if (id.includes('@tanstack')) return 'query'
          }
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    css: false,
  },
})
