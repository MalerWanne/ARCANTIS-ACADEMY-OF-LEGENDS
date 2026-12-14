// Reine Darstellung der Serverwerte im HUD – hier wird nichts berechnet, was der Server festlegt.
import type { CharacterStats } from '../../net/api';

/** Füllstand 0…1 eines Balkens (Werte vom Server). */
export function barFraction(value: number, max: number): number {
  if (!(max > 0)) return 0;
  return Math.min(1, Math.max(0, value / max));
}

/** Fortschritt innerhalb der aktuellen Stufe (xpLevelStart … xpNext, beides vom Server). */
export function xpFraction(s: Pick<CharacterStats, 'xp' | 'xpLevelStart' | 'xpNext'>): number {
  return barFraction(s.xp - s.xpLevelStart, s.xpNext - s.xpLevelStart);
}

const goldFormat = new Intl.NumberFormat('de-DE');
export function formatGold(gold: number): string {
  return goldFormat.format(gold);
}
