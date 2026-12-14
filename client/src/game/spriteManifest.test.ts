import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateManifest } from './spriteManifest';

const ROOT = join(__dirname, '..', '..', '..');

const good = {
  key: 'lamp', file: 'lamp.webp', w: 64, h: 160, anchorX: 0.5, anchorY: 0.9, footprint: [1, 1],
};

describe('validateManifest', () => {
  it('akzeptiert einen gültigen Eintrag (auch als { sprites: [...] })', () => {
    expect(validateManifest([good])).toHaveLength(1);
    expect(validateManifest({ version: 1, sprites: [good] })[0]!.key).toBe('lamp');
  });

  it('lehnt fehlendes anchorY ab', () => {
    const rest: Record<string, unknown> = { ...good };
    delete rest.anchorY;
    expect(() => validateManifest([rest])).toThrow(/anchorY fehlt/);
  });

  it('lehnt w <= 0 ab', () => {
    expect(() => validateManifest([{ ...good, w: 0 }])).toThrow(/: w außerhalb/);
    expect(() => validateManifest([{ ...good, w: -4 }])).toThrow(/: w außerhalb/);
  });

  it('lehnt doppelte Schlüssel ab', () => {
    expect(() => validateManifest([good, { ...good, file: 'other.webp' }])).toThrow(/doppelt/);
  });

  it('lehnt ungültige Fußabdrücke und Animationsangaben ab', () => {
    expect(() => validateManifest([{ ...good, footprint: [0, 1] }])).toThrow(/footprint/);
    expect(() => validateManifest([{ ...good, frames: 0 }])).toThrow(/frames/);
    expect(() => validateManifest([{ ...good, file: '../geheim.webp' }])).toThrow(/file/);
    expect(() => validateManifest('kaputt')).toThrow();
  });
});

describe('client/public/world/manifest.json', () => {
  const manifest = validateManifest(JSON.parse(readFileSync(join(ROOT, 'client/public/world/manifest.json'), 'utf8')));
  const config = JSON.parse(readFileSync(join(ROOT, 'tools/assets/sprites.config.json'), 'utf8')) as {
    sprites: { key: string; tile?: string }[];
  };

  it('ist gültig und jede Datei existiert', () => {
    const files = new Set(readdirSync(join(ROOT, 'client/public/world')));
    expect(manifest.length).toBeGreaterThan(0);
    for (const s of manifest) expect(files.has(s.file), s.file).toBe(true);
  });

  it('hat für jede Blockkachel der Karten, die in sprites.config.json gelistet ist, einen Eintrag', () => {
    const tileSprites = new Map(config.sprites.filter((s) => s.tile).map((s) => [s.tile!, s.key]));
    const keys = new Set(manifest.map((s) => s.key));
    const byTile = new Map(manifest.filter((s) => s.tile).map((s) => [s.tile!, s.key]));
    const used = new Set<string>();
    for (const f of readdirSync(join(ROOT, 'content/maps')).filter((n) => n.endsWith('.json'))) {
      const map = JSON.parse(readFileSync(join(ROOT, 'content/maps', f), 'utf8')) as {
        layers: { name: string; data?: number[]; objects?: { type: string; properties?: { name: string; value: unknown }[] }[] }[];
        tilesets: { firstgid: number; tiles: { id: number; properties: { name: string; value: unknown }[] }[] }[];
      };
      const names = new Map<number, { name: string; kind: string }>();
      for (const ts of map.tilesets) for (const t of ts.tiles) {
        const p = Object.fromEntries(t.properties.map((q) => [q.name, q.value]));
        names.set(ts.firstgid + t.id, { name: String(p.name), kind: String(p.kind) });
      }
      for (const gid of map.layers.find((l) => l.name === 'blocks')!.data!) {
        const info = names.get(gid);
        if (info?.kind === 'block') used.add(info.name);
      }
      // Props (mehrfeldrige Objekte) verweisen auf einen Manifest-Schlüssel.
      for (const o of map.layers.flatMap((l) => l.objects ?? []).filter((o) => o.type === 'prop')) {
        const sprite = String(o.properties?.find((p) => p.name === 'sprite')?.value ?? '');
        expect(keys.has(sprite), `prop-Sprite ${sprite}`).toBe(true);
      }
    }
    expect(used.size).toBeGreaterThan(0);
    for (const tile of used) {
      if (!tileSprites.has(tile)) continue;
      expect(byTile.get(tile), `Blockkachel ${tile}`).toBe(tileSprites.get(tile));
    }
  });
});
