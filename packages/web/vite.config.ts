import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@cheets/core': path.resolve(__dirname, '../core/src/index.ts')
    }
  },
  server: {
    port: Number(process.env.VITE_PORT || 5173),
    proxy: {
      '/api': {
        target: process.env.API_PROXY_TARGET || 'http://127.0.0.1:4173',
        changeOrigin: false
      },
      '/auth': {
        target: process.env.API_PROXY_TARGET || 'http://127.0.0.1:4173',
        changeOrigin: false
      },
      '/healthz': {
        target: process.env.API_PROXY_TARGET || 'http://127.0.0.1:4173',
        changeOrigin: false
      }
    }
  },
  preview: {
    host: '127.0.0.1',
    port: Number(process.env.PORT || 4173)
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true
  }
});
