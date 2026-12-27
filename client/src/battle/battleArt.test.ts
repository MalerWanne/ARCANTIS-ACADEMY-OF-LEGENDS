// Gate-Assets (Task 14): Kampfmanifest, Dateien, Größenbudget, Teilegeometrie der gemalten Rigs und Kartenliste
// passen zusammen. Liest die ausgelieferten Dateien unter client/public/battle (Maße über sharp).
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { battleAssetKeys, FX_TEXTURES, fxForSchool, paintFallback, parseBattleManifest, SCHOOL_FX } from './assets';
import battleArt from './battleArt.json';
import { ENEMY_RIGS, enemyPartFile, enemyPartTexture, rigSeams, SEAM_ROT_LIMIT } from './enemyManifest';
import { animDuration, composeRig, ENEMY_ANIMS, ROOT as ROOT_PART, rigTop, sampleAnim, type EnemyRigDef } from './enemyRig';
import { SCHOOL_SUMMONS, summonEmitPoint, SUMMON_RIGS, summonPartFile, summonPartTextures, summonRigDef, summonsForSchool } from './summonManifest';
import { ARENA_KEYS, arenaForEnemy } from './arenas';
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

  // Ruling 16 (M3-C Task 21): Budget je Kampf statt für alle Kampfgrafiken zusammen. Ein Kampf lädt nur seine Arena,
  // die Gegner dieser Arena und die Beschwörungen der eigenen Schule (BattleScene → loadBattleAssets); Effekte immer,
  // ab Task 22 dazu die Schuleffekte (Lichtfeder, Sternenfragment) nur für ihre Schule. Geprüft über alle acht Schulen.
  it('Größenbudget je Kampf: Arena + ihre möglichen Gegner + Beschwörungen und Effekte einer Schule + Effekte ≤ 2,5 MB', () => {
    const size = (key: string) => (Object.hasOwn(files, key) ? statSync(join(PUBLIC, files[key]!)).size : 0);
    const enemies = Object.keys(ENEMY_RIGS);
    let worst = 0;
    for (const arena of ARENA_KEYS) {
      const own = enemies.filter((e) => arenaForEnemy(e) === arena);
      for (const school of [null, ...SCHOOLS]) {
        const keys = new Set(battleAssetKeys(arena, own, summonsForSchool(school), fxForSchool(school)));
        const bytes = [...keys].reduce((n, k) => n + size(k), 0);
        worst = Math.max(worst, bytes);
        expect(bytes, `${arena} / ${school ?? 'ohne Beschwörung'}`).toBeLessThanOrEqual(2.5 * 1024 * 1024);
      }
    }
    expect(worst).toBeGreaterThan(0);
  });

  it('Größenbudget gesamt: alle Kampfgrafiken zusammen ≤ 6 MB', () => {
    const total = walk(PUBLIC).reduce((n, f) => n + statSync(f).size, 0);
    expect(total).toBeLessThanOrEqual(6 * 1024 * 1024);
  });

  it('Hintergrund höchstens 1920 px breit, Effekte höchstens 512 px', async () => {
    const bg = await sharp(join(PUBLIC, files['arena:training:backdrop']!)).metadata();
    expect(bg.width).toBeLessThanOrEqual(1920);
    for (const fx of [...FX_TEXTURES, ...Object.values(SCHOOL_FX).flat()]) {
      const m = await sharp(join(PUBLIC, files[fx]!)).metadata();
      expect(Math.max(m.width ?? 0, m.height ?? 0), fx).toBeLessThanOrEqual(512);
      expect(m.hasAlpha, `${fx} hat Alpha (Schwarz → Transparenz)`).toBe(true);
    }
  });
});

/** Alle acht Schulen (shared/data/schools.json). */
const SCHOOLS = ['inferno', 'frost', 'tempest', 'nature', 'umbra', 'celestial', 'astral', 'chronos'] as const;

