import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { nodePolyfills } from 'vite-plugin-node-polyfills';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    nodePolyfills({
      globals: {
        Buffer: true,
        global: true,
        process: true,
      },
      include: [
        'buffer',
        'crypto',
        'events',
        'os',
        'path',
        'stream',
        'util',
        'assert',
      ],
      protocolImports: true,
    }),
  ],
  optimizeDeps: {
    include: ['telegram', 'big-integer', 'dexie', 'zustand', 'qrcode'],
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      '/tg-ws': {
        target: 'ws://localhost:3000',
        ws: true,
      },
    },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          telegram: ['telegram', 'big-integer'],
          vendor: ['react', 'react-dom', 'dexie', 'zustand', 'lucide-react', 'qrcode'],
        },
      },
    },
  },
});
