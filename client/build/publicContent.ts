// Build-Werkzeug (läuft in Vite/Vitest unter Node, nicht im Browser).
// content/discoveries.json enthält die Lesetexte der Entdeckungen. Die liefert nur der Server (POST /world/discover);
// der Client braucht Ort, Art und Titel für Funkeln und Interaktionsknopf. Dieses Plugin stellt ihm deshalb das
// virtuelle Modul `virtual:arcantis/discoveries` mit genau diesen Feldern bereit – `text` gelangt nie ins Bundle.
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

export const DISCOVERIES_MODULE = 'virtual:arcantis/discoveries';
export const DISCOVERY_PUBLIC_FIELDS = ['key', 'map', 'x', 'y', 'range', 'kind', 'title'] as const;

/** Öffentliche Teilmenge: nur die Felder aus DISCOVERY_PUBLIC_FIELDS, in dieser Reihenfolge. */
export function publicDiscoveries(raw: unknown): Record<string, unknown>[] {
  if (!Array.isArray(raw)) throw new Error('content/discoveries.json: Array erwartet');
  return raw.map((entry: unknown, i) => {
    if (typeof entry !== 'object' || entry === null) throw new Error(`content/discoveries.json[${i}]: Objekt erwartet`);
    const e = entry as Record<string, unknown>;
    return Object.fromEntries(DISCOVERY_PUBLIC_FIELDS.map((f) => [f, e[f]]));
  });
}

export function publicDiscoveriesPlugin(file: string): Plugin {
  const resolved = '\0' + DISCOVERIES_MODULE;
  return {
    name: 'arcantis-public-discoveries',
    resolveId(source) {
      return source === DISCOVERIES_MODULE ? resolved : null;
    },
    load(id) {
      if (id !== resolved) return null;
      this.addWatchFile(file);
      const data = publicDiscoveries(JSON.parse(readFileSync(file, 'utf8')));
      return `export default ${JSON.stringify(data)};`;
    },
  };
}
