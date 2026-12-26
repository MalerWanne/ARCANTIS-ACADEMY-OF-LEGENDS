// Rig-Manifest der Gegner: je Gegnerschlüssel aus content/enemies.json ein EnemyRigDef (Teile, Drehpunkte,
// Hierarchie, Keyframes) mit eigener, gut lesbarer Silhouette. Texturen heißen `enemy:<key>:<teil>`; gelieferte
// Bilder stehen in client/public/battle/manifest.json (Datei `enemies/<key>/<teil>.webp`), sonst malt assets.ts jedes
// Teil prozedural (enemyPaint.ts). Gemalte Gegner (ab Task 14: Feuergeist) übernehmen Drehpunkt, Größe und Lage
// ihrer Teile aus battleArt.json, das die Kampf-Pipeline (tools/assets/battle) beim Zerlegen schreibt; Form und Farbe
// bleiben für den prozeduralen Ersatz. Eigene Entwürfe, keine Vorlagen aus anderen Spielen.
import type { SchoolKey } from '@shared/data';
import battleArt from './battleArt.json';
import { ROOT, type EnemyAnim, type EnemyPartDef, type EnemyRigDef, type Keyframe } from './enemyRig';

export type Part = Omit<EnemyPartDef, 'texture'>;

interface CutGeometry { pivot: [number, number]; size: [number, number]; at: [number, number] }
const pair = (v: unknown): [number, number] | null =>
  Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n)) ? [v[0] as number, v[1] as number] : null;

type RawRig = { parts?: Record<string, { pivot?: unknown; size?: unknown; at?: unknown }>; seams?: unknown };
const RAW_RIGS: Record<string, RawRig> = battleArt.rigs;

/** Geometrie eines Teils aus battleArt.json; unvollständige Einträge gelten als fehlend. */
function cutGeometry(rigName: string, id: string): CutGeometry | null {
  const parts = Object.hasOwn(RAW_RIGS, rigName) ? RAW_RIGS[rigName]!.parts : undefined;
  const g = parts && Object.hasOwn(parts, id) ? parts[id]! : null;
  const pivot = pair(g?.pivot), size = pair(g?.size), at = pair(g?.at);
  return pivot && size && at ? { pivot, size, at } : null;
}

/**
 * Größter Drehwinkel (rad, ≈ 15°) zwischen zwei Teilen, die sich im zerlegten Bild berühren („Naht“). Bis dahin
 * deckt die Unterlappung der Pipeline (weich auslaufend) die Fuge; jede Animation und Choreografie muss darunter
 * bleiben. Schwebende Teile ohne Naht (Pipeline: free, z. B. die Vorderflamme des Feuergeists) dürfen frei schwingen.
 */
export const SEAM_ROT_LIMIT = 0.26;

/** Nähte eines zerlegten Rigs (Teilepaare, die sich berühren) aus battleArt.json. */
export function rigSeams(rigName: string): [string, string][] {
  const raw = Object.hasOwn(RAW_RIGS, rigName) ? RAW_RIGS[rigName]!.seams : undefined;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((p: unknown) => (Array.isArray(p) && p.length === 2 && typeof p[0] === 'string' && typeof p[1] === 'string' ? [[p[0], p[1]] as [string, string]] : []));
}

/**
 * Teil eines zerlegten Bildes: Drehpunkt, Größe und Lage aus battleArt.json, dazu z, Elternteil und Ersatzform.
 * Fehlt die Geometrie (Pipeline nicht gelaufen), gilt der Ersatz `fallback`, damit die Figur nie verschwindet.
 */
export function cutPart(rigName: string, part: Omit<Part, 'pivot' | 'at' | 'size'>, fallback: Pick<Part, 'pivot' | 'at' | 'size'>): Part {
  const g = cutGeometry(rigName, part.id);
  return g ? { ...part, pivot: g.pivot, size: g.size, at: g.at } : { ...part, ...fallback };
}

