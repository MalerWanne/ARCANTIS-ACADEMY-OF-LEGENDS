/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { publicDiscoveriesPlugin } from './build/publicContent.ts';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));
/** Build-Version für Fehlerseite und Fehlerprotokoll (nur die Versionsnummer, nicht die ganze package.json). */
const BUILD = (JSON.parse(readFileSync(r('../package.json'), 'utf8')) as { version: string }).version;

export default defineConfig({
  root: r('.'),
  publicDir: r('./public'),
  base: '/',
  define: { __ARCANTIS_BUILD__: JSON.stringify(BUILD) },
  // Entdeckungen ohne Lesetexte (die liefert nur der Server), siehe build/publicContent.ts.
  plugins: [react(), publicDiscoveriesPlugin(r('../content/discoveries.json'))],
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
      // design.html (Showcase), cards.html (Kartenübersicht) und enemies.html (Gegneranimationen) werden nur vom
      // Dev-Server ausgeliefert, nicht gebaut.
      input: { main: r('./index.html') },
    },
  },
  test: {
    root: r('..'),
    include: ['client/src/**/*.test.{ts,tsx}', 'shared/src/**/*.test.ts'],
    environment: 'jsdom',
  },
});