/** Teile mit Bild: Seitenverhältnis des Bildes = Seitenverhältnis von size (sonst verzerrt das Rig). */
async function expectPartsMatch(def: EnemyRigDef, fileOf: (part: string) => string): Promise<void> {
  const painted = def.parts.filter((p) => Object.hasOwn(files, p.texture));
  expect(painted.length).toBeGreaterThanOrEqual(4);
  for (const p of painted) {
    expect(files[p.texture], p.id).toBe(fileOf(p.id));
    const m = await sharp(join(PUBLIC, fileOf(p.id))).metadata();
    const [w, h] = p.size!;
    // Abweichung ≤ 3 % (kleine Teile: höchstens ein Pixel Rundung beim Verkleinern).
    expect(Math.abs(m.width! - m.height! * (w / h)), `${def.key}.${p.id} Seitenverhältnis`).toBeLessThanOrEqual(Math.max(1, 0.03 * m.width!));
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
    const cut = battleArt.rigs.runaway_fire_spirit.parts;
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

  it('Hierarchie: Kopf hängt am Hals, Hals und Flügel am Leib; alle acht Animationen vorhanden', () => {
    const parent = (id: string) => d.parts.find((p) => p.id === id)!.parent;
    expect(parent('head')).toBe('neck');
    expect(parent('neck')).toBe('body');
    expect(parent('wingNear')).toBe('body');
    expect(parent('wingFar')).toBe('body');
    expect(Object.keys(d.anims).sort()).toEqual([...ENEMY_ANIMS].sort());
    const world = composeRig(d, sampleAnim(d, 'idle', 0));
    expect(world.get('head')!.y).toBeLessThan(world.get('neck')!.y);
  });

  it('unbekannte Beschwörung: kein Rig, keine Texturen', () => {
    expect(summonRigDef('unbekannt')).toBeNull();
    expect(summonPartTextures('unbekannt')).toEqual([]);
  });
});

/** Gegner der Serienproduktion (Task 20, Boss Task 24): gemalt, zerlegt, je acht Animationen. */
const SERIES = ['training_dummy', 'enchanted_broom', 'book_wyrm', 'shadow_spirit', 'frostling', 'crystal_warden', 'rune_golem', 'arcane_crystal', 'forgotten_guardian'] as const;
/** Gemalte Teile je Gegner (alle übrigen Teile sind prozedurale Lichtscheine ohne Bild). */
const SERIES_PARTS: Record<(typeof SERIES)[number], string[]> = {
  training_dummy: ['armL', 'armR', 'base', 'head', 'torso'],
  enchanted_broom: ['bristles', 'handle', 'shaft', 'tassel'],
  book_wyrm: ['body', 'head', 'neck', 'rear', 'tail'],
  shadow_spirit: ['armL', 'armR', 'cloak', 'hood', 'wisps'],
  frostling: ['armL', 'armR', 'body', 'footL', 'footR', 'head'],
  crystal_warden: ['armL', 'body', 'head', 'shards', 'shield'],
  rune_golem: ['armL', 'armR', 'head', 'legs', 'torso'],
  arcane_crystal: ['crystal', 'shardA', 'shardB', 'sigil'],
  forgotten_guardian: ['armL', 'armR', 'head', 'legs', 'page', 'staff', 'tome', 'torso'],
};

