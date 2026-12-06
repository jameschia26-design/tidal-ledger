import { defineConfig } from 'vite';

// Two deliberate chunks keep every file under the default warning limit:
// the React runtime, and the synthetic demo dataset.
export default defineConfig(({ command }) => ({
  // Local dev serves public/ for the opt-in seed. Every build excludes it so an
  // ignored private seed can never ship; approved assets come from src/.
  publicDir: command === 'serve' ? 'public' : false,
  build: {
    // Single-page app; the app chunk is intentionally one file and gzips to about 110 kB.
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (id.includes('node_modules')) return 'react';
          // The synthetic demo dataset is the biggest single module; keep it out of the app chunk.
          if (id.includes('/src/demo.ts')) return 'demo';
          return undefined;
        },
      },
    },
  },
}));
