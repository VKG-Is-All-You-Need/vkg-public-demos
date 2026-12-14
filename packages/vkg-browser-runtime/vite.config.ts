import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: true,
    lib: {
      entry: 'src/index.ts',
      formats: ['es'],
      fileName: () => 'vkg-browser-runtime.js',
    },
    rollupOptions: {
      external: [/^@electric-sql\/pglite(\/.*)?$/],
    },
  },
});