describe.each(SERIES)('Gegner %s (gemalt, zerlegt, Task 20)', (key) => {
  const d = ENEMY_RIGS[key]!;
  const cut = (battleArt.rigs as Record<string, { parts: Record<string, unknown> }>)[key]!.parts;

  it('gemalte Teile mit Geometrie aus battleArt.json, Bilder passend skaliert, Herkunft in ASSET_LICENSES', async () => {
    const painted = d.parts.filter((p) => Object.hasOwn(files, p.texture)).map((p) => p.id).sort();
    expect(painted).toEqual(SERIES_PARTS[key]);
    for (const id of painted) {
      const p = d.parts.find((x) => x.id === id)!;
      expect({ pivot: p.pivot, size: p.size, at: p.at }, `${key}.${id}`).toEqual(cut[id]);
    }
    // Übrige Teile: nur prozedurale Lichtscheine (aura, im Profil Niedrig weggelassen).
    for (const p of d.parts.filter((x) => !painted.includes(x.id))) {
      expect(p.deco, `${key}.${p.id}`).toContain('aura');
      expect(p.minProfile, `${key}.${p.id}`).toBe('high');
    }
    await expectPartsMatch(d, (part) => enemyPartFile(key, part));
    expect(readFileSync(join(ROOT, 'docs', 'ASSET_LICENSES.md'), 'utf8')).toContain(`enemies/${key}/`);
  });

  it('EnemyRigDef vollständig: alle acht Animationen mit Keyframes auf vorhandenen Teilen', () => {
    const ids = new Set([ROOT_PART, ...d.parts.map((p) => p.id)]);
    expect(Object.keys(d.anims).sort()).toEqual([...ENEMY_ANIMS].sort());
    for (const anim of ENEMY_ANIMS) {
      expect(d.anims[anim].length, `${key}.${anim}`).toBeGreaterThan(0);
      expect(animDuration(d, anim), `${key}.${anim} Dauer`).toBeGreaterThan(0);
      for (const k of d.anims[anim]) expect(ids.has(k.part), `${key}.${anim}: ${k.part}`).toBe(true);
    }
    // Einmal-Animationen kehren in die Ruhelage zurück (außer der Niederlage, die unsichtbar endet).
    const rest = composeRig(d, sampleAnim(d, 'idle', 0, { reducedMotion: true }));
    for (const anim of ['attack', 'cast', 'hit', 'heal', 'status'] as const) {
      const end = composeRig(d, sampleAnim(d, anim, animDuration(d, anim)));
      for (const [id, p] of end) {
        expect(p.x, `${key}.${anim}.${id} x`).toBeCloseTo(rest.get(id)!.x, 6);
        expect(p.rot, `${key}.${anim}.${id} rot`).toBeCloseTo(rest.get(id)!.rot, 6);
      }
    }
    const gone = composeRig(d, sampleAnim(d, 'defeat', animDuration(d, 'defeat')));
    for (const [id, p] of gone) expect(p.alpha, `${key}.${id}`).toBe(0);
    // Schleifen: Anfang = Ende (kein Sprung).
    for (const anim of ['idle', 'breathe'] as const) {
      const a = composeRig(d, sampleAnim(d, anim, 0)), b = composeRig(d, sampleAnim(d, anim, animDuration(d, anim) - 1e-6));
      for (const [id, p] of a) expect(b.get(id)!.y, `${key}.${anim}.${id}`).toBeCloseTo(p.y, 3);
    }
  });

  it('Figur steht auf dem Fußpunkt, Höhe ≈ 100 Rig-Einheiten (Größe über scale), Profil Niedrig behält alle Bildteile', () => {
    expect(rigTop(d)).toBeGreaterThan(85);
    expect(rigTop(d)).toBeLessThan(110);
    const low = composeRig(d, sampleAnim(d, 'idle', 0), { quality: 'low' });
    for (const id of SERIES_PARTS[key]) expect(low.has(id), `${key}.${id}`).toBe(true);
  });
});

/** Größte Relativdrehung je Naht über alle Animationen (Keyframe-Zeiten und 10-ms-Raster, Weltpose ohne Wurzel). */
function maxSeamAngles(d: EnemyRigDef, seams: [string, string][]): Map<string, number> {
  const out = new Map<string, number>(seams.map(([a, b]) => [`${a}|${b}`, 0]));
  for (const anim of ENEMY_ANIMS) {
    const dur = animDuration(d, anim);
    const times = new Set<number>(d.anims[anim].map((k) => k.t));
    for (let t = 0; t <= dur; t += 10) times.add(t);
    for (const t of times) {
      const w = composeRig(d, sampleAnim(d, anim, t));
      for (const [a, b] of seams) {
        const pa = w.get(a), pb = w.get(b);
        if (!pa || !pb) continue;
        const k = `${a}|${b}`;
        out.set(k, Math.max(out.get(k)!, Math.abs(pa.rot - pb.rot)));
      }
    }
  }
  return out;
}

