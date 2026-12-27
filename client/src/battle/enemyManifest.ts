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

/** Bewegungsprofil eines Gegners; daraus entstehen die acht Animationen (ENEMY_ANIMS). */
export interface Motion {
  /** Schwebehöhe der Ebene Atmen/Schweben (Rig-Einheiten), 0 = steht am Boden. */
  hover?: number;
  /** Periode von Leerlauf und Atmen/Schweben in ms. */
  period?: number;
  /** Teil, das atmet (Stauchung, Ebene Atmen/Schweben). */
  breathe?: string;
  /** Teile, die beim Schweben am Boden bleiben (Bodensiegel): gleichen das Schweben der Wurzel aus. */
  grounded?: string[];
  /** Zucken bei einem neuen Zustand (Status): [Teil, Winkel]; dazu schüttelt sich die ganze Figur kurz. */
  flinch?: [string, number][];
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
  // Atmen/Schweben: eigene Schleife, liegt unter allen anderen Animationen (enemyRig.ts sampleAnim).
  const breathe: Keyframe[] = [{ t: 0, part: ROOT, y: 0 }, { t: P, part: ROOT, y: 0 }];
  if (m.hover) {
    breathe.push({ t: P / 2, part: ROOT, y: -m.hover });
    for (const part of m.grounded ?? []) breathe.push({ t: 0, part, y: 0 }, { t: P / 2, part, y: m.hover }, { t: P, part, y: 0 });
  }
  if (m.breathe) breathe.push({ t: 0, part: m.breathe, sy: 1 }, { t: P / 2, part: m.breathe, sy: 1.035 }, { t: P, part: m.breathe, sy: 1 });
  // Leerlauf: Pendeln der Glieder (und Zusatz-Keyframes), ohne Schweben.
  const idle: Keyframe[] = [{ t: 0, part: ROOT, x: 0 }, { t: P, part: ROOT, x: 0 }];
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
  // Status: kurzes Schütteln und Zusammenzucken, wenn ein Zustand dazukommt (die Tönung zeigt welcher).
  const status: Keyframe[] = [
    { t: 0, part: ROOT, x: 0, sy: 1 }, { t: T(70), part: ROOT, x: -2.5 }, { t: T(120), part: ROOT, sy: 0.96 }, { t: T(150), part: ROOT, x: 2.5 },
    { t: T(230), part: ROOT, x: -1.8 }, { t: T(310), part: ROOT, x: 1.2 }, { t: T(400), part: ROOT, x: 0, sy: 1 },
  ];
  for (const [part, a] of m.flinch ?? []) status.push({ t: 0, part, rot: 0 }, { t: T(120), part, rot: a }, { t: T(400), part, rot: 0 });
  const D = T(1000);
  const defeat: Keyframe[] = [{ t: 0, part: ROOT, alpha: 1 }, { t: Math.round(D * 0.45), part: ROOT, alpha: 1 }, { t: D, part: ROOT, alpha: 0 }];
  if (m.fall === 'topple') defeat.push({ t: 0, part: ROOT, rot: 0, x: 0 }, { t: Math.round(D * 0.7), part: ROOT, rot: 0.55, x: 10 });
  else if (m.fall === 'crumble') defeat.push({ t: 0, part: ROOT, sy: 1, sx: 1 }, { t: Math.round(D * 0.8), part: ROOT, sy: 0.45, sx: 1.15 });
  else defeat.push({ t: 0, part: ROOT, sy: 1, sx: 1, y: 0 }, { t: D, part: ROOT, sy: 1.35, sx: 0.55, y: -14 });
  const out: Record<EnemyAnim, Keyframe[]> = { idle, breathe, attack, cast, hit, heal, status, defeat };
  // Schleifen behalten ihre Zeiten (Periode), Einmal-Animationen werden bei schweren Gegnern gedehnt.
  for (const [a, keys] of Object.entries(m.extra ?? {}) as [EnemyAnim, Keyframe[]][]) {
    out[a] = [...out[a], ...keys.map((x) => ({ ...x, t: a === 'idle' || a === 'breathe' ? x.t : T(x.t) }))];
  }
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
const WOOD = '#6b4a2a', LINEN = '#d9c9a3', GOLD = '#DDB66B', VIOLET = '#8056CC', ROYAL = '#33245E', CANDLE = '#FFF1CF';
const STONE = '#7a7686', STONE_DARK = '#5c5866';

export const ENEMY_RIGS: Record<string, EnemyRigDef> = {
  // Übungspuppe (gemalt, Task 20): Leinenkopf mit Knopfaugen, Rumpf mit violetter Schärpe, zwei Polsterarme, Pfahl auf
  // Holzfuß. Teile und Gelenke aus dem Zerlegen von training_dummy.png (battleArt.json); Form und Farbe = Ersatz.
  training_dummy: rig('training_dummy', 'neutral', 1.05, [
    cutPart('training_dummy', { id: 'base', z: 0, shape: 'capsule', color: WOOD }, { pivot: [0.49, 0.92], at: [0, -3], size: [32, 44] }),
    cutPart('training_dummy', { id: 'armL', parent: 'torso', z: 1, shape: 'capsule', color: LINEN }, { pivot: [0.83, 0.43], at: [-8, -29], size: [13, 12] }),
    cutPart('training_dummy', { id: 'torso', parent: 'base', z: 2, shape: 'roundRect', color: LINEN, deco: ['runes'] }, { pivot: [0.4, 0.76], at: [0, -38], size: [26, 51] }),
    cutPart('training_dummy', { id: 'head', parent: 'torso', z: 3, shape: 'ellipse', color: LINEN, deco: ['buttonEyes'] }, { pivot: [0.5, 0.98], at: [0, -36], size: [25, 23] }),
    cutPart('training_dummy', { id: 'armR', parent: 'torso', z: 4, shape: 'capsule', color: LINEN }, { pivot: [0.07, 0.31], at: [6, -29], size: [18, 12] }),
  ], {
    // Winkel an Nähten ≤ SEAM_ROT_LIMIT (battleArt.test.ts): Arme und Kopf gegen den Rumpf, Rumpf gegen den Pfahl.
    period: 2600, breathe: 'torso', sway: [['torso', 0.03], ['head', 0.05], ['armL', 0.06], ['armR', -0.06]],
    strike: [['torso', -0.18], ['armL', 0.22]], lunge: 6, raise: [['armL', 0.22], ['armR', -0.22], ['head', -0.08]],
    flinch: [['head', 0.16], ['torso', 0.06]], fall: 'topple',
  }),

  // Verzauberter Besen (gemalt, Task 20): Stiel mit Astaugen, Bindung, schwingende Kordel, Strohfächer; schwebt.
  enchanted_broom: rig('enchanted_broom', 'neutral', 0.95, [
    cutPart('enchanted_broom', { id: 'bristles', parent: 'shaft', z: 1, shape: 'triangle', color: '#d8b25a' }, { pivot: [0.52, 0.06], at: [-1, 9], size: [34, 38] }),
    cutPart('enchanted_broom', { id: 'shaft', z: 2, shape: 'capsule', color: '#7a5230' }, { pivot: [0.47, 0.56], at: [0, -43], size: [24, 31] }),
    cutPart('enchanted_broom', { id: 'handle', parent: 'shaft', z: 3, shape: 'capsule', color: '#7a5230', deco: ['eyes'] }, { pivot: [0.59, 0.99], at: [4, -15], size: [19, 42] }),
    cutPart('enchanted_broom', { id: 'tassel', parent: 'shaft', z: 4, shape: 'wedge', color: VIOLET }, { pivot: [0.19, 0.13], at: [3, 8], size: [7, 7] }),
  ], {
    // Die Kordel schwebt frei (keine Naht) und darf weiter pendeln.
    hover: 5, period: 1700, sway: [['bristles', 0.12], ['handle', -0.05], ['tassel', 0.35]],
    strike: [['shaft', -0.45], ['bristles', 0.24], ['tassel', 0.5]], lunge: 12, raise: [['shaft', 0.2], ['bristles', -0.18], ['tassel', -0.4]],
    flinch: [['bristles', 0.2], ['tassel', 0.5], ['handle', -0.1]], fall: 'topple',
  }),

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

  // Magischer Bücherwurm (gemalt, Task 20): großäugiger Kopf mit Seitenkrause, Hals, Leib aus gebundenen Buchsegmenten
  // mit violett leuchtenden Fugen, hinterer Leib, Schweif aus Buchseiten.
  book_wyrm: rig('book_wyrm', 'astral', 0.85, [
    cutPart('book_wyrm', { id: 'tail', parent: 'rear', z: 1, shape: 'wedge', color: LINEN }, { pivot: [0.18, 0.78], at: [26, -17], size: [27, 38] }),
    cutPart('book_wyrm', { id: 'rear', parent: 'body', z: 2, shape: 'ellipse', color: 'school2' }, { pivot: [0.12, 0.5], at: [17, -14], size: [40, 36] }),
    cutPart('book_wyrm', { id: 'body', z: 3, shape: 'ellipse', color: 'school' }, { pivot: [0.65, 0.95], at: [-12, -2], size: [48, 55] }),
    cutPart('book_wyrm', { id: 'neck', parent: 'body', z: 4, shape: 'ellipse', color: 'school' }, { pivot: [0.71, 0.87], at: [-9, -47], size: [41, 28] }),
    cutPart('book_wyrm', { id: 'head', parent: 'neck', z: 5, shape: 'ellipse', color: '#e6d6b8', deco: ['eyes'] }, { pivot: [0.67, 0.81], at: [-9, -17], size: [50, 43] }),
  ], {
    period: 1800, breathe: 'body', sway: [['neck', 0.05], ['head', 0.07], ['rear', -0.05], ['tail', 0.18]],
    strike: [['neck', -0.14], ['head', -0.2]], lunge: 14, raise: [['neck', 0.1], ['head', -0.18], ['tail', 0.22]],
    flinch: [['head', 0.12], ['tail', -0.22]], fall: 'crumble',
  }),

  // Schattengeist (gemalt, Task 20): Kapuze mit glühenden Augen, zerfranster Umhang, zwei Krallenarme, Rauchschweif;
  // schwebt, dahinter ein prozeduraler Schattenschleier (nur Hoch/Ultra).
  shadow_spirit: rig('shadow_spirit', 'umbra', 1.1, [
    { id: 'veil', pivot: [0.5, 0.5], z: 0, at: [-2, -52], size: [78, 96], shape: 'ellipse', color: 'school', deco: ['aura'], minProfile: 'high' },
    cutPart('shadow_spirit', { id: 'wisps', parent: 'cloak', z: 1, shape: 'drape', color: 'school' }, { pivot: [0.5, 0.08], at: [2, 8], size: [34, 33] }),
    cutPart('shadow_spirit', { id: 'cloak', z: 2, shape: 'drape', color: 'school2' }, { pivot: [0.4, 0.72], at: [-2, -39], size: [54, 57] }),
    cutPart('shadow_spirit', { id: 'hood', parent: 'cloak', z: 4, shape: 'ellipse', color: '#1a0f2a', deco: ['glowEyes'] }, { pivot: [0.51, 0.96], at: [-12, -34], size: [29, 28] }),
    cutPart('shadow_spirit', { id: 'armL', parent: 'cloak', z: 5, shape: 'wedge', color: 'school2' }, { pivot: [0.99, 0.19], at: [-16, -21], size: [23, 20] }),
    cutPart('shadow_spirit', { id: 'armR', parent: 'cloak', z: 5, shape: 'wedge', color: 'school2' }, { pivot: [0.89, 0.19], at: [-10, -15], size: [18, 23] }),
  ], {
    hover: 7, period: 2400, sway: [['armL', 0.08], ['armR', -0.1], ['wisps', 0.08], ['hood', 0.03]],
    strike: [['armL', -0.24], ['armR', -0.2], ['hood', -0.08]], lunge: 10, raise: [['armL', 0.24], ['armR', 0.22], ['hood', 0.06]],
    flinch: [['hood', 0.12], ['wisps', 0.16]], fall: 'dissolve',
  }),

  // Frostling (gemalt, Task 20): Eiskobold mit Eiszapfenkrone und frechem Grinsen, runder Leib, Stummelarme, Füße.
  frostling: rig('frostling', 'frost', 0.62, [
    cutPart('frostling', { id: 'footL', parent: 'body', z: 1, shape: 'ellipse', color: 'school2' }, { pivot: [0.64, 0.26], at: [-7, 2], size: [21, 14] }),
    cutPart('frostling', { id: 'footR', parent: 'body', z: 1, shape: 'ellipse', color: 'school2' }, { pivot: [0.49, 0.2], at: [10, 1], size: [21, 19] }),
    cutPart('frostling', { id: 'body', z: 2, shape: 'ellipse', color: 'school' }, { pivot: [0.49, 0.75], at: [0, -15], size: [46, 50] }),
    cutPart('frostling', { id: 'armR', parent: 'body', z: 3, shape: 'capsule', color: 'school' }, { pivot: [0.21, 0.24], at: [10, -27], size: [21, 19] }),
    cutPart('frostling', { id: 'head', parent: 'body', z: 4, shape: 'spikes', color: 'school', deco: ['eyes'] }, { pivot: [0.5, 0.99], at: [-1, -35], size: [46, 51] }),
    cutPart('frostling', { id: 'armL', parent: 'body', z: 5, shape: 'capsule', color: 'school' }, { pivot: [0.76, 0.21], at: [-18, -28], size: [13, 14] }),
  ], {
    period: 1100, breathe: 'body', sway: [['head', 0.05], ['armL', 0.12], ['armR', -0.12]],
    strike: [['armL', 0.25], ['head', -0.1]], lunge: 10, raise: [['armL', 0.24], ['armR', -0.24], ['head', -0.08]],
    flinch: [['head', 0.14], ['armL', -0.15], ['armR', 0.15]], fall: 'crumble',
  }),

  // Kristallwächter (gemalt, Task 20): Kristallhaupt, schwebende Splitter, erhobene Hand mit Heillicht, Schild,
  // Kristallleib mit violetter Schärpe.
  crystal_warden: rig('crystal_warden', 'celestial', 1.2, [
    cutPart('crystal_warden', { id: 'shards', parent: 'body', z: 0, shape: 'diamond', color: CANDLE, deco: ['glow'] }, { pivot: [0.63, 0.43], at: [11, -74], size: [15, 24] }),
    cutPart('crystal_warden', { id: 'body', z: 3, shape: 'diamond', color: 'school' }, { pivot: [0.42, 0.85], at: [0, -11], size: [30, 87] }),
    cutPart('crystal_warden', { id: 'head', parent: 'body', z: 4, shape: 'diamond', color: 'school2', deco: ['glowEyes'] }, { pivot: [0.51, 1.06], at: [0, -69], size: [15, 19] }),
    cutPart('crystal_warden', { id: 'armL', parent: 'body', z: 5, shape: 'triangle', color: 'school2', deco: ['glow'] }, { pivot: [0.94, 0.66], at: [-6, -59], size: [21, 29] }),
    cutPart('crystal_warden', { id: 'shield', parent: 'body', z: 5, shape: 'diamond', color: GOLD }, { pivot: [0.23, 0.3], at: [11, -47], size: [16, 42] }),
  ], {
    // Die Splitter schweben frei (keine Naht) und dürfen kreisen.
    period: 2200, breathe: 'body', sway: [['shards', 0.08], ['armL', 0.05], ['shield', -0.03], ['head', 0.03]],
    strike: [['shield', -0.22], ['armL', -0.12]], lunge: 6, raise: [['armL', 0.22], ['head', -0.06], ['shards', -0.2]],
    flinch: [['head', 0.12], ['shards', 0.35]], fall: 'crumble',
    extra: {
      idle: [{ t: 0, part: 'shards', y: 0 }, { t: 1100, part: 'shards', y: -3 }, { t: 2200, part: 'shards', y: 0 }],
      cast: [{ t: 0, part: 'shards', y: 0 }, { t: 300, part: 'shards', y: -7 }, { t: 600, part: 'shards', y: -7 }, { t: 850, part: 'shards', y: 0 }],
      heal: [{ t: 0, part: 'shards', y: 0 }, { t: 300, part: 'shards', y: -6 }, { t: 750, part: 'shards', y: 0 }],
    },
  }),

  // Runengolem (gemalt, Task 20): kleiner Blockkopf mit Runenaugen, moosbewachsener Steinrumpf mit Runenkreisen, zwei
  // schwere Arme, Steinbeine. Schwer: alle Einmal-Animationen langsamer.
  rune_golem: rig('rune_golem', 'neutral', 1.25, [
    cutPart('rune_golem', { id: 'armL', parent: 'torso', z: 1, shape: 'capsule', color: STONE_DARK }, { pivot: [0.58, 0.1], at: [-20, -4], size: [20, 34] }),
    cutPart('rune_golem', { id: 'legs', z: 2, shape: 'roundRect', color: STONE_DARK }, { pivot: [0.5, 0.94], at: [0, -2], size: [43, 58] }),
    cutPart('rune_golem', { id: 'torso', parent: 'legs', z: 3, shape: 'roundRect', color: STONE, deco: ['runes'] }, { pivot: [0.43, 0.96], at: [-1, -51], size: [57, 44] }),
    cutPart('rune_golem', { id: 'head', parent: 'torso', z: 4, shape: 'roundRect', color: '#6a6676', deco: ['glowEyes'] }, { pivot: [0.51, 1.02], at: [-6, -33], size: [16, 13] }),
    cutPart('rune_golem', { id: 'armR', parent: 'torso', z: 5, shape: 'capsule', color: '#6a6676' }, { pivot: [0.24, 0.06], at: [18, -14], size: [28, 47] }),
  ], {
    // Arme sitzen an Rumpf und Beinen: Rumpf- plus Armwinkel bleibt ≤ SEAM_ROT_LIMIT.
    period: 3000, breathe: 'torso', heavy: true, sway: [['armL', 0.04], ['armR', -0.04], ['head', 0.03]],
    strike: [['torso', -0.08], ['armL', 0.16], ['head', -0.06]], lunge: 8, raise: [['armL', 0.15], ['armR', -0.15], ['torso', -0.05], ['head', -0.08]],
    flinch: [['head', 0.12], ['torso', 0.05]], fall: 'crumble',
  }),

  // Boss „The Forgotten Guardian“ (gemalt, Task 24): Wächter aus Bücherregalen und Stein – Kapuzenkopf mit goldenen
  // Augen, Brustregal mit arkanem Herz, Schulterkronen voller Bücher, Steinarme, Bronzestab mit schwebendem Folianten,
  // Beine aus Regalbrettern mit Buchseiten. Teile aus dem Zerlegen von boss/forgotten_guardian.png (battleArt.json).
  // Deutlich größer als jeder reguläre Gegner (scale 1,8; Runengolem 1,25); auf kleinen Bildschirmen deckelt fitFigure.
  forgotten_guardian: rig('forgotten_guardian', 'neutral', 1.8, [
    cutPart('forgotten_guardian', { id: 'legs', z: 0, shape: 'drape', color: ROYAL, deco: ['runes'] }, { pivot: [0.46, 0.93], at: [0, -1], size: [44, 59] }),
    cutPart('forgotten_guardian', { id: 'armR', parent: 'torso', z: 1, shape: 'capsule', color: STONE }, { pivot: [0.54, 0.12], at: [17, -18], size: [14, 43] }),
    cutPart('forgotten_guardian', { id: 'torso', parent: 'legs', z: 2, shape: 'roundRect', color: WOOD, deco: ['runes'] }, { pivot: [0.41, 0.97], at: [-1, -54], size: [38, 41] }),
    cutPart('forgotten_guardian', { id: 'staff', parent: 'armL', z: 3, shape: 'capsule', color: '#6b4a1c' }, { pivot: [0.64, 0.3], at: [-10, 7], size: [8, 89] }),
    cutPart('forgotten_guardian', { id: 'armL', parent: 'torso', z: 4, shape: 'capsule', color: STONE }, { pivot: [0.89, 0.22], at: [-11, -14], size: [16, 18] }),
    cutPart('forgotten_guardian', { id: 'head', parent: 'torso', z: 5, shape: 'ellipse', color: STONE_DARK, deco: ['glowEyes'] }, { pivot: [0.46, 0.97], at: [1, -29], size: [15, 17] }),
    cutPart('forgotten_guardian', { id: 'page', parent: 'legs', z: 6, shape: 'book', color: LINEN }, { pivot: [0.47, 0.49], at: [-23, -15], size: [10, 10] }),
    cutPart('forgotten_guardian', { id: 'tome', parent: 'staff', z: 7, shape: 'book', color: VIOLET, deco: ['glow'] }, { pivot: [0.52, 0.5], at: [0, -33], size: [14, 14] }),
  ], {
    // Nähte (battleArt.json): Stab–Beine und Arm–Rumpf liegen in einer Kette – Rumpf + Arm + Stab bleiben ≤ SEAM_ROT_LIMIT.
    // Foliant und Seite schweben frei und dürfen weiter pendeln.
    period: 3400, breathe: 'torso', heavy: true,
    sway: [['tome', 0.1], ['page', 0.35], ['staff', 0.03], ['head', 0.03], ['armR', 0.025]],
    strike: [['armL', 0.16], ['torso', -0.05], ['tome', 0.3]], lunge: 7, raise: [['armL', -0.16], ['head', -0.07], ['tome', -0.35]],
    flinch: [['head', 0.1], ['torso', 0.04], ['page', 0.5]], fall: 'crumble',
    extra: {
      idle: [{ t: 0, part: 'tome', y: 0 }, { t: 1700, part: 'tome', y: -2.5 }, { t: 3400, part: 'tome', y: 0 },
        { t: 0, part: 'page', y: 0 }, { t: 1700, part: 'page', y: -3 }, { t: 3400, part: 'page', y: 0 }],
      cast: [{ t: 0, part: 'tome', y: 0 }, { t: 300, part: 'tome', y: -6 }, { t: 600, part: 'tome', y: -6 }, { t: 850, part: 'tome', y: 0 }],
    },
  }),

  // Arkaner Kristall (gemalt, Task 20; Beschwörung des Bosses): schwebender Kristall mit Lichtring, zwei kreisende
  // Splitter, Bodensiegel, das beim Schweben am Boden bleibt; dahinter ein prozeduraler Lichtschein (nur Hoch/Ultra).
  arcane_crystal: rig('arcane_crystal', 'neutral', 0.65, [
    cutPart('arcane_crystal', { id: 'sigil', z: 0, shape: 'ring', color: VIOLET }, { pivot: [0.49, 0.47], at: [0, -3], size: [36, 9] }),
    { id: 'glow', pivot: [0.5, 0.5], z: 0, at: [0, -50], size: [64, 64], shape: 'ellipse', color: VIOLET, deco: ['aura'], minProfile: 'high' },
    cutPart('arcane_crystal', { id: 'crystal', z: 2, shape: 'diamond', color: '#b9a6e8', deco: ['glow'] }, { pivot: [0.47, 0.58], at: [0, -46], size: [62, 94] }),
    cutPart('arcane_crystal', { id: 'shardA', parent: 'crystal', z: 3, shape: 'diamond', color: GOLD }, { pivot: [0.5, 0.46], at: [-20, 1], size: [10, 17] }),
    cutPart('arcane_crystal', { id: 'shardB', parent: 'crystal', z: 3, shape: 'diamond', color: GOLD }, { pivot: [0.47, 0.49], at: [23, -25], size: [9, 14] }),
  ], {
    // Keine Nähte: Kristall, Splitter und Siegel sind getrennte Stücke.
    hover: 6, grounded: ['sigil'], period: 2000, sway: [['shardA', 0.3], ['shardB', -0.3]],
    strike: [['shardA', 0.6]], lunge: 6, raise: [['shardA', -0.5], ['shardB', 0.5]], flinch: [['shardA', 0.4], ['shardB', -0.4]], fall: 'dissolve',
    extra: {
      idle: [{ t: 0, part: 'shardA', y: 0 }, { t: 1000, part: 'shardA', y: -4 }, { t: 2000, part: 'shardA', y: 0 },
        { t: 0, part: 'shardB', y: -4 }, { t: 1000, part: 'shardB', y: 0 }, { t: 2000, part: 'shardB', y: -4 },
        { t: 0, part: 'crystal', sx: 1 }, { t: 1000, part: 'crystal', sx: 0.95 }, { t: 2000, part: 'crystal', sx: 1 }],
      attack: [{ t: 0, part: 'shardA', x: 0 }, { t: 330, part: 'shardA', x: -14 }, { t: 650, part: 'shardA', x: 0 }],
      cast: [{ t: 0, part: 'shardA', y: 0 }, { t: 300, part: 'shardA', y: -8 }, { t: 600, part: 'shardA', y: -8 }, { t: 850, part: 'shardA', y: 0 },
        { t: 0, part: 'shardB', y: 0 }, { t: 300, part: 'shardB', y: -8 }, { t: 600, part: 'shardB', y: -8 }, { t: 850, part: 'shardB', y: 0 }],
    },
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
