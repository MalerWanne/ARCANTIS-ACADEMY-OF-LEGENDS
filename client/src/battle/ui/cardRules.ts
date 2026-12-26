// Anzeige-Regeln der Kartenhand. Nur Anzeige: Begründungen („2 Essenz fehlen“) und Zielvorschläge helfen dem Spieler,
// der Server prüft jede Aktion unabhängig (CombatEngine::validateCast) und kann sie trotzdem ablehnen.
import type { CardDef, CombatView, CombatYou } from '../types';

/** Ruling 27: Aussetzen behält die Essenz für die nächste Runde. */
export const PASS_HINT = 'Aussetzen spart Essenz';

const lack = (n: number, what: string) => `${n} ${what} ${n === 1 ? 'fehlt' : 'fehlen'}`;

/** Grund, warum die Karte gerade nicht gewirkt werden kann; null = bezahlbar. */
export function cardBlockReason(card: CardDef, you: CombatView['you']): string | null {
  if (!you) return 'Kein Zustand';
  const reasons: string[] = [];
  if (card.essence > you.essence) reasons.push(lack(card.essence - you.essence, 'Essenz'));
  if (card.mana > you.mana) reasons.push(lack(card.mana - you.mana, 'Mana'));
  return reasons.length > 0 ? reasons.join(' · ') : null;
}

/** Plätze, die der Spieler für diese Karte wählen darf. */
export function targetCandidates(card: CardDef, view: CombatView): number[] {
  const me = view.you?.slot;
  const myTeam = (view.participants ?? []).find((p) => p.slot === me)?.team ?? 'player';
  const alive = (view.participants ?? []).filter((p) => !p.defeated);
  if (card.target === 'enemy') return alive.filter((p) => p.team !== myTeam).map((p) => p.slot);
  if (card.target === 'ally') return alive.filter((p) => p.team === myTeam).map((p) => p.slot);
  if (card.target === 'self' && me !== undefined) return [me];
  return [];
}

export type AutoTarget = { kind: 'slot'; slot: number } | { kind: 'none' } | { kind: 'choose'; slots: number[] };

/**
 * Ziel ohne Spielerwahl: Selbstzauber → eigener Platz; „alle Gegner“ und Zufallsziele brauchen keinen Slot; bei genau
 * einem möglichen Ziel ist es gewählt. Sonst muss der Spieler tippen.
 */
export function autoTarget(card: CardDef, view: CombatView): AutoTarget {
  if (card.target !== 'enemy' && card.target !== 'ally' && card.target !== 'self') return { kind: 'none' };
  const slots = targetCandidates(card, view);
  if (slots.length === 1) return { kind: 'slot', slot: slots[0] as number };
  if (slots.length === 0) return { kind: 'none' };
  return { kind: 'choose', slots };
}

export type CastReadiness = { ok: true; targetSlot: number | null } | { ok: false; reason: string };

/**
 * Kann „Wirken“ gesendet werden? `targetSlot` ist, was an den Server geht: Gegner- und Verbündetenzauber mit Slot,
 * Selbst- und Flächenzauber ohne (der Server wählt sie selbst).
 */
export function castReadiness(card: CardDef | null, chosen: number | null, view: CombatView): CastReadiness {
  if (!card) return { ok: false, reason: 'Wähle eine Karte' };
  const block = cardBlockReason(card, view.you);
  if (block) return { ok: false, reason: block };
  const auto = autoTarget(card, view);
  if (card.target !== 'enemy' && card.target !== 'ally') return { ok: true, targetSlot: null };
  const slot = auto.kind === 'slot' ? auto.slot : chosen;
  if (slot === null || !targetCandidates(card, view).includes(slot)) return { ok: false, reason: 'Wähle ein Ziel' };
  return { ok: true, targetSlot: slot };
}

export interface ExchangeState { enabled: boolean; left: number; reason: string | null }

export function exchangeState(you: CombatYou | null | undefined, hasSelection: boolean): ExchangeState {
  const left = Math.max(0, you?.exchangesLeft ?? 0);
  if (left === 0) return { enabled: false, left, reason: 'Kein Tausch mehr übrig' };
  if (!hasSelection) return { enabled: false, left, reason: 'Karte wählen' };
  return { enabled: true, left, reason: null };
}

export function fleeState(view: CombatView): { enabled: boolean; reason: string | null } {
  if (view.kind === 'tutorial') return { enabled: false, reason: 'Im Tutorial ist keine Flucht möglich' };
  return { enabled: true, reason: null };
}
