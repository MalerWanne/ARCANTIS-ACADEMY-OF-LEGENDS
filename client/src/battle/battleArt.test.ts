// Gate-Assets (Task 14): Kampfmanifest, Dateien, Größenbudget, Teilegeometrie der gemalten Rigs und Kartenliste
// passen zusammen. Liest die ausgelieferten Dateien unter client/public/battle (Maße über sharp).
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { battleAssetKeys, FX_TEXTURES, paintFallback, parseBattleManifest } from './assets';
import battleArt from './battleArt.json';
import { ENEMY_RIGS, enemyPartFile, enemyPartTexture } from './enemyManifest';
import { composeRig, rigTop, sampleAnim, type EnemyRigDef } from './enemyRig';
import { SUMMON_RIGS, summonPartFile, summonPartTextures, summonRigDef } from './summonManifest';
import { cardArtUrl } from './ui/cardArt';

const ROOT = join(__dirname, '..', '..', '..');
const PUBLIC = join(ROOT, 'client', 'public', 'battle');
const raw = JSON.parse(readFileSync(join(PUBLIC, 'manifest.json'), 'utf8')) as { files: Record<string, string> };
const files = parseBattleManifest(raw);

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)]));
}

describe('Kampfmanifest', () => {
  it('jede Datei besteht die Pfadprüfung und liegt unter client/public/battle', () => {
    expect(Object.keys(files).sort()).toEqual(Object.keys(raw.files).sort());
    for (const [key, file] of Object.entries(files)) expect(existsSync(join(PUBLIC, file)), key).toBe(true);
  });

  it('Gate-Set: Trainingsarena (Hintergrund, Vordergrund), Feuergeist, Feuerwyrm, drei Effekte', () => {
    expect(files['arena:training:backdrop']).toBe('training/backdrop.webp');
    expect(files['arena:training:foreground']).toBe('training/foreground.webp');
    for (const fx of FX_TEXTURES) expect(files[fx], fx).toMatch(/^fx\/.+\.webp$/);
  });

  it('Größenbudget: alle Kampfgrafiken zusammen ≤ 2,5 MB', () => {
    const total = walk(PUBLIC).reduce((n, f) => n + statSync(f).size, 0);
    expect(total).toBeLessThanOrEqual(2.5 * 1024 * 1024);
  });

  it('Hintergrund höchstens 1920 px breit, Effekte höchstens 512 px', async () => {
    const bg = await sharp(join(PUBLIC, files['arena:training:backdrop']!)).metadata();
    expect(bg.width).toBeLessThanOrEqual(1920);
    for (const fx of FX_TEXTURES) {
      const m = await sharp(join(PUBLIC, files[fx]!)).metadata();
      expect(Math.max(m.width ?? 0, m.height ?? 0), fx).toBeLessThanOrEqual(512);
      expect(m.hasAlpha, `${fx} hat Alpha (Schwarz → Transparenz)`).toBe(true);
    }
  });
});

/** Teile mit Bild: Seitenverhältnis des Bildes = Seitenverhältnis von size (sonst verzerrt das Rig). */
async function expectPartsMatch(def: EnemyRigDef, fileOf: (part: string) => string): Promise<void> {
  const painted = def.parts.filter((p) => Object.hasOwn(files, p.texture));
  expect(painted.length).toBeGreaterThanOrEqual(4);
  for (const p of painted) {
    expect(files[p.texture], p.id).toBe(fileOf(p.id));
    const m = await sharp(join(PUBLIC, fileOf(p.id))).metadata();
    const [w, h] = p.size!;
    expect(Math.abs((m.width! / m.height!) / (w / h) - 1), `${def.key}.${p.id} Seitenverhältnis`).toBeLessThan(0.03);
    // Auflösung: mindestens 3,5 Bildpunkte je Rig-Einheit (scharf bis 1920×1080 bei doppelter Pixeldichte).
    expect(m.width! / w, `${def.key}.${p.id} Auflösung`).toBeGreaterThanOrEqual(3.5);
  }
}

