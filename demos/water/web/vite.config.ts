import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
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
const DIST_DIR = path.resolve(webDir, 'dist');

/**
 * Ensures PGlite PostGIS extension bundles (`postgis.tar-*.gz` / `*.tar.gz`) are served
 * as raw `application/gzip` bytes WITHOUT `Content-Encoding: gzip`, so the browser does
 * not double-decompress them before PGlite's `DecompressionStream('gzip')` parses the tar.
 */
function rawGzipArchivePlugin(): Plugin {
  return {
    name: 'vkg-water-raw-gzip-archive',
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        const rawUrl = (req.url ?? '').split('?')[0];
        if (!rawUrl.endsWith('.gz')) {
          next();
          return;
        }
        const relPath = decodeURIComponent(rawUrl).replace(/^\/+/, '');
        const resolved = path.resolve(DIST_DIR, relPath);
        if (!resolved.startsWith(DIST_DIR + path.sep) || !fs.existsSync(resolved)) {
          next();
          return;
        }
        const stat = fs.statSync(resolved);
        if (!stat.isFile()) {
          next();
          return;
        }
        res.removeHeader('Content-Encoding');
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/gzip');
        res.setHeader('Content-Length', String(stat.size));
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        if (req.method === 'HEAD') {
          res.end();
          return;
        }
        fs.createReadStream(resolved).pipe(res);
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), rawGzipArchivePlugin()],
  optimizeDeps: {
    exclude: ['@electric-sql/pglite', '@electric-sql/pglite-postgis'],
  },
  worker: {
    format: 'es',
  },
  server: {
    host: '0.0.0.0',
    port: 19300,
    strictPort: true,
    fs: {
      allow: [demoRoot, ...sharedPackages],
    },
    ...(process.env.VITE_RUNTIME_MODE === 'http'
      ? {
          proxy: {
            '/api': {
              target: 'http://127.0.0.1:19301',
              changeOrigin: true,
            },
          },
        }
      : {}),
  },
  preview: {
    host: '0.0.0.0',
    port: 19300,
    strictPort: true,
  },
});
