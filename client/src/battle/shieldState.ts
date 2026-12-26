// Schildblase als Zustandsanzeige (Direktive 08): sichtbar genau dann, wenn der Server einen Schild meldet – aus
// CombatView (Status `shield` am Teilnehmer) oder während der Wiedergabe aus den Ereignissen `status_add` (an),
// `shield_break` (zersplittert) und `status_expire` (läuft ab) mit Schlüssel `shield`. Rein, ohne Phaser; der Client
// rechnet keinen Schildwert und erfindet keinen Bruch.
import type { PlaybackItem } from './eventPlayer';
import type { CombatParticipant } from './types';

/** Statusschlüssel des Schilds (content/statuses.json, Regel `absorb`). */
export const SHIELD_STATUS = 'shield';

export interface ShieldChange { slot: number; on: boolean; how: 'add' | 'break' | 'expire' }

/** Plätze mit aktivem Schild laut Serverstand (nicht besiegte Teilnehmer mit Status `shield`). */
export function shieldSlotsOf(participants: readonly Pick<CombatParticipant, 'slot' | 'defeated' | 'statuses'>[] | undefined): Set<number> {
  const out = new Set<number>();
  for (const p of participants ?? []) {
    if (!p.defeated && (p.statuses ?? []).some((s) => s.key === SHIELD_STATUS)) out.add(p.slot);
  }
  return out;
}

/** Änderung der Schildanzeige durch einen informationstragenden Wiedergabeschritt; null = keine. */
export function shieldChangeOf(item: Pick<PlaybackItem, 'info' | 'params'>): ShieldChange | null {
  if (!item.info) return null;
  const p = item.params;
  if (p.key !== SHIELD_STATUS || typeof p.slot !== 'number' || !Number.isFinite(p.slot)) return null;
  switch (p.feedback) {
    case 'status_add': return { slot: p.slot, on: true, how: 'add' };
    case 'shield_break': return { slot: p.slot, on: false, how: 'break' };
    case 'status_expire': return { slot: p.slot, on: false, how: 'expire' };
    default: return null;
  }
}

/** Plätze mit Schild nach einer Folge von Änderungen (Ausgang: `from`). */
export function applyShieldChanges(from: ReadonlySet<number>, changes: readonly (ShieldChange | null)[]): Set<number> {
  const out = new Set(from);
  for (const c of changes) {
    if (!c) continue;
    if (c.on) out.add(c.slot);
    else out.delete(c.slot);
  }
  return out;
}
