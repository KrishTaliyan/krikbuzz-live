import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Writes /sw.js from src/serviceWorker.js with the files this build needs offline: the app's
// JavaScript and CSS, the fonts an English page uses, the icons and the page itself. The version is
// a hash of that list, so every deploy that changes a file installs a new service worker.
function serviceWorker() {
  const OFFLINE_FONT = /assets\/(inter-latin-wght|barlow-condensed-latin-(600|700))-normal-[\w-]+\.woff2$/;
  return {
    name: 'krikbuzz-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const built = Object.keys(bundle).filter((name) => /^assets\/.+\.(js|css)$/.test(name) || OFFLINE_FONT.test(name));
      const precache = ['/', '/favicon.svg', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', ...built.map((name) => `/${name}`)];
      const version = createHash('sha256').update(precache.join('\n')).digest('hex').slice(0, 12);
      const source = readFileSync(new URL('./src/serviceWorker.js', import.meta.url), 'utf8')
        .replace('self.__PRECACHE__', JSON.stringify(precache))
        .replace('__VERSION__', version);
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), serviceWorker()],
  server: {
    port: 5173,
    // In development the browser talks only to Vite (port 5173). Vite forwards API and
    // WebSocket traffic to the Express server, so no CORS setup is needed locally.
    proxy: {
      '/api': 'http://localhost:4000',
      '/ws': { target: 'ws://localhost:4000', ws: true },
    },
  },
});