/** Bewegungsprofil eines Gegners; daraus entstehen die sechs Animationen. */
export interface Motion {
  /** Schwebehöhe im Leerlauf (Rig-Einheiten), 0 = steht am Boden. */
  hover?: number;
  /** Periode des Leerlaufs in ms. */
  period?: number;
  /** Teil, das atmet (Stauchung). */
  breathe?: string;
  /** Teile, die im Leerlauf pendeln: [Teil, Winkel]. */
  sway?: [string, number][];
  /** Ausholen beim Angriff: [Teil, Winkel]; positiver Winkel schwingt ein hängendes Glied zur Spielfigur (links). */
  strike: [string, number][];
  /** Vorstoß beim Angriff in Rig-Einheiten. */
  lunge?: number;
  /** Heben beim Wirken: [Teil, Winkel]. */
  raise: [string, number][];
  /** Zusätzliche Keyframes je Animation (z. B. schwebende Hände). */
  extra?: Partial<Record<EnemyAnim, Keyframe[]>>;
  /** Schwer: alle Einmal-Animationen 35 % langsamer. */
  heavy?: boolean;
  /** Niederlage: umkippen, zusammensinken oder verwehen; endet immer unsichtbar. */
  fall: 'topple' | 'crumble' | 'dissolve';
}

export function rigAnims(m: Motion): Record<EnemyAnim, Keyframe[]> {
  const k = m.heavy ? 1.35 : 1;
  const T = (ms: number) => Math.round(ms * k);
  const P = m.period ?? 2000;
  const idle: Keyframe[] = [{ t: 0, part: ROOT, y: 0 }, { t: P, part: ROOT, y: 0 }];
  if (m.hover) idle.push({ t: P / 2, part: ROOT, y: -m.hover });
  if (m.breathe) idle.push({ t: 0, part: m.breathe, sy: 1 }, { t: P / 2, part: m.breathe, sy: 1.035 }, { t: P, part: m.breathe, sy: 1 });
  for (const [part, a] of m.sway ?? []) {
    idle.push({ t: 0, part, rot: 0 }, { t: P / 4, part, rot: a }, { t: (3 * P) / 4, part, rot: -a }, { t: P, part, rot: 0 });
  }
  const lunge = m.lunge ?? 8;
  const attack: Keyframe[] = [
    { t: 0, part: ROOT, x: 0 }, { t: T(170), part: ROOT, x: 3 }, { t: T(330), part: ROOT, x: -lunge }, { t: T(650), part: ROOT, x: 0 },
  ];
  for (const [part, a] of m.strike) attack.push({ t: 0, part, rot: 0 }, { t: T(170), part, rot: -a * 0.35 }, { t: T(330), part, rot: a }, { t: T(650), part, rot: 0 });
  const cast: Keyframe[] = [
    { t: 0, part: ROOT, y: 0, sy: 1 }, { t: T(300), part: ROOT, y: -3, sy: 1.05 }, { t: T(600), part: ROOT, y: -3, sy: 1.05 }, { t: T(850), part: ROOT, y: 0, sy: 1 },
  ];
  for (const [part, a] of m.raise) cast.push({ t: 0, part, rot: 0 }, { t: T(300), part, rot: a }, { t: T(600), part, rot: a }, { t: T(850), part, rot: 0 });
  const hit: Keyframe[] = [
    { t: 0, part: ROOT, x: 0, rot: 0 }, { t: T(80), part: ROOT, x: 7, rot: 0.12 }, { t: T(420), part: ROOT, x: 0, rot: 0 },
  ];
  const heal: Keyframe[] = [
    { t: 0, part: ROOT, y: 0, sy: 1 }, { t: T(300), part: ROOT, y: -4, sy: 1.06 }, { t: T(750), part: ROOT, y: 0, sy: 1 },
  ];
  const D = T(1000);
  const defeat: Keyframe[] = [{ t: 0, part: ROOT, alpha: 1 }, { t: Math.round(D * 0.45), part: ROOT, alpha: 1 }, { t: D, part: ROOT, alpha: 0 }];
  if (m.fall === 'topple') defeat.push({ t: 0, part: ROOT, rot: 0, x: 0 }, { t: Math.round(D * 0.7), part: ROOT, rot: 0.55, x: 10 });
  else if (m.fall === 'crumble') defeat.push({ t: 0, part: ROOT, sy: 1, sx: 1 }, { t: Math.round(D * 0.8), part: ROOT, sy: 0.45, sx: 1.15 });
  else defeat.push({ t: 0, part: ROOT, sy: 1, sx: 1, y: 0 }, { t: D, part: ROOT, sy: 1.35, sx: 0.55, y: -14 });
  const out: Record<EnemyAnim, Keyframe[]> = { idle, attack, cast, hit, heal, defeat };
  for (const [a, keys] of Object.entries(m.extra ?? {}) as [EnemyAnim, Keyframe[]][]) out[a] = [...out[a], ...keys.map((x) => ({ ...x, t: a === 'idle' ? x.t : T(x.t) }))];
  return out;
}