describe('Feuergeist (gemalt, zerlegt)', () => {
  const d = ENEMY_RIGS.runaway_fire_spirit!;

  it('fünf gemalte Teile mit Geometrie aus battleArt.json, Lichtschein bleibt prozedural', async () => {
    const painted = d.parts.filter((p) => Object.hasOwn(files, p.texture)).map((p) => p.id).sort();
    expect(painted).toEqual(['armL', 'armR', 'body', 'head', 'tail']);
    expect(Object.hasOwn(files, enemyPartTexture('runaway_fire_spirit', 'glow'))).toBe(false);
    const cut = battleArt.rigs.runaway_fire_spirit;
    for (const id of painted) {
      const p = d.parts.find((x) => x.id === id)!;
      expect({ pivot: p.pivot, size: p.size, at: p.at }).toEqual(cut[id as keyof typeof cut]);
    }
    await expectPartsMatch(d, (part) => enemyPartFile('runaway_fire_spirit', part));
  });

  it('Gesicht vorn, Kopf über dem Leib, Figur etwa so hoch wie zuvor (≈ 90 Einheiten)', () => {
    const world = composeRig(d, sampleAnim(d, 'idle', 0, { reducedMotion: true }));
    expect(world.get('head')!.y).toBeLessThan(world.get('body')!.y);
    const z = (id: string) => d.parts.find((p) => p.id === id)!.z;
    expect(z('head')).toBeGreaterThan(z('body'));
    expect(z('tail')).toBeLessThan(z('body'));
    expect(rigTop(d)).toBeGreaterThan(80);
    expect(rigTop(d)).toBeLessThan(100);
  });
});

describe('Feuerwyrm (Beschwörung, zerlegt)', () => {
  const d = SUMMON_RIGS.feuerwyrm!;

  it('Kopf, Hals, Leib, zwei Flügel und Schweif als eigene Teile mit Bild', async () => {
    expect(d.parts.map((p) => p.id).sort()).toEqual(['body', 'head', 'neck', 'tail', 'wingFar', 'wingNear']);
    expect(summonPartTextures('feuerwyrm')).toEqual(d.parts.map((p) => `summon:feuerwyrm:${p.id}`));
    await expectPartsMatch(d, (part) => summonPartFile('feuerwyrm', part));
  });

  it('Hierarchie: Kopf hängt am Hals, Hals und Flügel am Leib; alle sechs Animationen vorhanden', () => {
    const parent = (id: string) => d.parts.find((p) => p.id === id)!.parent;
    expect(parent('head')).toBe('neck');
    expect(parent('neck')).toBe('body');
    expect(parent('wingNear')).toBe('body');
    expect(parent('wingFar')).toBe('body');
    expect(Object.keys(d.anims).sort()).toEqual(['attack', 'cast', 'defeat', 'heal', 'hit', 'idle']);
    const world = composeRig(d, sampleAnim(d, 'idle', 0));
    expect(world.get('head')!.y).toBeLessThan(world.get('neck')!.y);
  });

  it('unbekannte Beschwörung: kein Rig, keine Texturen', () => {
    expect(summonRigDef('unbekannt')).toBeNull();
    expect(summonPartTextures('unbekannt')).toEqual([]);
  });
});

describe('Ladeliste und Ersatz', () => {
  it('Vordergrund und Effekte immer, Beschwörungsteile nur auf Anfrage', () => {
    const plain = battleAssetKeys('training', ['runaway_fire_spirit']);
    expect(plain).toEqual(expect.arrayContaining(['arena:training:foreground', ...FX_TEXTURES, 'enemy:runaway_fire_spirit:head']));
    expect(plain.some((k) => k.startsWith('summon:'))).toBe(false);
    expect(battleAssetKeys('training', [], ['feuerwyrm'])).toEqual(expect.arrayContaining(summonPartTextures('feuerwyrm')));
  });

  it('Vordergrund hat keinen prozeduralen Ersatz (ohne Bild entfällt er)', () => {
    expect(paintFallback('arena:training:foreground')).toBeNull();
  });
});

describe('Kartenillustrationen', () => {
  const spells = readdirSync(join(ROOT, 'content', 'spells')).flatMap((f) => (JSON.parse(readFileSync(join(ROOT, 'content', 'spells', f), 'utf8')) as { spells: { key: string }[] }).spells.map((s) => s.key));

  it('Glutfunke, Kristallschild und Ruf des Feuerwyrms: Datei vorhanden, Schlüssel aus content/spells', async () => {
    expect([...battleArt.cards].sort()).toEqual(['frost.kristallschild', 'inferno.glutfunke', 'inferno.ruf_des_feuerwyrms']);
    for (const key of battleArt.cards) {
      expect(spells, key).toContain(key);
      const url = cardArtUrl(key)!;
      expect(url).toBe(`/battle/cards/${key}.webp`);
      const m = await sharp(join(ROOT, 'client', 'public', url)).metadata();
      expect([m.width, m.height]).toEqual([512, 512]);
    }
    expect(cardArtUrl('inferno.flammensturm')).toBeNull();
  });
});
