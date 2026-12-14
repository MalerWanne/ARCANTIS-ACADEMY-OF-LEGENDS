/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  root: r('.'),
  publicDir: r('./public'),
  base: '/',
  plugins: [react()],
  resolve: {
    alias: { '@shared': r('../shared/src'), '@content': r('../content'), '@': r('./src') },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: { '/api': 'http://127.0.0.1:8080' },
  },
  build: {
    outDir: r('../public'),
    emptyOutDir: false,
    assetsDir: 'assets',
    sourcemap: false,
    rollupOptions: {
      // design.html (Showcase) wird nur vom Dev-Server ausgeliefert, nicht gebaut.
      input: { main: r('./index.html') },
    },
  },
  test: {
    root: r('..'),
    include: ['client/src/**/*.test.{ts,tsx}', 'shared/src/**/*.test.ts'],
    environment: 'jsdom',
  },
});