function rig(key: string, school: SchoolKey | 'neutral', scale: number, parts: Part[], motion: Motion): EnemyRigDef {
  return { key, school, scale, parts: parts.map((p) => ({ ...p, texture: enemyPartTexture(key, p.id) })), anims: rigAnims(motion) };
}

export function enemyPartTexture(key: string, part: string): string {
  return `enemy:${key}:${part}`;
}

/** Künftige Datei eines Teils relativ zu /battle/ (Eintrag im Manifest client/public/battle/manifest.json). */
export function enemyPartFile(key: string, part: string): string {
  return `enemies/${key}/${part}.webp`;
}

// Farben: Palette der Stilbibel (docs/ART_DIRECTION.md) – Nachtblau, Violett, Gold, Kerzenlicht – und Schulfarben.
const WOOD = '#6b4a2a', WOOD_DARK = '#4a2f1c', LINEN = '#d9c9a3', GOLD = '#DDB66B', VIOLET = '#8056CC', ROYAL = '#33245E', CANDLE = '#FFF1CF';
const STONE = '#7a7686', STONE_DARK = '#5c5866', RUNE = '#3CC7B8';

export const ENEMY_RIGS: Record<string, EnemyRigDef> = {
  // Übungspuppe: Pfahl auf Holzfuß, Querbalken mit Polsterarmen, Leinenrumpf mit Zielscheibe, Knopfaugen.
  training_dummy: rig('training_dummy', 'neutral', 1.05, [
    { id: 'stand', pivot: [0.5, 0.5], z: 0, at: [0, -3], size: [44, 10], shape: 'ellipse', color: WOOD_DARK },
    { id: 'post', pivot: [0.5, 1], z: 1, at: [0, -4], size: [8, 60], shape: 'capsule', color: WOOD },
    { id: 'beam', pivot: [0.5, 0.5], parent: 'torso', z: 2, at: [0, -34], size: [62, 8], shape: 'capsule', color: WOOD },
    { id: 'torso', pivot: [0.5, 1], parent: 'post', z: 3, at: [0, -28], size: [34, 42], shape: 'roundRect', color: LINEN, deco: ['runes'] },
    { id: 'target', pivot: [0.5, 0.5], parent: 'torso', z: 4, at: [0, -18], size: [16, 16], shape: 'ring', color: '#b8282b', deco: ['target'] },
    { id: 'padL', pivot: [0.5, 0.1], parent: 'beam', z: 4, at: [-27, 0], size: [11, 24], shape: 'capsule', color: LINEN },
    { id: 'padR', pivot: [0.5, 0.1], parent: 'beam', z: 4, at: [27, 0], size: [11, 24], shape: 'capsule', color: LINEN },
    { id: 'head', pivot: [0.5, 0.9], parent: 'torso', z: 5, at: [0, -40], size: [26, 26], shape: 'ellipse', color: LINEN, deco: ['buttonEyes'] },
  ], { period: 2600, sway: [['padL', 0.06], ['padR', -0.06]], strike: [['beam', -0.5], ['padL', 0.9]], lunge: 6, raise: [['padL', 1.1], ['padR', -1.1]], fall: 'topple' }),

  // Besen: schräger Stiel, Strohfächer, violettes Band mit Augen, Staubwölkchen.
  enchanted_broom: rig('enchanted_broom', 'neutral', 0.95, [
    { id: 'handle', pivot: [0.5, 1], z: 2, at: [0, -32], rot: 0.18, size: [7, 66], shape: 'capsule', color: '#7a5230' },
    { id: 'bristles', pivot: [0.5, 0.05], parent: 'handle', z: 1, at: [0, 0], size: [34, 30], shape: 'triangle', color: '#d8b25a' },
    { id: 'band', pivot: [0.5, 0.5], parent: 'handle', z: 3, at: [0, -1], size: [20, 11], shape: 'roundRect', color: VIOLET, deco: ['eyes'] },
    { id: 'dustL', pivot: [0.5, 0.5], parent: 'bristles', z: 0, at: [-14, 30], size: [12, 7], shape: 'ellipse', color: '#c8bfae', minProfile: 'high', deco: ['aura'] },
    { id: 'dustR', pivot: [0.5, 0.5], parent: 'bristles', z: 0, at: [14, 30], size: [10, 6], shape: 'ellipse', color: '#c8bfae', minProfile: 'high', deco: ['aura'] },
  ], { hover: 4, period: 1700, sway: [['handle', 0.08]], strike: [['handle', -0.7]], lunge: 12, raise: [['handle', -0.35]], fall: 'topple' }),

  // Feuergeist (gemalt, Task 14): Flammenkopf mit Gesicht, Leib, schwebende Vorderflamme, Seitenflamme, Flammenschweif;
  // dahinter ein prozeduraler Lichtschein. Teile und Gelenke aus dem Zerlegen von fire_spirit.png (battleArt.json).
  runaway_fire_spirit: rig('runaway_fire_spirit', 'inferno', 0.9, [
    { id: 'glow', pivot: [0.5, 0.5], z: 0, at: [-2, -46], size: [86, 86], shape: 'ellipse', color: 'school', deco: ['aura'], minProfile: 'high' },
    cutPart('runaway_fire_spirit', { id: 'tail', parent: 'body', z: 1, shape: 'wedge', color: 'school2' }, { pivot: [0.1, 0.75], at: [12, -12], size: [37, 46] }),
    cutPart('runaway_fire_spirit', { id: 'armR', parent: 'body', z: 1, shape: 'flame', color: 'school2' }, { pivot: [0.2, 0.5], at: [0, -26], size: [19, 23] }),
    cutPart('runaway_fire_spirit', { id: 'body', z: 2, shape: 'flame', color: 'school' }, { pivot: [0.5, 0.9], at: [0, -3], size: [27, 37] }),
    cutPart('runaway_fire_spirit', { id: 'head', parent: 'body', z: 3, shape: 'flame', color: 'school', deco: ['eyes'] }, { pivot: [0.48, 0.98], at: [-8, -29], size: [35, 59] }),
    cutPart('runaway_fire_spirit', { id: 'armL', parent: 'body', z: 4, shape: 'flame', color: 'school2' }, { pivot: [0.85, 0.82], at: [-18, -16], size: [12, 19] }),
  ], {
    // Winkel an Nähten ≤ SEAM_ROT_LIMIT (battleArt.test.ts); die Vorderflamme schwebt frei und darf weiter ausholen.
    hover: 5, period: 1500, breathe: 'body', sway: [['armL', 0.2], ['armR', -0.18], ['tail', 0.1], ['head', 0.04]],
    strike: [['armL', -0.9], ['head', -0.12]], lunge: 12, raise: [['armL', -0.6], ['armR', 0.22], ['head', 0.08]], fall: 'dissolve',
  }),

  // Bücherwurm: drei Leibsegmente mit Schwanz, blasser Kopf unter einem aufgeschlagenen Buch als Haube.
  book_wyrm: rig('book_wyrm', 'astral', 1.0, [
    { id: 'seg1', pivot: [0.5, 0.5], z: 4, at: [-6, -14], size: [28, 26], shape: 'ellipse', color: 'school' },
    { id: 'seg2', pivot: [0.5, 0.5], parent: 'seg1', z: 3, at: [18, 3], size: [26, 22], shape: 'ellipse', color: 'school' },
    { id: 'seg3', pivot: [0.5, 0.5], parent: 'seg2', z: 2, at: [16, 2], size: [22, 18], shape: 'ellipse', color: 'school2' },
    { id: 'tail', pivot: [0, 0.5], parent: 'seg3', z: 1, at: [9, 0], size: [20, 10], shape: 'wedge', color: 'school2' },
    { id: 'head', pivot: [0.6, 0.7], parent: 'seg1', z: 5, at: [-14, -12], size: [26, 24], shape: 'ellipse', color: '#e6d6b8', deco: ['eyes'] },
    { id: 'book', pivot: [0.5, 0.9], parent: 'head', z: 6, at: [2, -12], rot: -0.2, size: [36, 24], shape: 'book', color: 'school' },
  ], { period: 1800, sway: [['seg2', 0.08], ['seg3', -0.12], ['tail', 0.22], ['head', 0.06]], strike: [['seg1', -0.25], ['head', -0.35]], lunge: 14, raise: [['book', -0.5], ['head', -0.2]], fall: 'crumble' }),

  // Schattengeist: schwebender Umhang mit zerfranstem Saum, Kapuze mit glühenden Augen, Schleierarme, Lichtkugel.
  shadow_spirit: rig('shadow_spirit', 'umbra', 1.1, [
    { id: 'veil', pivot: [0.5, 0.5], z: 0, at: [0, -56], size: [72, 92], shape: 'ellipse', color: 'school', deco: ['aura'], minProfile: 'high' },
    { id: 'armR', pivot: [0.5, 0], parent: 'cloak', z: 1, at: [18, 8], rot: -0.5, size: [10, 34], shape: 'wedge', color: 'school2' },
    { id: 'cloak', pivot: [0.5, 0.12], z: 2, at: [0, -84], size: [46, 74], shape: 'drape', color: 'school2' },
    { id: 'hood', pivot: [0.5, 0.8], parent: 'cloak', z: 4, at: [-2, 2], size: [30, 30], shape: 'ellipse', color: '#1a0f2a', deco: ['glowEyes'] },
    { id: 'armL', pivot: [0.5, 0], parent: 'cloak', z: 5, at: [-18, 8], rot: 0.5, size: [10, 34], shape: 'wedge', color: 'school2' },
    { id: 'orb', pivot: [0.5, 0.5], parent: 'armL', z: 6, at: [0, 32], size: [11, 11], shape: 'ellipse', color: 'school', deco: ['glow'] },
  ], { hover: 6, period: 2400, sway: [['armL', 0.1], ['armR', -0.1]], strike: [['armL', 1.0]], lunge: 10, raise: [['armL', 1.8], ['armR', -1.2]], fall: 'dissolve' }),

  // Frostling: runder Eiskobold mit Eiszapfenkrone, Stummelarmen und Füßen.
  frostling: rig('frostling', 'frost', 0.75, [
    { id: 'footL', pivot: [0.5, 0.5], parent: 'body', z: 1, at: [-8, 0], size: [12, 8], shape: 'ellipse', color: 'school2' },
    { id: 'footR', pivot: [0.5, 0.5], parent: 'body', z: 1, at: [8, 0], size: [12, 8], shape: 'ellipse', color: 'school2' },
    { id: 'armR', pivot: [0.5, 0.1], parent: 'body', z: 1, at: [17, -24], rot: -0.6, size: [9, 18], shape: 'capsule', color: 'school' },
    { id: 'body', pivot: [0.5, 0.9], z: 2, at: [0, -4], size: [40, 38], shape: 'ellipse', color: 'school' },
    { id: 'belly', pivot: [0.5, 0.5], parent: 'body', z: 3, at: [-2, -14], size: [22, 20], shape: 'ellipse', color: '#eaf8ff' },
    { id: 'head', pivot: [0.5, 0.85], parent: 'body', z: 4, at: [0, -32], size: [32, 28], shape: 'ellipse', color: 'school', deco: ['eyes'] },
    { id: 'crown', pivot: [0.5, 1], parent: 'head', z: 5, at: [0, -20], size: [34, 18], shape: 'spikes', color: '#dff4ff' },
    { id: 'armL', pivot: [0.5, 0.1], parent: 'body', z: 5, at: [-17, -24], rot: 0.6, size: [9, 18], shape: 'capsule', color: 'school' },
  ], { hover: 3, period: 1100, breathe: 'body', strike: [['armL', 1.2]], lunge: 10, raise: [['armL', 2.2], ['armR', -2.2]], fall: 'crumble' }),

  // Kristallwächter: Rautenrumpf, Kristallkopf, Schulterzacken, schwebende Kristallhände, Lichtreif.
  crystal_warden: rig('crystal_warden', 'celestial', 1.2, [
    { id: 'halo', pivot: [0.5, 0.5], parent: 'head', z: 0, at: [0, -28], size: [36, 12], shape: 'ring', color: CANDLE, minProfile: 'high', deco: ['glow'] },
    { id: 'legL', pivot: [0.5, 0], z: 1, at: [-9, -34], size: [12, 34], shape: 'capsule', color: '#c9b98a' },
    { id: 'legR', pivot: [0.5, 0], z: 1, at: [9, -34], size: [12, 34], shape: 'capsule', color: '#c9b98a' },
    { id: 'torso', pivot: [0.5, 0.9], z: 3, at: [0, -30], size: [44, 52], shape: 'diamond', color: 'school' },
    { id: 'head', pivot: [0.5, 0.9], parent: 'torso', z: 4, at: [0, -46], size: [20, 26], shape: 'diamond', color: 'school2', deco: ['glowEyes'] },
    { id: 'shoulderL', pivot: [0.5, 0.7], parent: 'torso', z: 5, at: [-22, -38], size: [16, 20], shape: 'triangle', color: 'school' },
    { id: 'shoulderR', pivot: [0.5, 0.7], parent: 'torso', z: 2, at: [22, -38], size: [16, 20], shape: 'triangle', color: 'school' },
    { id: 'handL', pivot: [0.5, 0.5], parent: 'torso', z: 6, at: [-32, -14], size: [12, 18], shape: 'diamond', color: 'school2', deco: ['glow'] },
    { id: 'handR', pivot: [0.5, 0.5], parent: 'torso', z: 2, at: [32, -14], size: [12, 18], shape: 'diamond', color: 'school2', deco: ['glow'] },
  ], {
    period: 2200, breathe: 'torso', strike: [['shoulderL', -0.3]], lunge: 6, raise: [['shoulderL', -0.4], ['shoulderR', 0.4]], fall: 'crumble',
    extra: {
      idle: [{ t: 0, part: 'handL', y: 0 }, { t: 1100, part: 'handL', y: -3 }, { t: 2200, part: 'handL', y: 0 }, { t: 0, part: 'handR', y: -3 }, { t: 1100, part: 'handR', y: 0 }, { t: 2200, part: 'handR', y: -3 }],
      attack: [{ t: 0, part: 'handL', x: 0 }, { t: 330, part: 'handL', x: -16 }, { t: 650, part: 'handL', x: 0 }],
      cast: [{ t: 0, part: 'handL', y: 0 }, { t: 300, part: 'handL', y: -16 }, { t: 600, part: 'handL', y: -16 }, { t: 850, part: 'handL', y: 0 },
        { t: 0, part: 'handR', y: 0 }, { t: 300, part: 'handR', y: -16 }, { t: 600, part: 'handR', y: -16 }, { t: 850, part: 'handR', y: 0 }],
    },
  }),

  // Runengolem: massiger Steinrumpf mit Zeitrunen, kleiner Kopf, schwere Arme mit Fäusten, Runenkern.
  rune_golem: rig('rune_golem', 'neutral', 1.45, [
    { id: 'armR', pivot: [0.5, 0.1], parent: 'torso', z: 1, at: [30, -36], rot: -0.15, size: [18, 44], shape: 'capsule', color: STONE_DARK },
    { id: 'fistR', pivot: [0.5, 0.3], parent: 'armR', z: 1, at: [0, 42], size: [22, 20], shape: 'roundRect', color: STONE_DARK },
    { id: 'legL', pivot: [0.5, 1], z: 2, at: [-12, 0], size: [16, 26], shape: 'roundRect', color: STONE_DARK },
    { id: 'legR', pivot: [0.5, 1], z: 2, at: [12, 0], size: [16, 26], shape: 'roundRect', color: STONE_DARK },
    { id: 'torso', pivot: [0.5, 1], z: 3, at: [0, -22], size: [56, 46], shape: 'roundRect', color: STONE, deco: ['runes'] },
    { id: 'core', pivot: [0.5, 0.5], parent: 'torso', z: 4, at: [0, -24], size: [12, 14], shape: 'diamond', color: RUNE, deco: ['glow'] },
    { id: 'head', pivot: [0.5, 0.9], parent: 'torso', z: 4, at: [-4, -44], size: [22, 18], shape: 'roundRect', color: '#6a6676', deco: ['glowEyes'] },
    { id: 'armL', pivot: [0.5, 0.1], parent: 'torso', z: 5, at: [-30, -36], rot: 0.15, size: [18, 44], shape: 'capsule', color: '#6a6676' },
    { id: 'fistL', pivot: [0.5, 0.3], parent: 'armL', z: 6, at: [0, 42], size: [22, 20], shape: 'roundRect', color: STONE_DARK },
  ], { period: 3000, breathe: 'torso', heavy: true, strike: [['armL', 1.1]], lunge: 8, raise: [['armL', 2.6], ['armR', -2.6]], fall: 'crumble' }),

  // Boss „The Forgotten Guardian“: Archivhüter in Robe mit goldenem Kragen, Helm mit glühenden Augen,
  // Grimoire in der einen, Stab mit Kristall in der anderen Hand, goldener Reif.
  forgotten_guardian: rig('forgotten_guardian', 'neutral', 1.55, [
    { id: 'crest', pivot: [0.5, 0.5], parent: 'head', z: 0, at: [0, -14], size: [52, 52], shape: 'ring', color: GOLD, minProfile: 'high', deco: ['glow'] },
    { id: 'robe', pivot: [0.5, 1], z: 1, at: [0, 0], size: [60, 64], shape: 'drape', color: ROYAL, deco: ['runes'] },
    { id: 'staff', pivot: [0.5, 0.7], parent: 'armR', z: 1, at: [0, 32], size: [6, 90], shape: 'capsule', color: '#6b4a1c' },
    { id: 'staffGem', pivot: [0.5, 0.5], parent: 'staff', z: 2, at: [0, -62], size: [12, 16], shape: 'diamond', color: VIOLET, deco: ['glow'] },
    { id: 'armR', pivot: [0.5, 0.08], parent: 'torso', z: 2, at: [21, -28], rot: -0.2, size: [12, 36], shape: 'capsule', color: '#4a3680' },
    { id: 'torso', pivot: [0.5, 1], z: 3, at: [0, -58], size: [38, 34], shape: 'roundRect', color: '#4a3680' },
    { id: 'mantle', pivot: [0.5, 0.5], parent: 'torso', z: 4, at: [0, -30], size: [56, 22], shape: 'crescent', color: GOLD },
    { id: 'head', pivot: [0.5, 0.9], parent: 'torso', z: 5, at: [0, -32], size: [24, 28], shape: 'ellipse', color: '#1a1230', deco: ['glowEyes'] },
    { id: 'armL', pivot: [0.5, 0.08], parent: 'torso', z: 6, at: [-21, -28], rot: 0.3, size: [12, 36], shape: 'capsule', color: '#4a3680' },
    { id: 'tome', pivot: [0.5, 0.3], parent: 'armL', z: 7, at: [0, 34], size: [30, 22], shape: 'book', color: '#7a3b2a', deco: ['runes'] },
  ], {
    period: 3200, breathe: 'torso', heavy: true, sway: [['staff', 0.04]], strike: [['armR', 0.9], ['armL', 0.5]], lunge: 8,
    raise: [['armL', 2.0], ['armR', -0.6]], fall: 'dissolve',
  }),

  // Arkaner Kristall (Beschwörung des Bosses): schwebende Raute mit kreisenden Splittern über einem Bodensiegel.
  arcane_crystal: rig('arcane_crystal', 'neutral', 0.7, [
    { id: 'sigil', pivot: [0.5, 0.5], z: 0, at: [0, -5], size: [36, 10], shape: 'ring', color: VIOLET },
    { id: 'glow', pivot: [0.5, 0.5], z: 0, at: [0, -52], size: [58, 58], shape: 'ellipse', color: VIOLET, deco: ['aura'], minProfile: 'high' },
    { id: 'shardB', pivot: [0.5, 0.5], parent: 'crystal', z: 1, at: [20, -6], size: [8, 14], shape: 'diamond', color: GOLD },
    { id: 'crystal', pivot: [0.5, 0.5], z: 2, at: [0, -52], size: [26, 50], shape: 'diamond', color: '#b9a6e8', deco: ['glow'] },
    { id: 'shardA', pivot: [0.5, 0.5], parent: 'crystal', z: 3, at: [-20, 6], size: [8, 15], shape: 'diamond', color: GOLD },
  ], {
    hover: 5, period: 2000, strike: [['shardA', 0.6]], lunge: 6, raise: [['shardA', -0.8], ['shardB', 0.8]], fall: 'dissolve',
    extra: { idle: [{ t: 0, part: 'crystal', sx: 1 }, { t: 1000, part: 'crystal', sx: 0.82 }, { t: 2000, part: 'crystal', sx: 1 }] },
  }),
};

/** Ersatz-Rig für einen unbekannten Gegnerschlüssel (neue Inhalte vor ihrem Manifesteintrag): schlichter Geist. */
function fallbackRig(key: string): EnemyRigDef {
  return rig(key, 'neutral', 1, [
    { id: 'body', pivot: [0.5, 0.85], z: 1, at: [0, -14], size: [46, 76], shape: 'flame', color: '#b9a6e8', deco: ['eyes'] },
  ], { hover: 4, breathe: 'body', strike: [['body', -0.2]], raise: [['body', 0.1]], fall: 'dissolve' });
}

export function enemyRigDef(key: string): EnemyRigDef {
  return Object.hasOwn(ENEMY_RIGS, key) ? ENEMY_RIGS[key]! : fallbackRig(key);
}

/** Texturschlüssel aller Teile eines Gegners (Ladeliste für assets.ts). */
export function enemyPartTextures(key: string): string[] {
  return enemyRigDef(key).parts.map((p) => p.texture);
}