describe('Nähte der zerlegten Teile', () => {
  it('Pipeline meldet Nähte für Feuergeist und Feuerwyrm; die frei schwebende Vorderflamme hat keine', () => {
    expect(rigSeams('runaway_fire_spirit').length).toBeGreaterThanOrEqual(3);
    expect(rigSeams('runaway_fire_spirit').flat()).not.toContain('armL');
    expect(rigSeams('feuerwyrm')).toEqual(expect.arrayContaining([['head', 'neck'], ['body', 'neck'], ['body', 'wingNear']]));
    expect(rigSeams('unbekannt')).toEqual([]);
  });

  it.each([
    ['runaway_fire_spirit', ENEMY_RIGS.runaway_fire_spirit!], ['feuerwyrm', SUMMON_RIGS.feuerwyrm!],
    ...SIG_SUMMONS.map((k) => [k, SUMMON_RIGS[k]!] as const),
    ...SERIES.map((k) => [k, ENEMY_RIGS[k]!] as const),
  ] as const)(
    '%s: jede Naht dreht in allen Animationen höchstens SEAM_ROT_LIMIT (≈ 15°)', (name, d) => {
      const seams = rigSeams(name);
      for (const [a, b] of seams) for (const id of [a, b]) expect(d.parts.some((p) => p.id === id), `${name}.${id}`).toBe(true);
      for (const [seam, rot] of maxSeamAngles(d, seams)) expect(rot, `${name} ${seam}`).toBeLessThanOrEqual(SEAM_ROT_LIMIT + 1e-9);
    });
});

/** Beschwörungen der Signaturzauber Teil D (Task 21): gemalte Teile je Rig. */
const SIG_SUMMONS = ['frost_titan', 'world_tree_guardian', 'shadow_hand'] as const;
const SIG_SUMMON_PARTS: Record<(typeof SIG_SUMMONS)[number], string[]> = {
  frost_titan: ['armL', 'armR', 'base', 'head', 'torso'],
  world_tree_guardian: ['armL', 'armR', 'head', 'torso', 'trunk'],
  shadow_hand: ['fingers', 'palm', 'smoke', 'thumb'],
};

describe.each(SIG_SUMMONS)('Beschwörung %s (gemalt, zerlegt, Task 21)', (key) => {
  const d = SUMMON_RIGS[key]!;
  const cut = (battleArt.rigs as Record<string, { parts: Record<string, unknown> }>)[key]!.parts;

  it('gemalte Teile mit Geometrie aus battleArt.json, Bilder passend skaliert, Herkunft in ASSET_LICENSES', async () => {
    const painted = d.parts.filter((p) => Object.hasOwn(files, p.texture)).map((p) => p.id).sort();
    expect(painted).toEqual(SIG_SUMMON_PARTS[key]);
    expect(painted.length).toBe(d.parts.length);
    for (const id of painted) {
      const p = d.parts.find((x) => x.id === id)!;
      expect({ pivot: p.pivot, size: p.size, at: p.at }, `${key}.${id}`).toEqual(cut[id]);
    }
    expect(summonPartTextures(key)).toEqual(d.parts.map((p) => `summon:${key}:${p.id}`));
    await expectPartsMatch(d, (part) => summonPartFile(key, part));
    expect(readFileSync(join(ROOT, 'docs', 'ASSET_LICENSES.md'), 'utf8')).toContain(`summons/${key}/`);
  });

  it('alle acht Animationen auf vorhandenen Teilen; Einmal-Animationen kehren zurück, Niederlage endet unsichtbar', () => {
    const ids = new Set([ROOT_PART, ...d.parts.map((p) => p.id)]);
    expect(Object.keys(d.anims).sort()).toEqual([...ENEMY_ANIMS].sort());
    for (const anim of ENEMY_ANIMS) for (const k of d.anims[anim]) expect(ids.has(k.part), `${key}.${anim}: ${k.part}`).toBe(true);
    const rest = composeRig(d, sampleAnim(d, 'idle', 0, { reducedMotion: true }));
    for (const anim of ['attack', 'cast', 'hit'] as const) {
      const end = composeRig(d, sampleAnim(d, anim, animDuration(d, anim)));
      for (const [id, p] of end) expect(p.rot, `${key}.${anim}.${id}`).toBeCloseTo(rest.get(id)!.rot, 6);
    }
    for (const [id, p] of composeRig(d, sampleAnim(d, 'defeat', animDuration(d, 'defeat')))) expect(p.alpha, `${key}.${id}`).toBe(0);
  });

  it('Austrittspunkt liegt auf einem vorhandenen Teil', () => {
    for (const which of ['head', 'body'] as const) expect(d.parts.some((p) => p.id === summonEmitPoint(key, which).part), which).toBe(true);
  });
});

