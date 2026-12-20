import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Dev server (npm run dev) proxies API calls to the local Node server; production build is served by the Node server itself.
export default defineConfig({
  plugins: [react()],
  server: { host: '127.0.0.1', port: 5173, proxy: { '/api': 'http://127.0.0.1:4310' } },
  build: { outDir: 'dist', emptyOutDir: true, sourcemap: false },
});
