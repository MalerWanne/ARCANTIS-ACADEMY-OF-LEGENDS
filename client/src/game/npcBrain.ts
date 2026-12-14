// Verhalten lebendiger NPCs (rein, getestet in npcBrain.test.ts). Rein kosmetisch und nur im Client:
// Positionen werden nie an den Server geschickt. Der Server prüft die Gesprächsreichweite gegen den ganzen
// Wanderbereich (WorldService::npcInRange), damit ein sichtbar naher NPC immer ansprechbar ist.
import { dirFromDelta, type Dir } from './iso';
import { portalAt, type Area, type MapData } from './map';
import { corridorClear } from './pathfinding';

export type NpcMode = 'idle' | 'walk' | 'face';

/**
 * Zustand eines NPCs. idle = steht (bis until), walk = geht geradlinig zu target (Ankunft um until),
 * face = schaut zur Spielfigur (bis until, verlängert sich, solange sie nah ist).
 */
export interface NpcState { x: number; y: number; dir: Dir; mode: NpcMode; target?: { x: number; y: number }; until: number }

/** Feste Daten eines NPCs: Heimatpunkt mit Blickrichtung, optionaler Wanderbereich (Kacheln), ruhiger Modus. */
export interface NpcSpec { home: { x: number; y: number; dir: Dir }; wander?: Area | undefined; calm?: boolean }

export interface NpcContext {
  /** Zeit in ms (monoton). */
  now: number;
  /** null = Spielfigur nicht anwesend (z. B. vor ihrem Erscheinen in der Ankunftssequenz): kein Hinschauen. */
  player: { x: number; y: number } | null;
  map: MapData;
  rng: () => number;
  /**
   * Heimatpunkt mit Ruherichtung und optionaler Wanderbereich. Pflicht (Erweiterung der Brief-Signatur): NpcState trägt
   * keine Heimat, und ohne sie würde ein NPC nach dem Hinschauen nie in seine Ruherichtung zurückfinden.
   */
  npc: NpcSpec;
}

/** Näher als so viele Kacheln: Der NPC bleibt stehen und schaut zur Spielfigur. */
export const FACE_RANGE = 3;
/** Gehtempo (Kacheln/s) – gemächlich, deutlich langsamer als die Spielfigur (3,2). */
export const NPC_SPEED = 0.9;
/** So lange schaut der NPC noch nach, wenn die Spielfigur weggeht. */
export const FACE_LINGER_MS = 1200;
/** Abstand der Ziele zum Rand des Bereichs und Mindestabstand zu Wänden/Props. */
const EDGE = 0.35;
const CLEARANCE = 0.25;

/** Abstand eines Punkts zum Rechteck (0 innen) – dieselbe Regel nutzt der Server für die Reichweite. */
export function wanderDistance(r: Area, x: number, y: number): number {
  const dx = Math.max(r.x - x, 0, x - (r.x + r.w));
  const dy = Math.max(r.y - y, 0, y - (r.y + r.h));
  return Math.hypot(dx, dy);
}

export function initialNpcState(home: { x: number; y: number; dir: Dir }, now: number): NpcState {
  // Kurze Anfangspause: Beim Betreten einer Karte stehen alle zunächst an ihrem Platz.
  return { x: home.x, y: home.y, dir: home.dir, mode: 'idle', until: now + 2500 };
}

function pause(rng: () => number, calm: boolean): number {
  return (calm ? 4000 : 2200) + rng() * (calm ? 6000 : 4500);
}

/** Geradlinig von a nach b: begehbar mit Abstand zu Wänden/Props und durch keinen Durchgang (Abtastung 0,25). */
function clearWalk(map: MapData, ax: number, ay: number, bx: number, by: number): boolean {
  if (!corridorClear(map, ax, ay, bx, by, CLEARANCE)) return false;
  const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.25));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    if (portalAt(map, ax + (bx - ax) * t, ay + (by - ay) * t)) return false;
  }
  return true;
}

function pickTarget(s: NpcState, r: Area, map: MapData, rng: () => number): { x: number; y: number } | null {
  for (let i = 0; i < 10; i++) {
    const x = r.x + EDGE + rng() * Math.max(0, r.w - 2 * EDGE);
    const y = r.y + EDGE + rng() * Math.max(0, r.h - 2 * EDGE);
    const d = Math.hypot(x - s.x, y - s.y);
    if (d < 1 || d > 4.5) continue;
    if (clearWalk(map, s.x, s.y, x, y)) return { x, y };
  }
  return null;
}

/**
 * Ein Schritt. Gehen ist zeitbasiert ohne eigenes Delta: Auf dem Weg liegt der NPC immer
 * NPC_SPEED × (until − now) vor dem Ziel – gleiche Bahn bei jeder Bildrate.
 */
export function npcStep(state: NpcState, ctx: NpcContext): NpcState {
  const { now, player, map, rng } = ctx;
  const spec = ctx.npc;
  let x = state.x, y = state.y;
  const { mode, dir, until } = state;
  let target = state.target;

  if (mode === 'walk' && target) {
    const left = Math.hypot(target.x - x, target.y - y);
    const remain = Math.max(0, ((until - now) / 1000) * NPC_SPEED);
    if (remain <= 0 || left <= 1e-6) {
      x = target.x; y = target.y;
    } else if (remain < left) {
      const k = remain / left;
      x = target.x - (target.x - x) * k;
      y = target.y - (target.y - y) * k;
    }
  }

  if (player && Math.hypot(player.x - x, player.y - y) < FACE_RANGE) {
    return { x, y, dir: dirFromDelta(player.x - x, player.y - y, dir), mode: 'face', until: now + FACE_LINGER_MS };
  }

  if (mode === 'walk' && target) {
    if (x === target.x && y === target.y) {
      return { x, y, dir, mode: 'idle', until: now + pause(rng, !!spec.calm) };
    }
    return { x, y, dir, mode, target, until };
  }

  if (now < until) return mode === state.mode && x === state.x && y === state.y ? state : { x, y, dir, mode, until };

  // Pause bzw. Nachschauen vorbei.
  if (mode === 'face') {
    // Ohne Wanderbereich zurück in die Heimatrichtung; Wanderer gehen nach einer kurzen Pause weiter.
    return { x, y, dir: spec.wander ? dir : spec.home.dir, mode: 'idle', until: now + pause(rng, !!spec.calm) * 0.5 };
  }
  if (!spec.wander) return { x, y, dir: spec.home.dir, mode: 'idle', until: now + pause(rng, !!spec.calm) };
  target = pickTarget({ x, y, dir, mode, until }, spec.wander, map, rng) ?? undefined;
  if (!target) return { x, y, dir, mode: 'idle', until: now + pause(rng, !!spec.calm) };
  const dist = Math.hypot(target.x - x, target.y - y);
  return { x, y, dir: dirFromDelta(target.x - x, target.y - y, dir), mode: 'walk', target, until: now + (dist / NPC_SPEED) * 1000 };
}
