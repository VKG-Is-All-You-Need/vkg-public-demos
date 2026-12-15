import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const webDir = path.dirname(fileURLToPath(import.meta.url));
const demoRoot = path.resolve(webDir, '..');
const repoRoot = path.resolve(demoRoot, '../..');
const sharedPackages = [
  path.resolve(repoRoot, 'packages/vkg-3d-layers'),
  path.resolve(repoRoot, 'packages/vkg-browser-runtime'),
  path.resolve(repoRoot, 'packages/vkg-i18n'),
  path.resolve(repoRoot, 'node_modules'),
];

export default defineConfig({
  base: './',
  optimizeDeps: {
    exclude: ['@electric-sql/pglite'],
  },
  server: {
    host: '0.0.0.0',
    port: 19500,
    strictPort: true,
    allowedHosts: true,
    fs: {
      allow: [demoRoot, ...sharedPackages],
    },
  },
  preview: {
    host: '0.0.0.0',
    port: 19500,
    strictPort: true,
    allowedHosts: true,
  },
  build: {
    chunkSizeWarningLimit: 900,
  },
});
