// Rig-Manifest der Beschwörungen aus Spielerzaubern (reine Darstellung, kein Kampfteilnehmer): der Feuerwyrm aus
// „Ruf des Feuerwyrms“ (Gate), ab Task 21 der Frosttitan („Zorn des Frosttitans“), der Wächter des Weltenbaums und die
// Schattenhand („Fluch der Finsternis“), ab Task 22 der Sonnenphönix („Ruf des Sonnenphönix“) und die riesige Uhr
// („Zerbrochene Ewigkeit“); „Auge des Sturms“ und „Sternenkatastrophe“ haben keine Beschwörung (Wolken, Blitze, Riss und
// Sternenfragmente sind Effekte). Gleiches Format wie die Gegner (EnemyRigDef, abspielbar mit createEnemyRig); Texturen heißen
// `summon:<key>:<teil>`, Dateien `summons/<key>/<teil>.webp` im Kampfmanifest. Teile und Gelenke stammen aus dem
// Zerlegen von fire_wyrm.png (tools/assets/battle → battleArt.json). Die Choreografie (Task 15) entscheidet, wann und
// wo die Beschwörung erscheint; die Grundanimationen hier sind nur ihr Bewegungsvorrat. Blickrichtung: nach rechts
// (zum Gegner), daher negativer Vorstoß.
import { cutPart, rigAnims, type Motion, type Part } from './enemyManifest';
import type { EnemyRigDef } from './enemyRig';
import type { SchoolKey } from '@shared/data';

export function summonPartTexture(key: string, part: string): string {
  return `summon:${key}:${part}`;
}

export function summonPartFile(key: string, part: string): string {
  return `summons/${key}/${part}.webp`;
}

function summonRig(key: string, scale: number, parts: Part[], motion: Motion, school: SchoolKey = 'inferno'): EnemyRigDef {
  return { key, school, scale, parts: parts.map((p) => ({ ...p, texture: summonPartTexture(key, p.id) })), anims: rigAnims(motion) };
}

