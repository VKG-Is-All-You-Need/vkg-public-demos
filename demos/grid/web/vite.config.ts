import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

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
  plugins: [react()],
  optimizeDeps: {
    exclude: ['@electric-sql/pglite'],
  },
  server: {
    host: '0.0.0.0',
    port: 19100,
    strictPort: true,
    allowedHosts: true,
    fs: {
      allow: [demoRoot, ...sharedPackages],
    },
    ...(process.env.VITE_RUNTIME_MODE === 'http'
      ? {
          proxy: {
            '/api': {
              target: 'http://127.0.0.1:19101',
              changeOrigin: true,
            },
          },
        }
      : {}),
  },
  preview: {
    host: '0.0.0.0',
    port: 19100,
    strictPort: true,
    allowedHosts: true,
  },
});
