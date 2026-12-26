import { describe, expect, it } from 'vitest';
import { autoTarget, cardBlockReason, castReadiness, exchangeState, fleeState, PASS_HINT, targetCandidates } from './cardRules';
import type { CardDef, CombatParticipant, CombatView, CombatYou } from '../types';

const you = (o: Partial<CombatYou> = {}): CombatYou => ({
  slot: 0, hp: 80, hpMax: 100, mana: 10, manaMax: 30, essence: 2, hand: [], deckCount: 7, discardCount: 0, exchangesLeft: 1, ...o,
});
const card = (o: Partial<CardDef> = {}): CardDef => ({
  key: 'k', name: 'Karte', school: 'frost', rarity: 'common', essence: 1, mana: 0, accuracy: 95, target: 'enemy', speed: 'normal',
  value: { kind: 'damage', amount: 20 }, effects: [], text: '', ...o,
});
const part = (slot: number, team: 'player' | 'enemy', o: Partial<CombatParticipant> = {}): CombatParticipant => ({
  slot, team, kind: team === 'player' ? 'player' : 'enemy', name: `P${slot}`, school: 'frost', level: 1, hp: 50, hpMax: 50, defeated: false, statuses: [], ...o,
});
const view = (parts: CombatParticipant[], y: CombatYou = you(), o: Partial<CombatView> = {}): CombatView => ({
  inCombat: true, combatRef: 'r', status: 'active', round: 1, stateVersion: 1, you: y, participants: parts, ...o,
});

describe('cardBlockReason', () => {
  it('bezahlbar → null', () => {
    expect(cardBlockReason(card({ essence: 2, mana: 10 }), you())).toBeNull();
  });
  it('Essenz fehlt: Singular und Plural', () => {
    expect(cardBlockReason(card({ essence: 3 }), you({ essence: 2 }))).toBe('1 Essenz fehlt');
    expect(cardBlockReason(card({ essence: 4 }), you({ essence: 2 }))).toBe('2 Essenz fehlen');
  });
  it('Mana fehlt: Singular und Plural', () => {
    expect(cardBlockReason(card({ essence: 1, mana: 11 }), you({ mana: 10 }))).toBe('1 Mana fehlt');
    expect(cardBlockReason(card({ essence: 1, mana: 25 }), you({ mana: 10 }))).toBe('15 Mana fehlen');
  });
  it('beides fehlt: beide Gründe', () => {
    expect(cardBlockReason(card({ essence: 5, mana: 12 }), you({ essence: 2, mana: 10 }))).toBe('3 Essenz fehlen · 2 Mana fehlen');
  });
  it('ohne eigene Sicht → Grund statt Absturz', () => {
    expect(cardBlockReason(card(), null)).toBe('Kein Zustand');
  });
});

describe('Zielwahl', () => {
  const parts = [part(0, 'player'), part(1, 'enemy'), part(2, 'enemy', { defeated: true }), part(3, 'enemy')];
  it('Gegnerzauber: nur lebende Gegner sind Ziele', () => {
    expect(targetCandidates(card({ target: 'enemy' }), view(parts))).toEqual([1, 3]);
  });
  it('Selbstzauber: Ziel automatisch der eigene Platz', () => {
    expect(autoTarget(card({ target: 'self' }), view(parts))).toEqual({ kind: 'slot', slot: 0 });
  });
  it('Verbündeter ohne weitere Verbündete: automatisch selbst', () => {
    expect(autoTarget(card({ target: 'ally' }), view(parts))).toEqual({ kind: 'slot', slot: 0 });
  });
  it('alle Gegner: kein Zielslot nötig', () => {
    expect(autoTarget(card({ target: 'all_enemies' }), view(parts))).toEqual({ kind: 'none' });
  });
  it('genau ein lebender Gegner: automatisch gewählt', () => {
    expect(autoTarget(card(), view([part(0, 'player'), part(1, 'enemy'), part(2, 'enemy', { defeated: true })]))).toEqual({ kind: 'slot', slot: 1 });
  });
  it('mehrere Gegner: Spieler muss wählen', () => {
    expect(autoTarget(card(), view(parts))).toEqual({ kind: 'choose', slots: [1, 3] });
  });
});

describe('castReadiness', () => {
  const parts = [part(0, 'player'), part(1, 'enemy'), part(3, 'enemy')];
  it('ohne Karte: Grund', () => {
    expect(castReadiness(null, null, view(parts))).toEqual({ ok: false, reason: 'Wähle eine Karte' });
  });
  it('nicht bezahlbar: Begründung der Karte', () => {
    expect(castReadiness(card({ essence: 4 }), 1, view(parts))).toEqual({ ok: false, reason: '2 Essenz fehlen' });
  });
  it('Ziel fehlt bei mehreren Gegnern', () => {
    expect(castReadiness(card(), null, view(parts))).toEqual({ ok: false, reason: 'Wähle ein Ziel' });
  });
  it('ungültiges Ziel wird nicht gesendet', () => {
    expect(castReadiness(card(), 0, view(parts))).toEqual({ ok: false, reason: 'Wähle ein Ziel' });
  });
  it('bereit: gesendeter Zielslot (Gegner) bzw. ohne Slot (alle Gegner)', () => {
    expect(castReadiness(card(), 3, view(parts))).toEqual({ ok: true, targetSlot: 3 });
    expect(castReadiness(card({ target: 'all_enemies' }), null, view(parts))).toEqual({ ok: true, targetSlot: null });
    expect(castReadiness(card({ target: 'self' }), null, view(parts))).toEqual({ ok: true, targetSlot: null });
  });
});

describe('Tausch, Aussetzen, Flucht', () => {
  it('Tausch zeigt verbleibende Täusche', () => {
    expect(exchangeState(you({ exchangesLeft: 1 }), true)).toEqual({ enabled: true, left: 1, reason: null });
  });
  it('Tausch bei 0 deaktiviert mit Grund', () => {
    expect(exchangeState(you({ exchangesLeft: 0 }), true)).toEqual({ enabled: false, left: 0, reason: 'Kein Tausch mehr übrig' });
  });
  it('Tausch ohne gewählte Karte deaktiviert mit Grund', () => {
    expect(exchangeState(you({ exchangesLeft: 2 }), false)).toEqual({ enabled: false, left: 2, reason: 'Karte wählen' });
  });
  it('Hinweis zum Aussetzen (Ruling 27: Essenz bleibt)', () => {
    expect(PASS_HINT).toBe('Aussetzen spart Essenz');
  });
  it('Flucht im Tutorial deaktiviert mit Grund, sonst erlaubt', () => {
    expect(fleeState(view([], you(), { kind: 'tutorial' }))).toEqual({ enabled: false, reason: 'Im Tutorial ist keine Flucht möglich' });
    expect(fleeState(view([], you(), { kind: 'pve' }))).toEqual({ enabled: true, reason: null });
  });
});
