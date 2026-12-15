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
const IS_HTTP_MODE = process.env.VITE_RUNTIME_MODE === 'http';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    {
      name: 'static-preview-block-api',
      configurePreviewServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.url && req.url.startsWith('/api/')) {
            res.statusCode = 404;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ detail: 'Static zero-backend preview: /api/ is disabled (404).' }));
            return;
          }
          next();
        });
      },
    },
  ],
  optimizeDeps: {
    exclude: ['@electric-sql/pglite'],
  },
  server: {
    host: '0.0.0.0',
    port: 19400,
    strictPort: true,
    allowedHosts: true,
    fs: {
      allow: [demoRoot, ...sharedPackages],
    },
    ...(IS_HTTP_MODE
      ? {
          proxy: {
            '/api': {
              target: 'http://127.0.0.1:19401',
              changeOrigin: true,
            },
          },
        }
      : {}),
  },
  preview: {
    host: '0.0.0.0',
    port: 19400,
    strictPort: true,
    allowedHosts: true,
  },
});
