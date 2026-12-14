// Richtungs-Rig: fünf gezeichnete Ansichten, die drei westlichen Richtungen sind Spiegelungen.
import type { Dir } from '../iso';

export type View = 'n' | 'ne' | 'e' | 'se' | 's';
export const VIEWS: readonly View[] = ['n', 'ne', 'e', 'se', 's'];

export type RigPart = 'body' | 'head' | 'hair' | 'armL' | 'armR' | 'legL' | 'legR' | 'robe' | 'extras';
export const RIG_PARTS: readonly RigPart[] = ['body', 'head', 'hair', 'armL', 'armR', 'legL', 'legR', 'robe', 'extras'];

/** Drehwinkel der Ansicht in Grad: 0 = Blick zum Betrachter, 90 = Profil nach rechts, 180 = Rücken. */
export const VIEW_ANGLE: Record<View, number> = { s: 0, se: 45, e: 90, ne: 135, n: 180 };

const VIEW_OF: Record<Dir, { view: View; flip: boolean }> = {
  n: { view: 'n', flip: false },
  ne: { view: 'ne', flip: false },
  e: { view: 'e', flip: false },
  se: { view: 'se', flip: false },
  s: { view: 's', flip: false },
  sw: { view: 'se', flip: true },
  w: { view: 'e', flip: true },
  nw: { view: 'ne', flip: true },
};

/** Blickrichtung → gezeichnete Ansicht; Westen ist der gespiegelte Osten. */
export function viewForDir(dir: Dir): { view: View; flip: boolean } {
  return VIEW_OF[dir] ?? VIEW_OF.s;
}

/**
 * Zeichenreihenfolge (hinten → vorn). armL/legL ist die linke Körperseite der Figur, in der Frontansicht
 * also rechts im Bild. Ab der Dreiviertelansicht liegt die linke Seite abgewandt und wandert nach hinten.
 */
export const LAYERS: Record<View, readonly RigPart[]> = {
  s: ['legL', 'legR', 'body', 'robe', 'armL', 'armR', 'head', 'hair', 'extras'],
  se: ['armL', 'legL', 'legR', 'body', 'robe', 'armR', 'head', 'hair', 'extras'],
  e: ['armL', 'legL', 'legR', 'body', 'robe', 'armR', 'head', 'hair', 'extras'],
  ne: ['armL', 'legL', 'legR', 'body', 'robe', 'armR', 'head', 'hair', 'extras'],
  n: ['legL', 'legR', 'body', 'robe', 'armL', 'armR', 'head', 'hair', 'extras'],
};

/** Registry-Schlüssel: Teil-Lagen aller Figuren (owner → RigLayouts), gesetzt von createGame. */
export const RIGS_REGISTRY = 'rigs';

/** Texturschlüssel eines Teils; owner ohne Doppelpunkt (z. B. "player", "npc-liora"). */
export function rigTextureKey(owner: string, view: View, part: RigPart): string {
  return `rig:${owner}:${view}:${part}`;
}

/** Rahmen der Figur (wie die Paperdoll): 200 × 300, Fußpunkt (100, FOOT_Y). */
export const FRAME_W = 200;
export const FRAME_H = 300;
export const FOOT_X = 100;
export const FOOT_Y = 290;

/**
 * Lage eines Teils im Figurenrahmen: Ausschnitt (x, y, w, h) und Drehpunkt (px, py), beides in
 * Rahmenkoordinaten. Ein Bild des Teils wird mit origin ((px−x)/w, (py−y)/h) an Fußpunkt + (px−FOOT_X, py−FOOT_Y) gesetzt.
 */
export interface PartLayout { x: number; y: number; w: number; h: number; px: number; py: number }
