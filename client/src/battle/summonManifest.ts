// Rig-Manifest der Beschwörungen aus Spielerzaubern (reine Darstellung, kein Kampfteilnehmer): der Feuerwyrm aus
// „Ruf des Feuerwyrms“. Gleiches Format wie die Gegner (EnemyRigDef, abspielbar mit createEnemyRig); Texturen heißen
// `summon:<key>:<teil>`, Dateien `summons/<key>/<teil>.webp` im Kampfmanifest. Teile und Gelenke stammen aus dem
// Zerlegen von fire_wyrm.png (tools/assets/battle → battleArt.json). Die Choreografie (Task 15) entscheidet, wann und
// wo die Beschwörung erscheint; die Grundanimationen hier sind nur ihr Bewegungsvorrat. Blickrichtung: nach rechts
// (zum Gegner), daher negativer Vorstoß.
import { cutPart, rigAnims, type Motion, type Part } from './enemyManifest';
import type { EnemyRigDef } from './enemyRig';

export function summonPartTexture(key: string, part: string): string {
  return `summon:${key}:${part}`;
}

export function summonPartFile(key: string, part: string): string {
  return `summons/${key}/${part}.webp`;
}

function summonRig(key: string, scale: number, parts: Part[], motion: Motion): EnemyRigDef {
  return { key, school: 'inferno', scale, parts: parts.map((p) => ({ ...p, texture: summonPartTexture(key, p.id) })), anims: rigAnims(motion) };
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
};

export function summonRigDef(key: string): EnemyRigDef | null {
  return Object.hasOwn(SUMMON_RIGS, key) ? SUMMON_RIGS[key]! : null;
}

/** Texturschlüssel aller Teile einer Beschwörung (Ladeliste für assets.ts); unbekannt → leer. */
export function summonPartTextures(key: string): string[] {
  return summonRigDef(key)?.parts.map((p) => p.texture) ?? [];
}
