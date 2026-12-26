// Vite-Server des E2E-Gate-Ausschnitts (M3-C Task 16, Entscheidung E3): derselbe Client wie client/vite.config.ts, aber
// auf Port 5174 mit Proxy zur Gate-API (8081, Testinhalt über paths.content, siehe e2e/fixtures/gate-config.php).
// Die Trainingsarena-Karte kommt aus demselben Testinhalt wie beim Server, damit Welt (Schild „… herausfordern“) und
// Server denselben Spawn kennen. Nur für Playwright; nie gebaut, nie ausgeliefert.
import { defineConfig, mergeConfig, type Plugin } from 'vite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import base from '../client/vite.config.ts';

const GATE_CONTENT = fileURLToPath(new URL('../backend/tests/Support/fixtures/content-gate/', import.meta.url));
const OVERRIDES = ['maps/arcantis.arena.json'];

/** Ersetzt beim Laden die Inhaltsdateien aus OVERRIDES durch ihre Fassung im Gate-Testinhalt. */
function gateContent(): Plugin {
  return {
    name: 'arcantis-gate-content',
    enforce: 'pre',
    load(id) {
      const path = id.split('?')[0]!.replace(/\\/g, '/');
      const hit = OVERRIDES.find((rel) => path.endsWith(`/content/${rel}`));
      return hit ? readFileSync(GATE_CONTENT + hit, 'utf8') : null;
    },
  };
}

export default mergeConfig(base, defineConfig({
  plugins: [gateContent()],
  cacheDir: fileURLToPath(new URL('../node_modules/.vite-gate', import.meta.url)),
  server: { host: '127.0.0.1', port: 5174, strictPort: true, proxy: { '/api': 'http://127.0.0.1:8081' } },
}));
