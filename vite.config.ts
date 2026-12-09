import { defineConfig } from 'vite';

// Deliberate chunks: the React runtime, the synthetic demo dataset, and one chunk per
// screen loaded with React.lazy. The entry keeps only startup, auth, session and the
// save queue, so it should stay well under the warning limit.
export default defineConfig(({ command }) => ({
  // Local dev serves public/ for the opt-in seed. Every build excludes it so an
  // ignored private seed can never ship; approved assets come from src/.
  publicDir: command === 'serve' ? 'public' : false,
  build: {
    // Target: entry chunk under 250 kB raw. Lazy screens are separate chunks; the
    // warning now means a screen stopped splitting or the entry grew again.
    chunkSizeWarningLimit: 250,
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