export const SUMMON_RIGS: Record<string, EnemyRigDef> = {
  // Feuerwyrm: aufgerichteter Leib mit Beinen, langer Hals, gehörnter Kopf, zwei Flammenflügel, Flammenschweif.
  feuerwyrm: summonRig('feuerwyrm', 1.6, [
    cutPart('feuerwyrm', { id: 'wingFar', parent: 'body', z: 0, shape: 'wedge', color: 'school' }, { pivot: [0.11, 0.44], at: [27, -59], size: [41, 49] }),
    cutPart('feuerwyrm', { id: 'tail', parent: 'body', z: 1, shape: 'wedge', color: 'school2' }, { pivot: [0.93, 0.56], at: [-15, -19], size: [66, 38] }),
    cutPart('feuerwyrm', { id: 'wingNear', parent: 'body', z: 1, shape: 'wedge', color: 'school' }, { pivot: [0.88, 0.68], at: [-2, -54], size: [88, 65] }),
    cutPart('feuerwyrm', { id: 'body', z: 2, shape: 'roundRect', color: 'school' }, { pivot: [0.45, 0.98], at: [0, -1], size: [60, 81] }),
    cutPart('feuerwyrm', { id: 'neck', parent: 'body', z: 3, shape: 'capsule', color: 'school2' }, { pivot: [0.59, 0.92], at: [15, -50], size: [29, 28] }),
    cutPart('feuerwyrm', { id: 'head', parent: 'neck', z: 4, shape: 'ellipse', color: 'school', deco: ['glowEyes'] }, { pivot: [0.53, 0.91], at: [-3, -20], size: [34, 31] }),
  ], {
    // Winkel an Nähten ≤ SEAM_ROT_LIMIT (battleArt.test.ts): Kopf gegen Leib = Hals + Kopf.
    period: 2400, breathe: 'body', sway: [['wingNear', 0.07], ['wingFar', -0.09], ['tail', 0.05], ['head', 0.03]],
    strike: [['neck', -0.1], ['head', -0.14]], lunge: -10, raise: [['wingNear', 0.22], ['wingFar', -0.22], ['head', -0.15]], fall: 'dissolve',
  }),
  // Frosttitan: Oberkörper aus Eis, der aus einem Kristallhügel wächst; erhobene linke Faust, ausgestreckte rechte.
  // Blick nach rechts. Schwer (alle Einmal-Bewegungen langsamer); Angriff = die erhobene Faust schlägt nach vorn.
  frost_titan: summonRig('frost_titan', 2.0, [
    cutPart('frost_titan', { id: 'base', z: 2, shape: 'spikes', color: '#9fd4f0' }, { pivot: [0.51, 0.85], at: [0, -3], size: [63, 30] }),
    cutPart('frost_titan', { id: 'armL', parent: 'torso', z: 1, shape: 'capsule', color: '#7ab8e0' }, { pivot: [0.86, 0.75], at: [-21, -32], size: [32, 54] }),
    cutPart('frost_titan', { id: 'torso', parent: 'base', z: 3, shape: 'roundRect', color: '#9fd4f0' }, { pivot: [0.45, 0.95], at: [5, -26], size: [48, 62] }),
    cutPart('frost_titan', { id: 'head', parent: 'torso', z: 4, shape: 'ellipse', color: '#d8f0ff', deco: ['glowEyes'] }, { pivot: [0.54, 0.93], at: [4, -37], size: [25, 25] }),
    cutPart('frost_titan', { id: 'armR', parent: 'torso', z: 5, shape: 'capsule', color: '#7ab8e0' }, { pivot: [0.05, 0.17], at: [20, -15], size: [31, 28] }),
  ], {
    period: 2800, breathe: 'torso', sway: [['armL', 0.04], ['armR', -0.05], ['head', 0.03]],
    strike: [['armL', 0.24], ['torso', 0.08], ['head', 0.05]], lunge: -12,
    raise: [['armL', -0.12], ['armR', -0.2], ['head', -0.14]], heavy: true, fall: 'crumble',
  }, 'frost'),
  // Wächter des Weltenbaums: hoher, gewundener Baumleib auf ausladenden Wurzeln, Blätterkrone; Blick nach rechts.
  world_tree_guardian: summonRig('world_tree_guardian', 1.9, [
    cutPart('world_tree_guardian', { id: 'armR', parent: 'torso', z: 1, shape: 'capsule', color: '#7a5a32' }, { pivot: [0.31, 0.09], at: [8, -23], size: [14, 37] }),
    cutPart('world_tree_guardian', { id: 'trunk', z: 2, shape: 'drape', color: '#6a4a28' }, { pivot: [0.51, 0.94], at: [0, -3], size: [51, 90] }),
    cutPart('world_tree_guardian', { id: 'torso', parent: 'trunk', z: 3, shape: 'roundRect', color: '#7a5a32' }, { pivot: [0.62, 0.91], at: [2, -35], size: [23, 53] }),
    cutPart('world_tree_guardian', { id: 'head', parent: 'torso', z: 4, shape: 'ellipse', color: '#8a6a3a', deco: ['glowEyes'] }, { pivot: [0.68, 0.94], at: [2, -44], size: [24, 21] }),
    cutPart('world_tree_guardian', { id: 'armL', parent: 'torso', z: 5, shape: 'capsule', color: '#7a5a32' }, { pivot: [0.64, 0.02], at: [-10, -34], size: [17, 47] }),
  ], {
    period: 3200, breathe: 'torso', sway: [['armL', 0.05], ['armR', -0.05], ['head', 0.04]],
    strike: [['armR', -0.24], ['armL', -0.2], ['torso', -0.06]], lunge: -8,
    raise: [['armL', -0.2], ['armR', -0.22], ['head', -0.08]], fall: 'crumble',
  }, 'nature'),
  // Schattenhand: riesige Hand aus Schatten, die aus einem Rauchstrudel aufsteigt; Finger und Daumen beweglich.
  shadow_hand: summonRig('shadow_hand', 1.9, [
    cutPart('shadow_hand', { id: 'smoke', z: 2, shape: 'drape', color: '#3a1f5a' }, { pivot: [0.5, 0.9], at: [0, -3], size: [45, 48] }),
    cutPart('shadow_hand', { id: 'palm', parent: 'smoke', z: 3, shape: 'roundRect', color: '#4a2a7a' }, { pivot: [0.5, 0.95], at: [2, -42], size: [45, 30] }),
    cutPart('shadow_hand', { id: 'thumb', parent: 'palm', z: 4, shape: 'capsule', color: '#5a3a8a' }, { pivot: [0.6, 0.9], at: [-13, -20], size: [9, 19] }),
    cutPart('shadow_hand', { id: 'fingers', parent: 'palm', z: 4, shape: 'spikes', color: '#5a3a8a' }, { pivot: [0.5, 0.97], at: [11, -21], size: [30, 36] }),
  ], {
    period: 2400, hover: 4, breathe: 'palm', sway: [['fingers', 0.06], ['thumb', -0.07]],
    strike: [['fingers', 0.25], ['thumb', 0.22], ['palm', 0.1]], lunge: -16,
    raise: [['fingers', -0.16], ['thumb', -0.2]], fall: 'dissolve',
  }, 'umbra'),
  // Sonnenphönix (Task 22): Leib mit Krallen, Kopf mit Hals und Federkrone, weiter vorderer und schmaler hinterer Flügel,
  // langer Flammenschweif. Schwebt mit Flügelschlag; Angriff = Kopf stößt vor, Flügel schlagen. Blick nach rechts.
  sun_phoenix: summonRig('sun_phoenix', 2.0, [
    cutPart('sun_phoenix', { id: 'wingFar', parent: 'body', z: 0, shape: 'wedge', color: '#ffd36a' }, { pivot: [0.16, 0.68], at: [11, -19], size: [28, 41] }),
    cutPart('sun_phoenix', { id: 'tail', parent: 'body', z: 1, shape: 'wedge', color: '#ffe9a8' }, { pivot: [0.95, 0.14], at: [-7, -2], size: [58, 50] }),
    cutPart('sun_phoenix', { id: 'body', z: 2, shape: 'roundRect', color: '#ffd36a' }, { pivot: [0.55, 0.72], at: [10, -41], size: [29, 39] }),
    cutPart('sun_phoenix', { id: 'wingNear', parent: 'body', z: 3, shape: 'wedge', color: '#ffe08a' }, { pivot: [0.9, 0.78], at: [-4, -18], size: [64, 57] }),
    cutPart('sun_phoenix', { id: 'head', parent: 'body', z: 4, shape: 'ellipse', color: '#fff1cf', deco: ['glowEyes'] }, { pivot: [0.69, 0.93], at: [4, -23], size: [20, 27] }),
  ], {
    // Nähte (battleArt.json): Leib mit allen Teilen, vorderer Flügel mit Kopf und Schweif – Summen ≤ SEAM_ROT_LIMIT.
    period: 1800, hover: 6, breathe: 'body', sway: [['wingNear', 0.1], ['wingFar', -0.12], ['tail', 0.06], ['head', 0.04]],
    strike: [['head', -0.12], ['wingNear', 0.12], ['wingFar', -0.18]], lunge: -14,
    raise: [['wingNear', -0.2], ['wingFar', 0.14], ['head', -0.1]], fall: 'dissolve',
  }, 'celestial'),
  // Riesige magische Uhr (Task 22): Zahnradring mit Turmspitze, Zifferblatt aus Glas, zwei frei drehbare Zeiger
  // (Pipeline: free, das Zifferblatt darunter übermalt), Pendel. Im Leerlauf läuft der Minutenzeiger rückwärts, das
  // Pendel schwingt; Wirken = Stundenzeiger dreht zurück, Angriff = Zeiger schnellen vor.
  giant_clock: summonRig('giant_clock', 2.6, [
    cutPart('giant_clock', { id: 'pendant', parent: 'ring', z: 1, shape: 'capsule', color: '#c9a050' }, { pivot: [0.5, 0.13], at: [0, 29], size: [15, 38] }),
    cutPart('giant_clock', { id: 'ring', z: 2, shape: 'ellipse', color: '#c9a050' }, { pivot: [0.5, 0.58], at: [0, -61], size: [62, 69] }),
    cutPart('giant_clock', { id: 'dial', parent: 'ring', z: 3, shape: 'ellipse', color: '#1f6f78' }, { pivot: [0.5, 0.5], at: [0, 0], size: [45, 45] }),
    cutPart('giant_clock', { id: 'handHour', parent: 'dial', z: 4, shape: 'capsule', color: '#e0b860' }, { pivot: [1.05, 1.06], at: [0, 0], size: [12, 9] }),
    cutPart('giant_clock', { id: 'handMinute', parent: 'dial', z: 5, shape: 'capsule', color: '#e0b860' }, { pivot: [0.15, 0.82], at: [0, 0], size: [21, 17] }),
  ], {
    period: 1600, hover: 5, breathe: 'dial', sway: [['pendant', 0.14], ['handHour', 0.05]],
    strike: [['pendant', 0.2]], lunge: -4, raise: [['pendant', -0.16]], fall: 'dissolve',
    extra: {
      idle: [{ t: 0, part: 'handMinute', rot: 0 }, { t: 1600, part: 'handMinute', rot: -Math.PI * 2 }],
      cast: [{ t: 0, part: 'handHour', rot: 0 }, { t: 300, part: 'handHour', rot: -Math.PI }, { t: 600, part: 'handHour', rot: -Math.PI }, { t: 850, part: 'handHour', rot: 0 },
        { t: 0, part: 'handMinute', rot: 0 }, { t: 425, part: 'handMinute', rot: -Math.PI }, { t: 850, part: 'handMinute', rot: 0 }],
      attack: [{ t: 0, part: 'handMinute', rot: 0 }, { t: 330, part: 'handMinute', rot: Math.PI }, { t: 650, part: 'handMinute', rot: 0 },
        { t: 0, part: 'handHour', rot: 0 }, { t: 330, part: 'handHour', rot: Math.PI / 2 }, { t: 650, part: 'handHour', rot: 0 }],
    },
  }, 'chronos'),
};

