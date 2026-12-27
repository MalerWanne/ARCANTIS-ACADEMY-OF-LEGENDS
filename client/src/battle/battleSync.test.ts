import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../net/api';
import { combatApi } from './combatApi';
import { useCombat } from './combatStore';
import { resetBattleSync, resyncCombat } from './battleSync';
import type { CombatEvent, CombatView } from './types';

const REF = '0b8f4f0e-6a57-4b43-9a53-1f0a8c1f7a11';
const ev = (seq: number): CombatEvent => ({ seq, round: 1, type: 'damage', payload: {} });
const mk = (events: CombatEvent[], extra: Partial<CombatView> = {}): CombatView => ({
  inCombat: true, combatRef: REF, status: 'active', round: 1, stateVersion: 1, events, lastSeq: events.at(-1)?.seq ?? 0,
  you: { slot: 0, hp: 50, hpMax: 50, mana: 10, manaMax: 10, essence: 2, hand: [], deckCount: 3, discardCount: 0, exchangesLeft: 1 },
  ...extra,
});

describe('resyncCombat (Task 26: App-Wechsel, Wiederverbindung)', () => {
  beforeEach(() => {
    useCombat.getState().reset();
    resetBattleSync();
    useCombat.getState().applyResponse(mk([ev(1), ev(2)]));
    useCombat.getState().dequeue(2);
    useCombat.getState().setUi('choosing');
  });
  afterEach(() => vi.restoreAllMocks());

  it('holt mit since=lastSeq und reiht nur verpasste Ereignisse ein', async () => {
    const state = vi.spyOn(combatApi, 'state').mockResolvedValue(mk([ev(3), ev(4)], { round: 2 }));
    useCombat.getState().failAction('Keine Verbindung zum Spielserver.');
    expect(await resyncCombat()).toBe('synced');
    expect(useCombat.getState().error).toBeNull();
    expect(state).toHaveBeenCalledWith(2);
    expect(useCombat.getState().queue.map((e) => e.seq)).toEqual([3, 4]);
    expect(useCombat.getState().view?.round).toBe(2);
  });

  it('zwei Anstöße gleichzeitig (Sichtbarkeit + Verbindung) → eine Anfrage', async () => {
    const state = vi.spyOn(combatApi, 'state').mockResolvedValue(mk([]));
    await Promise.all([resyncCombat(), resyncCombat()]);
    expect(state).toHaveBeenCalledTimes(1);
  });

  it('invalid vom Server → Notausgang (invalidRef), nie ohne diese Antwort', async () => {
    vi.spyOn(combatApi, 'state').mockResolvedValue({ inCombat: true, combatRef: REF, status: 'active', invalid: true } as never);
    expect(useCombat.getState().invalidRef).toBeNull();
    expect(await resyncCombat()).toBe('invalid');
    expect(useCombat.getState().invalidRef).toBe(REF);
  });

  it('Server führt keinen Kampf mehr → neutraler Abschluss', async () => {
    vi.spyOn(combatApi, 'state').mockResolvedValue({ inCombat: false } as never);
    expect(await resyncCombat()).toBe('ended');
    const s = useCombat.getState();
    expect(s.ui).toBe('result');
    expect(s.endedOnServer).toBe(true);
    expect(s.queue).toEqual([]);
  });

  it('offline → nichts geändert, kein Fehlertext', async () => {
    vi.spyOn(combatApi, 'state').mockRejectedValue(new ApiError(0, 'network', 'x'));
    expect(await resyncCombat()).toBe('offline');
    expect(useCombat.getState().error).toBeNull();
    expect(useCombat.getState().ui).toBe('choosing');
  });

  it('während einer eigenen Anfrage (confirming) kein Abgleich – deren Antwort gilt', async () => {
    const state = vi.spyOn(combatApi, 'state');
    useCombat.getState().setUi('confirming');
    expect(await resyncCombat()).toBe('skipped');
    expect(state).not.toHaveBeenCalled();
  });

  it('eigene Aktion beginnt während des Wartens → Antwort verworfen', async () => {
    let release!: (v: CombatView) => void;
    vi.spyOn(combatApi, 'state').mockReturnValue(new Promise((r) => { release = r; }) as never);
    const run = resyncCombat();
    useCombat.getState().setUi('confirming');
    release(mk([ev(3)]));
    expect(await run).toBe('skipped');
    expect(useCombat.getState().queue).toEqual([]);
  });
});

describe('combatStore: Ende vom Server, Notausgang', () => {
  beforeEach(() => useCombat.getState().reset());

  it('beendete Sicht ergänzt die letzte statt sie zu leeren (Teilnehmer bleiben für den Abschluss)', () => {
    useCombat.getState().applyResponse(mk([ev(1)]));
    useCombat.getState().applyResponse({ inCombat: false, combatRef: REF, status: 'aborted', result: 'aborted' } as never);
    const v = useCombat.getState().view;
    expect(v?.inCombat).toBe(false);
    expect(v?.result).toBe('aborted');
    expect(v?.you?.hp).toBe(50);
  });

  it('markInvalid/clearInvalid', () => {
    useCombat.getState().markInvalid(REF);
    expect(useCombat.getState().invalidRef).toBe(REF);
    useCombat.getState().clearInvalid();
    expect(useCombat.getState().invalidRef).toBeNull();
  });

  it('Ereignisse während der Eröffnung: playbackDone führt aus entering nach resolving (Befund: HUD blieb unsichtbar)', () => {
    useCombat.getState().applyResponse(mk([ev(1), ev(2)]));
    expect(useCombat.getState().ui).toBe('entering');
    // Während die Startereignisse laufen, kommt eine Antwort mit weiteren Ereignissen.
    useCombat.getState().applyResponse(mk([ev(1), ev(2), ev(3)]));
    useCombat.getState().playbackDone(2);
    expect(useCombat.getState().queue.map((e) => e.seq)).toEqual([3]);
    expect(useCombat.getState().ui).toBe('resolving');
    useCombat.getState().playbackDone(1);
    expect(useCombat.getState().ui).toBe('choosing');
  });
});
