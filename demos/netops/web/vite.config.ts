import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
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
const isHttpBackendMode = process.env.VITE_RUNTIME_MODE === 'http';

const httpApiProxy = isHttpBackendMode
  ? {
      '/api': {
        target: 'http://127.0.0.1:19201',
        changeOrigin: true,
      },
    }
  : undefined;

export default defineConfig({
  base: './',
  plugins: [react()],
  optimizeDeps: {
    exclude: ['@electric-sql/pglite'],
  },
  server: {
    host: '0.0.0.0',
    port: 19200,
    strictPort: true,
    allowedHosts: true,
    fs: {
      allow: [demoRoot, ...sharedPackages],
    },
    ...(httpApiProxy ? { proxy: httpApiProxy } : {}),
  },
  preview: {
    host: '0.0.0.0',
    port: 19200,
    strictPort: true,
    allowedHosts: true,
    ...(httpApiProxy ? { proxy: httpApiProxy } : {}),
  },
  build: {
    chunkSizeWarningLimit: 1200,
  },
});
