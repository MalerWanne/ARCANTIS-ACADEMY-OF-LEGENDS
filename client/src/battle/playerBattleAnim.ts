// Kampfanimationen der Figuren: welche Animation ein Ereignis auslöst (rigCuesFor, rein) und wie die Spielerfigur
// sie als Zustand des RigActor spielt (Gegner spielen sie direkt über EnemyRig). Nur Ereignisse aus combat_events
// lösen Animationen aus; die Szene erfindet keine.
import type { BattleState } from '../game/rig/animator';
import type { PlaybackItem } from './eventPlayer';
import type { EnemyAnim } from './enemyRig';

export type RigAnim = EnemyAnim | 'victory';

export type RigCue =
  | { kind: 'anim'; slot: number; anim: RigAnim }
  | { kind: 'status'; slot: number; key: string; on: boolean }
  | { kind: 'result'; result: 'victory' | 'defeat' };

/**
 * Zustand der Spielerfigur je Kampfanimation; heal und status haben keine eigene Pose (Zahl, Klang und Statussymbol
 * zeigen es), breathe ist bei Gegnern nur die Ebene unter dem Leerlauf. Die Spielerfigur bleibt unverändert (Ruling 12).
 */
export const PLAYER_STATE: Record<RigAnim, BattleState | null> = {
  idle: 'battle_idle', breathe: null, attack: 'cast', cast: 'cast', hit: 'hit', heal: null, status: null, defeat: 'defeat', victory: 'victory',
};

export interface PlayerRigLike { play(state: BattleState): void; readonly state: string }

/** Spielt eine Kampfanimation auf der Spielerfigur; eine Niederlage wird nicht mehr überschrieben (außer durch Sieg nie). */
export function playPlayerAnim(rig: PlayerRigLike, anim: RigAnim): void {
  const s = PLAYER_STATE[anim];
  if (s === null) return;
  if (rig.state === 'defeat' && s !== 'defeat') return;
  rig.play(s);
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * Animationen eines informationstragenden Wiedergabeschritts (eventPlayer.ts). type = Typ des Ereignisses mit
 * dieser seq. Wirken: Zauber einer Schule → cast, schulloser Angriff (neutral) → attack.
 */
export function rigCuesFor(item: PlaybackItem, type: string | undefined): RigCue[] {
  if (!item.info || !type) return [];
  const p = item.params;
  const slot = num(p.slot);
  switch (type) {
    case 'cast':
      if (slot === null) return [];
      return [{ kind: 'anim', slot, anim: typeof p.school === 'string' && p.school !== '' && p.school !== 'neutral' ? 'cast' : 'attack' }];
    case 'damage':
      return slot === null ? [] : [{ kind: 'anim', slot, anim: 'hit' }];
    case 'heal':
      return slot === null ? [] : [{ kind: 'anim', slot, anim: 'heal' }];
    case 'defeat':
      return slot === null ? [] : [{ kind: 'anim', slot, anim: 'defeat' }];
    case 'status_add':
    case 'status_expire':
      return slot === null || typeof p.key !== 'string' || p.key === '' ? [] : [{ kind: 'status', slot, key: p.key, on: type === 'status_add' }];
    case 'result':
      return p.result === 'victory' || p.result === 'defeat' ? [{ kind: 'result', result: p.result }] : [];
    default:
      return [];
  }
}
