import { defineConfig } from 'vite';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import react from '@vitejs/plugin-react-swc';
import { catalogPreviewPlugin } from './scripts/catalog-preview-plugin';

const host = process.env.TAURI_DEV_HOST;
const require = createRequire(import.meta.url);
const hlsPackage = require.resolve('hls.js/package.json');

export default defineConfig({
  plugins: [react(), catalogPreviewPlugin(), {
    name: 'ruvie-hls-modules',
    apply: 'build',
    // The published ESM entry is one indivisible bundle. Use the same pinned
    // package's source and full feature set so Rollup can split media parsing.
    config: () => ({
      resolve: { alias: [{
        find: /^hls\.js$/,
        replacement: join(dirname(hlsPackage), 'src/exports-default.ts'),
      }] },
      define: {
        __VERSION__: JSON.stringify(require(hlsPackage).version),
        __IN_WORKER__: false,
        __USE_ALT_AUDIO__: true,
        __USE_CMCD__: true,
        __USE_CONTENT_STEERING__: true,
        __USE_EME_DRM__: true,
        __USE_IFRAMES__: true,
        __USE_INTERSTITIALS__: true,
        __USE_M2TS_ADVANCED_CODECS__: true,
        __USE_MEDIA_CAPABILITIES__: true,
        __USE_SUBTITLES__: true,
        __USE_VARIABLE_SUBSTITUTION__: true,
      },
    }),
  }],
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
    host: host || '127.0.0.1',
    hmr: host
      ? {
          protocol: 'ws',
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ['**/src-tauri/**', '**/crates/**', '**/.toolchains/**', '**/target/**', '**/output/**', '**/dist/**'],
    },
  },
  envPrefix: ['VITE_', 'TAURI_ENV_'],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (/\/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler)\//.test(id)) return 'react';
          if (id.includes('/node_modules/lucide-react/')) return 'icons';
          if (/\/node_modules\/hls\.js\/src\/(demux|remux|crypt)\//.test(id)) return 'hls-media';
        },
      },
    },
    target: process.env.TAURI_ENV_PLATFORM === 'windows' ? 'chrome105' : 'safari13',
    minify: !process.env.TAURI_ENV_DEBUG ? 'esbuild' : false,
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
  },
});
