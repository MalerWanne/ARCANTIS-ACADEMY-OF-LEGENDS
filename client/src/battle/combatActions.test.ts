import { beforeEach, describe, expect, it, vi } from 'vitest';

const action = vi.fn();
const exchange = vi.fn();
const flee = vi.fn();
const resume = vi.fn();
vi.mock('./combatApi', () => ({ combatApi: { action: (a: unknown) => action(a), exchange: (a: unknown) => exchange(a), flee: (a: unknown) => flee(a), resume: (a: unknown) => resume(a) } }));

import { ApiError } from '../net/api';
import { combatActions } from './combatActions';
import { useCombat } from './combatStore';
import type { CombatView } from './types';

const REF = '0b8f4f0e-6a57-4b43-9a53-1f0a8c1f7a11';
const v = (o: Partial<CombatView> = {}): CombatView => ({
  inCombat: true, combatRef: REF, status: 'active', round: 3, stateVersion: 7, events: [],
  you: { slot: 0, hp: 50, hpMax: 50, mana: 10, manaMax: 10, essence: 2, hand: [{ id: 'c-1', spell: 'a' }, { id: 'c-2', spell: 'a' }], deckCount: 3, discardCount: 0, exchangesLeft: 1 },
  ...o,
});
const ready = () => { useCombat.getState().applyResponse(v()); useCombat.getState().setUi('choosing'); };

describe('combatActions', () => {
  beforeEach(() => { useCombat.getState().reset(); action.mockReset(); exchange.mockReset(); flee.mockReset(); resume.mockReset(); });

  it('Wirken sendet Karte, Ziel, Runde und Version; Antwort → resolving', async () => {
    ready();
    useCombat.getState().selectCard('c-2');
    action.mockResolvedValue(v({ stateVersion: 8, events: [{ seq: 1, round: 3, type: 'cast', payload: {} }] }));
    expect(await combatActions.cast(1)).toBe(true);
    expect(action).toHaveBeenCalledWith({ combatRef: REF, round: 3, expectedVersion: 7, action: 'cast', cardInstance: 'c-2', targetSlot: 1 });
    expect(useCombat.getState().ui).toBe('resolving');
  });

  it('Wirken ohne Zielslot (Selbst-/Flächenzauber) lässt targetSlot weg', async () => {
    ready();
    useCombat.getState().selectCard('c-1');
    action.mockResolvedValue(v({ stateVersion: 8 }));
    await combatActions.cast(null);
    expect(action.mock.calls[0]?.[0]).not.toHaveProperty('targetSlot');
  });

  it('Aussetzen ohne Karte', async () => {
    ready();
    action.mockResolvedValue(v({ stateVersion: 8 }));
    expect(await combatActions.pass()).toBe(true);
    expect(action).toHaveBeenCalledWith({ combatRef: REF, round: 3, expectedVersion: 7, action: 'pass' });
  });

  it('Flucht über den eigenen Endpunkt mit Referenz und Version', async () => {
    ready();
    flee.mockResolvedValue(v({ stateVersion: 8, status: 'fled', result: 'fled' }));
    expect(await combatActions.flee()).toBe(true);
    expect(flee).toHaveBeenCalledWith({ combatRef: REF, expectedVersion: 7 });
  });

  it('Tausch sendet die gewählte Karte', async () => {
    ready();
    useCombat.getState().selectCard('c-1');
    exchange.mockResolvedValue(v({ stateVersion: 8 }));
    await combatActions.exchange();
    expect(exchange).toHaveBeenCalledWith({ combatRef: REF, round: 3, expectedVersion: 7, cardInstance: 'c-1' });
  });

  it('Netzfehler nach allen Wiederholungen: zurück zur Auswahl mit Meldung, Auswahl bleibt', async () => {
    ready();
    useCombat.getState().selectCard('c-1');
    action.mockRejectedValue(new ApiError(0, 'network', 'x'));
    expect(await combatActions.cast(1)).toBe(false);
    const s = useCombat.getState();
    expect(s.ui).toBe('choosing');
    expect(s.selectedCard).toBe('c-1');
    expect(s.error).toMatch(/Verbindung/);
  });

  it('409 mit Zustand: Servermeldung, Zustand übernommen', async () => {
    ready();
    useCombat.getState().selectCard('c-1');
    action.mockRejectedValue(new ApiError(409, 'insufficient_essence', 'Dafür fehlt dir Essenz.', { state: v({ stateVersion: 9 }) }));
    await combatActions.cast(1);
    const s = useCombat.getState();
    expect(s.ui).toBe('choosing');
    expect(s.error).toBe('Dafür fehlt dir Essenz.');
    expect(s.view?.stateVersion).toBe(9);
  });

  it('keine zweite Anfrage, solange eine läuft', async () => {
    ready();
    let resolve: (x: CombatView) => void = () => undefined;
    action.mockReturnValue(new Promise<CombatView>((r) => { resolve = r; }));
    const first = combatActions.pass();
    expect(await combatActions.pass()).toBe(false);
    expect(await combatActions.flee()).toBe(false);
    resolve(v({ stateVersion: 8 }));
    await first;
    expect(action).toHaveBeenCalledTimes(1);
    expect(flee).not.toHaveBeenCalled();
  });
});
