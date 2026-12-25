import { readdirSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/** Lists every file the app needs, so the service worker can keep them all for offline use. */
const appFiles = (): Plugin => ({
  name: 'app-files',
  apply: 'build',
  generateBundle(_, bundle) {
    const built = Object.keys(bundle).map((f) => `/${f}`);
    const photos = readdirSync('public/products')
      .filter((f) => f.endsWith('.jpg'))
      .map((f) => `/products/${f}`);
    this.emitFile({ type: 'asset', fileName: 'app-files.json', source: JSON.stringify(['/', ...built, ...photos]) });
  },
});

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), appFiles()],
  server: {
    port: 3000,
    host: true,
    // Local sync server (npm run sync:dev) for trying sync without the cloud database.
    proxy: { '/api': 'http://127.0.0.1:3001' },
  },
});