/**
 * Austrittspunkt je Beschwörung: `head` = woraus Atem/Angriff kommt (Maul des Wyrms, Faust des Titanen, Hand des Wächters,
 * Handfläche der Schattenhand), `body` = Leibmitte. Teil und Lage relativ zu dessen Drehpunkt in Rig-Einheiten (Blick
 * nach rechts; gemessen an den zerlegten Teilen).
 */
const SUMMON_EMIT: Record<string, Record<'head' | 'body', { part: string; at: [number, number] }>> = {
  feuerwyrm: { head: { part: 'head', at: [13, -10] }, body: { part: 'body', at: [0, -35] } },
  frost_titan: { head: { part: 'armR', at: [22, 14] }, body: { part: 'torso', at: [0, -25] } },
  world_tree_guardian: { head: { part: 'armR', at: [5, 29] }, body: { part: 'torso', at: [0, -21] } },
  shadow_hand: { head: { part: 'palm', at: [4, -15] }, body: { part: 'palm', at: [0, -10] } },
  sun_phoenix: { head: { part: 'head', at: [5, -14] }, body: { part: 'body', at: [2, -14] } },
  giant_clock: { head: { part: 'dial', at: [0, 0] }, body: { part: 'dial', at: [0, 0] } },
};

export function summonEmitPoint(key: string, which: 'head' | 'body'): { part: string; at: [number, number] } {
  return (Object.hasOwn(SUMMON_EMIT, key) ? SUMMON_EMIT[key]![which] : null) ?? (which === 'head' ? { part: 'head', at: [10, -10] } : { part: 'body', at: [0, -35] });
}

/**
 * Beschwörungen, die ein Kampf je Schule laden muss (die Signaturzauber der Schule): nur diese Teile werden zu Beginn
 * eines Kampfes geladen (assets.ts, Ruling 16 – je Kampf, nicht alles vorab).
 */
export const SCHOOL_SUMMONS: Readonly<Partial<Record<SchoolKey, readonly string[]>>> = {
  inferno: ['feuerwyrm'], frost: ['frost_titan'], nature: ['world_tree_guardian'], umbra: ['shadow_hand'],
  celestial: ['sun_phoenix'], chronos: ['giant_clock'],
};

export function summonsForSchool(school: string | null | undefined): string[] {
  return school && Object.hasOwn(SCHOOL_SUMMONS, school) ? [...SCHOOL_SUMMONS[school as SchoolKey]!] : [];
}

export function summonRigDef(key: string): EnemyRigDef | null {
  return Object.hasOwn(SUMMON_RIGS, key) ? SUMMON_RIGS[key]! : null;
}

/** Texturschlüssel aller Teile einer Beschwörung (Ladeliste für assets.ts); unbekannt → leer. */
export function summonPartTextures(key: string): string[] {
  return summonRigDef(key)?.parts.map((p) => p.texture) ?? [];
}
