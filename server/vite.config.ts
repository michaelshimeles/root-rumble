import { defineConfig } from 'vite';
/** Packs the server and everything it needs into dist-server/server.mjs, for plain node. */
export default defineConfig({
  publicDir: false, ssr: { noExternal: true, external: ['bufferutil', 'utf-8-validate'] },
  build: { ssr: 'server/index.ts', outDir: 'dist-server', emptyOutDir: true, target: 'node22', minify: false, rolldownOptions: { output: { entryFileNames: 'server.mjs', codeSplitting: false } } },
});
