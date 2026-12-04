import { rmSync } from 'node:fs';
import { defineConfig } from 'vite';

// COOP/COEP headers enable multi-threaded WASM for the optional Whisper layer.
export default defineConfig({
  // GitHub Pages serves the site under /dead-air/. Local dev and deploy/ stay at '/'.
  base: process.env.DEAD_AIR_BASE ?? '/',
  server: {
    port: 5173,
    strictPort: true,
    host: '127.0.0.1',
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
  plugins: [
    {
      // Dev-only listening pages (public/spike) must never ship in the public bundle (security review H2).
      name: 'strip-dev-pages',
      apply: 'build',
      closeBundle() {
        rmSync('dist/spike', { recursive: true, force: true });
      },
    },
  ],
});
