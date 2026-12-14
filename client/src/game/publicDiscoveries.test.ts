import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DISCOVERIES } from './content';
import {
  DISCOVERIES_MODULE, DISCOVERY_PUBLIC_FIELDS, publicDiscoveries, publicDiscoveriesPlugin,
} from '../../build/publicContent';

// Vitest läuft mit root = Repo-Wurzel (client/vite.config.ts → test.root).
const ROOT = process.cwd();
const CONTENT_FILE = join(ROOT, 'content/discoveries.json');
const RAW = JSON.parse(readFileSync(CONTENT_FILE, 'utf8')) as { key: string; text: string }[];

/** Modulquelltext, den das Vite-Plugin für den Client erzeugt (so landet er im Bundle). */
function pluginOutput(): string {
  const plugin = publicDiscoveriesPlugin(CONTENT_FILE);
  const ctx = { addWatchFile: () => undefined };
  const resolveId = plugin.resolveId as (this: unknown, id: string) => string | null;
  const load = plugin.load as (this: unknown, id: string) => string | null;
  const id = resolveId.call(ctx, DISCOVERIES_MODULE);
  expect(id).toBeTruthy();
  const code = load.call(ctx, id!);
  expect(typeof code).toBe('string');
  return code!;
}

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return sources(p);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [p] : [];
  });
}

describe('Entdeckungen im Client-Bundle: nur Ort und Titel, nie der Text', () => {
  it('der Inhalt hat Texte (Server liest sie aus content/discoveries.json)', () => {
    expect(RAW.length).toBeGreaterThan(0);
    for (const d of RAW) {
      expect(d.text.trim().length, d.key).toBeGreaterThan(80);
      // Typografie laut Story-Bibel: deutsche Anführungszeichen, keine geraden.
      expect(d.text, d.key).not.toMatch(/"/);
    }
  });

  it('publicDiscoveries behält genau key, map, x, y, range, kind, title', () => {
    const pub = publicDiscoveries(RAW);
    expect(pub).toHaveLength(RAW.length);
    for (const d of pub) expect(Object.keys(d).sort()).toEqual([...DISCOVERY_PUBLIC_FIELDS].sort());
    expect(() => publicDiscoveries({})).toThrow();
  });

  it('das erzeugte Modul enthält kein Feld text und keinen der Texte', () => {
    const code = pluginOutput();
    expect(code).not.toMatch(/"text"\s*:/);
    for (const d of RAW) expect(code.includes(d.text.slice(0, 40)), d.key).toBe(false);
    for (const d of RAW) expect(code.includes(JSON.stringify(d.key)), d.key).toBe(true);
  });

  it('die vom Client geladenen Entdeckungen haben kein Feld text', () => {
    expect(DISCOVERIES).toHaveLength(RAW.length);
    for (const d of DISCOVERIES) {
      expect(d, d.key).not.toHaveProperty('text');
      expect(Object.keys(d).sort(), d.key).toEqual([...DISCOVERY_PUBLIC_FIELDS].sort());
    }
  });

  it('kein Clientmodul importiert content/discoveries.json direkt', () => {
    for (const file of sources(join(ROOT, 'client/src'))) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/['"`][^'"`\n]*discoveries\.json/);
    }
  });
});
