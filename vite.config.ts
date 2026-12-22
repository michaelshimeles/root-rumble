import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  server: { host: true, proxy: { '/ws': { target: 'ws://localhost:5192', ws: true } } },
  preview: { proxy: { '/ws': { target: 'ws://localhost:5192', ws: true } } },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
});