describe('Beschwörungen je Schule (Ruling 16: je Kampf geladen)', () => {
  it('Signaturzauber mit Beschwörung: Inferno, Frost, Natur, Finsternis, Himmlisch, Chronos; Sturm und Astral ohne; Unbekanntes leer', () => {
    expect(summonsForSchool('inferno')).toEqual(['feuerwyrm']);
    expect(summonsForSchool('frost')).toEqual(['frost_titan']);
    expect(summonsForSchool('nature')).toEqual(['world_tree_guardian']);
    expect(summonsForSchool('umbra')).toEqual(['shadow_hand']);
    expect(summonsForSchool('celestial')).toEqual(['sun_phoenix']);
    expect(summonsForSchool('chronos')).toEqual(['giant_clock']);
    for (const s of ['tempest', 'astral', 'gibtsnicht', null]) expect(summonsForSchool(s)).toEqual([]);
    for (const list of Object.values(SCHOOL_SUMMONS)) for (const k of list ?? []) expect(summonRigDef(k), k).not.toBeNull();
  });

  it('Schuleffekte (Task 22): Lichtfeder nur für Himmlisch, Sternenfragment nur für Astral – gemalt, mit Alpha, im Manifest', () => {
    expect(fxForSchool('celestial')).toEqual(['fx:light_feather']);
    expect(fxForSchool('astral')).toEqual(['fx:star_fragment']);
    for (const s of ['inferno', 'frost', 'tempest', 'nature', 'umbra', 'chronos', 'gibtsnicht', null]) expect(fxForSchool(s)).toEqual([]);
    for (const k of Object.values(SCHOOL_FX).flat()) {
      expect(files[k], k).toMatch(/^fx\/.+\.webp$/);
      expect((FX_TEXTURES as readonly string[]).includes(k), `${k} nicht in jedem Kampf`).toBe(false);
    }
    const plain = battleAssetKeys('training', [], [], fxForSchool('celestial'));
    expect(plain).toContain('fx:light_feather');
    expect(plain).not.toContain('fx:star_fragment');
  });

  it('Uhr: Zeiger drehen frei (ohne Naht) über dem Zifferblatt, Phönix-Teile alle am Leib', () => {
    const clock = summonRigDef('giant_clock')!;
    const byId = Object.fromEntries(clock.parts.map((p) => [p.id, p]));
    expect(byId.handMinute!.parent).toBe('dial');
    expect(byId.handHour!.parent).toBe('dial');
    expect(byId.handMinute!.z).toBeGreaterThan(byId.dial!.z);
    const phoenix = summonRigDef('sun_phoenix')!;
    for (const p of phoenix.parts) if (p.id !== 'body') expect(p.parent, p.id).toBe('body');
  });

  it('Ladeliste einer Frost-Figur enthält nur die Teile des Frosttitans, keine fremden Beschwörungen', () => {
    const keys = battleAssetKeys('courtyard', ['frostling'], summonsForSchool('frost'));
    expect(keys.filter((k) => k.startsWith('summon:')).sort()).toEqual(summonPartTextures('frost_titan').sort());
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

  it('alle 24 Zauber: Illustration vorhanden (512², WebP), Schlüssel aus content/spells, Eintrag in ASSET_LICENSES', async () => {
    const licenses = readFileSync(join(ROOT, 'docs', 'ASSET_LICENSES.md'), 'utf8');
    expect(spells).toHaveLength(24);
    expect([...battleArt.cards].sort()).toEqual([...spells].sort());
    for (const key of battleArt.cards) {
      expect(spells, key).toContain(key);
      const url = cardArtUrl(key)!;
      expect(url).toBe(`/battle/cards/${key}.webp`);
      const m = await sharp(join(ROOT, 'client', 'public', url)).metadata();
      expect([m.format, m.width, m.height], key).toEqual(['webp', 512, 512]);
      expect(licenses, `${key} in ASSET_LICENSES`).toContain(`\`cards/${key}.webp\``);
    }
    // Keine verwaisten Kartendateien.
    const delivered = readdirSync(join(PUBLIC, 'cards')).map((f) => f.replace(/\.webp$/, '')).sort();
    expect(delivered).toEqual([...battleArt.cards].sort());
    expect(cardArtUrl('test.ohne_bild')).toBeNull();
  });
});
