import { beforeEach, describe, expect, it } from 'vitest';
import { ApiError } from '../net/api';
import { useCombat } from './combatStore';
import type { CardDef, CombatEvent, CombatView } from './types';

const REF = '0b8f4f0e-6a57-4b43-9a53-1f0a8c1f7a11';
const ev = (seq: number, type: CombatEvent['type'] = 'damage'): CombatEvent => ({ seq, round: 1, type, payload: {} });
const mk = (events: CombatEvent[], extra: Partial<CombatView> = {}): CombatView => ({
  inCombat: true, combatRef: REF, status: 'active', round: 1, stateVersion: 1, events, lastSeq: events.at(-1)?.seq ?? 0,
  you: { slot: 0, hp: 50, hpMax: 50, mana: 10, manaMax: 10, essence: 2, hand: [{ id: 'c-1', spell: 'a' }], deckCount: 3, discardCount: 0, exchangesLeft: 1 },
  ...extra,
});
const card: CardDef = { key: 'a', name: 'A', school: 'frost', rarity: 'common', essence: 1, mana: 0, accuracy: 100, target: 'enemy', speed: 'normal', value: { kind: 'damage', amount: 5 }, effects: [], text: '' };

describe('useCombat', () => {
  beforeEach(() => useCombat.getState().reset());

  it('erste Antwort: Ereignisse eingereiht, ui entering', () => {
    useCombat.getState().applyResponse(mk([ev(1), ev(2)]));
    const s = useCombat.getState();
    expect(s.queue.map((e) => e.seq)).toEqual([1, 2]);
    expect(s.lastSeq).toBe(2);
    expect(s.ui).toBe('entering');
  });

  it('verwirft Ereignisse mit bekannter seq (doppelte Antwort nach Wiederholung)', () => {
    const { applyResponse } = useCombat.getState();
    applyResponse(mk([ev(1), ev(2)]));
    applyResponse(mk([ev(1), ev(2), ev(3)]));
    applyResponse(mk([ev(2), ev(3)]));
    expect(useCombat.getState().queue.map((e) => e.seq)).toEqual([1, 2, 3]);
  });

  it('bereits abgespielte (dequeued) Ereignisse kommen nicht zurück', () => {
    const { applyResponse, dequeue } = useCombat.getState();
    applyResponse(mk([ev(1), ev(2)]));
    dequeue(2);
    applyResponse(mk([ev(1), ev(2), ev(3)]));
    expect(useCombat.getState().queue.map((e) => e.seq)).toEqual([3]);
  });

  it('ui: Bestätigung -> confirming, erst die Antwort -> resolving', () => {
    const st = useCombat.getState();
    st.applyResponse(mk([ev(1)]));
    st.setUi('choosing');
    st.selectCard('c-1');
    st.selectTarget(1);
    expect(st.confirm()).toBe(true);
    expect(useCombat.getState().ui).toBe('confirming');
    expect(useCombat.getState().pending).toBe('cast');
    useCombat.getState().applyActionResponse(mk([ev(1), ev(2)], { stateVersion: 2 }));
    const s = useCombat.getState();
    expect(s.ui).toBe('resolving');
    expect(s.pending).toBeNull();
    expect(s.selectedCard).toBeNull();
  });

  it('Delta (since) während confirming kippt nicht vorzeitig auf resolving', () => {
    const st = useCombat.getState();
    st.applyResponse(mk([ev(1)]));
    st.setUi('choosing');
    st.selectCard('c-1');
    st.confirm();
    useCombat.getState().applyResponse(mk([ev(2)], { stateVersion: 2 }));
    expect(useCombat.getState().ui).toBe('confirming');
    expect(useCombat.getState().selectedCard).toBe('c-1');
    useCombat.getState().applyActionResponse(mk([ev(3)], { stateVersion: 3 }));
    expect(useCombat.getState().ui).toBe('resolving');
    expect(useCombat.getState().queue.map((e) => e.seq)).toEqual([1, 2, 3]);
  });

  it('Aussetzen und Flucht brauchen keine Karte; Tausch braucht eine', () => {
    const st = useCombat.getState();
    st.applyResponse(mk([]));
    st.setUi('choosing');
    expect(st.confirm('exchange')).toBe(false);
    expect(useCombat.getState().ui).toBe('choosing');
    expect(useCombat.getState().confirm('pass')).toBe(true);
    expect(useCombat.getState().pending).toBe('pass');
    useCombat.getState().failAction('Netz weg');
    expect(useCombat.getState().ui).toBe('choosing');
    expect(useCombat.getState().error).toBe('Netz weg');
    expect(useCombat.getState().confirm('flee')).toBe(true);
    expect(useCombat.getState().error).toBeNull();
  });

  it('confirm geht nur aus choosing (keine zweite Aktion während der Antwort)', () => {
    const st = useCombat.getState();
    st.applyResponse(mk([]));
    st.setUi('choosing');
    expect(st.confirm('pass')).toBe(true);
    expect(useCombat.getState().confirm('flee')).toBe(false);
    expect(useCombat.getState().pending).toBe('pass');
  });

  it('shown folgt erst nach dem Abspielen; playbackDone wählt choosing oder result', () => {
    const st = useCombat.getState();
    st.applyResponse(mk([ev(1)], { you: { ...mk([]).you!, hp: 50 } }));
    expect(useCombat.getState().shown?.you?.hp).toBe(50);
    st.setUi('choosing');
    st.confirm('pass');
    useCombat.getState().applyActionResponse(mk([ev(1), ev(2)], { stateVersion: 2, you: { ...mk([]).you!, hp: 30 } }));
    expect(useCombat.getState().shown?.you?.hp).toBe(50);
    useCombat.getState().playbackDone(2);
    let s = useCombat.getState();
    expect(s.shown?.you?.hp).toBe(30);
    expect(s.ui).toBe('choosing');
    expect(s.queue).toEqual([]);
    st.confirm('flee');
    useCombat.getState().applyActionResponse(mk([ev(3, 'flee'), ev(4, 'result')], { stateVersion: 3, status: 'fled', result: 'fled' }));
    useCombat.getState().playbackDone(2);
    s = useCombat.getState();
    expect(s.ui).toBe('result');
  });

  it('confirm ohne gewählte Karte tut nichts', () => {
    const st = useCombat.getState();
    st.applyResponse(mk([]));
    st.setUi('choosing');
    expect(st.confirm()).toBe(false);
    expect(useCombat.getState().ui).toBe('choosing');
  });

  it('409 stale_state: Zustand übernommen, nur neue Ereignisse eingereiht, zurück zur Auswahl', () => {
    const st = useCombat.getState();
    st.applyResponse(mk([ev(1), ev(2)]));
    st.dequeue(2);
    st.setUi('choosing');
    st.selectCard('c-1');
    st.confirm();
    const fresh = mk([ev(2), ev(3), ev(4)], { stateVersion: 5, round: 2 });
    const handled = useCombat.getState().applyError(new ApiError(409, 'stale_state', 'alt', { state: fresh }));
    const s = useCombat.getState();
    expect(handled).toBe(true);
    expect(s.view?.stateVersion).toBe(5);
    expect(s.queue.map((e) => e.seq)).toEqual([3, 4]);
    expect(s.ui).toBe('resolving');
  });

  it('409 ohne neue Ereignisse: zurück zu choosing, Auswahl bleibt nicht stehen wenn ressourcenlos', () => {
    const st = useCombat.getState();
    st.applyResponse(mk([ev(1)]));
    st.dequeue(1);
    st.setUi('choosing');
    st.selectCard('c-1');
    st.confirm();
    useCombat.getState().applyError(new ApiError(409, 'insufficient_essence', 'x', { state: mk([ev(1)]) }));
    expect(useCombat.getState().ui).toBe('choosing');
  });

  it('applyError ohne state meldet false und ändert nichts', () => {
    const st = useCombat.getState();
    st.applyResponse(mk([ev(1)]));
    expect(useCombat.getState().applyError(new ApiError(404, 'not_in_combat', 'x'))).toBe(false);
    expect(useCombat.getState().applyError(new Error('x'))).toBe(false);
    expect(useCombat.getState().lastSeq).toBe(1);
  });

  it('Delta ohne cards behält die Kartendefinitionen', () => {
    const st = useCombat.getState();
    st.applyResponse(mk([ev(1)], { cards: { a: { ...card } } }));
    useCombat.getState().applyResponse(mk([ev(2)]));
    expect(useCombat.getState().view?.cards?.a?.name).toBe('A');
  });

  it('anderer Kampf setzt die Folge zurück', () => {
    const st = useCombat.getState();
    st.applyResponse(mk([ev(1), ev(2), ev(3)]));
    useCombat.getState().applyResponse({ ...mk([ev(1)]), combatRef: '1b8f4f0e-6a57-4b43-9a53-1f0a8c1f7a22' });
    expect(useCombat.getState().queue.map((e) => e.seq)).toEqual([1]);
  });

  it('Store hat keine Setter für hp/essence; Werte stammen unverändert aus der Sicht', () => {
    const keys = Object.keys(useCombat.getState());
    expect(keys.filter((k) => /hp|essence|mana|damage/i.test(k))).toEqual([]);
    const v = mk([ev(1)]);
    useCombat.getState().applyResponse(v);
    expect(useCombat.getState().view?.you?.hp).toBe(50);
    expect(useCombat.getState().view?.you?.essence).toBe(2);
  });

  it('markPlayed: HUD (shown) übernimmt den LP-Stand des abgespielten Ereignisses, sonst nichts', () => {
    const parts = [
      { slot: 0, team: 'player' as const, kind: 'player', name: 'Du', school: 'inferno', level: 1, hp: 50, hpMax: 50, defeated: false, statuses: [] },
      { slot: 1, team: 'enemy' as const, kind: 'pve', name: 'Puppe', school: 'neutral', level: 1, hp: 115, hpMax: 115, defeated: false, statuses: [] },
    ];
    const { applyResponse, applyActionResponse, confirm, selectCard, markPlayed } = useCombat.getState();
    applyResponse(mk([], { participants: parts }));
    useCombat.getState().playbackDone(0);
    selectCard('c-1');
    confirm('cast');
    const hit: CombatEvent = { seq: 2, round: 1, type: 'damage', payload: { target: 1, amount: 40, hp: 75 } };
    const self: CombatEvent = { seq: 3, round: 1, type: 'damage', payload: { target: 0, amount: 5, hp: 45 } };
    const cast: CombatEvent = { seq: 1, round: 1, type: 'cast', payload: { target: 1, hp: 1 } };
    applyActionResponse(mk([cast, hit, self], { participants: [{ ...parts[0]!, hp: 45 }, { ...parts[1]!, hp: 75 }], you: { ...mk([]).you!, hp: 45 } }));
    expect(useCombat.getState().shown?.participants?.[1]?.hp).toBe(115);
    markPlayed(1); // cast trägt keinen LP-Stand
    markPlayed(99); // unbekannt
    expect(useCombat.getState().shown?.participants?.[1]?.hp).toBe(115);
    markPlayed(2);
    expect(useCombat.getState().shown?.participants?.[1]?.hp).toBe(75);
    expect(useCombat.getState().shown?.you?.hp).toBe(50);
    markPlayed(3);
    expect(useCombat.getState().shown?.participants?.[0]?.hp).toBe(45);
    expect(useCombat.getState().shown?.you?.hp).toBe(45);
  });

  it('markPlayed: Statuschips folgen status_add / shield_break / status_expire aus der Payload', () => {
    const shield = { key: 'shield', turns: 2, stacks: 1 };
    const parts = [
      { slot: 0, team: 'player' as const, kind: 'player', name: 'Du', school: 'inferno', level: 3, hp: 50, hpMax: 50, defeated: false, statuses: [shield] },
      { slot: 1, team: 'enemy' as const, kind: 'pve', name: 'Geist', school: 'inferno', level: 1, hp: 65, hpMax: 105, defeated: false, statuses: [] },
    ];
    const { applyResponse, applyActionResponse, confirm, selectCard, markPlayed } = useCombat.getState();
    applyResponse(mk([], { participants: parts }));
    useCombat.getState().playbackDone(0);
    selectCard('c-1');
    confirm('cast');
    const brk: CombatEvent = { seq: 2, round: 1, type: 'shield_break', payload: { target: 0, key: 'shield' } };
    const burn: CombatEvent = { seq: 3, round: 1, type: 'status_add', payload: { target: 1, key: 'burn', turns: 2, stacks: 1, value: 6 } };
    const again: CombatEvent = { seq: 4, round: 1, type: 'status_add', payload: { target: 1, key: 'burn', turns: 3, stacks: 2, value: 6 } };
    const gone: CombatEvent = { seq: 5, round: 1, type: 'status_expire', payload: { target: 1, key: 'burn' } };
    const bad: CombatEvent = { seq: 6, round: 1, type: 'status_add', payload: { target: 1, key: 'stun' } };
    applyActionResponse(mk([brk, burn, again, gone, bad], { participants: [{ ...parts[0]!, statuses: [] }, parts[1]!] }));
    const st = (slot: number) => useCombat.getState().shown?.participants?.find((p) => p.slot === slot)?.statuses;
    expect(st(0)).toEqual([shield]);
    markPlayed(2);
    expect(st(0)).toEqual([]);
    markPlayed(3);
    expect(st(1)).toEqual([{ key: 'burn', turns: 2, stacks: 1 }]);
    markPlayed(4);
    expect(st(1)).toEqual([{ key: 'burn', turns: 3, stacks: 2 }]);
    markPlayed(6); // ohne turns/stacks: nichts erfinden
    expect(st(1)).toEqual([{ key: 'burn', turns: 3, stacks: 2 }]);
    markPlayed(5);
    expect(st(1)).toEqual([]);
  });

  it('Zaubernamen aus Ereignissen sammeln sich über Antworten (auch Deltas), ein neuer Kampf beginnt leer', () => {
    const { applyResponse } = useCombat.getState();
    applyResponse(mk([ev(1)], { spellNames: { 'enemy.a': 'Stoß' } }));
    applyResponse(mk([ev(2)], { spellNames: { 'enemy.b': 'Polster' } }));
    expect(useCombat.getState().view?.spellNames).toEqual({ 'enemy.a': 'Stoß', 'enemy.b': 'Polster' });
    // PHP liefert eine leere Tabelle als Liste: zählt als „keine Namen“.
    applyResponse(mk([ev(3)], { spellNames: [] as unknown as Record<string, string> }));
    expect(useCombat.getState().view?.spellNames).toEqual({ 'enemy.a': 'Stoß', 'enemy.b': 'Polster' });
    applyResponse({ ...mk([ev(1)]), combatRef: '1b8f4f0e-6a57-4b43-9a53-1f0a8c1f7a11' });
    expect(useCombat.getState().view?.spellNames).toEqual({});
  });

  it('revealHand: neue Karten schon beim eigenen Ziehen, bevor der Zug ganz abgespielt ist', () => {
    const s0 = useCombat.getState();
    s0.applyResponse(mk([], { cards: { a: card } }));
    s0.playbackDone(0);
    expect(useCombat.getState().ui).toBe('choosing');
    useCombat.getState().selectCard('c-1');
    expect(useCombat.getState().confirm('cast')).toBe(true);
    const next = mk([ev(5, 'cast'), ev(6, 'round_start'), ev(7, 'draw')], {
      you: { slot: 0, hp: 50, hpMax: 50, mana: 10, manaMax: 10, essence: 1, hand: [{ id: 'c-2', spell: 'a' }, { id: 'c-3', spell: 'a' }], deckCount: 1, discardCount: 1, exchangesLeft: 1 },
    });
    useCombat.getState().applyActionResponse(next);
    expect(useCombat.getState().ui).toBe('resolving');
    expect(useCombat.getState().shown?.you?.hand.map((c) => c.id)).toEqual(['c-1']);
    useCombat.getState().revealHand();
    const r = useCombat.getState();
    expect(r.handRevealed).toBe(true);
    expect(r.shown?.you?.hand.map((c) => c.id)).toEqual(['c-2', 'c-3']);
    expect(r.shown?.you?.deckCount).toBe(1);
    // LP und Essenz folgen weiterhin erst dem Ende der Wiedergabe.
    expect(r.shown?.you?.essence).toBe(2);
    expect(r.ui).toBe('resolving');
    r.playbackDone(3);
    expect(useCombat.getState().handRevealed).toBe(false);
    expect(useCombat.getState().ui).toBe('choosing');
  });

  it('revealHand nach Kampfende ändert nichts', () => {
    useCombat.getState().applyResponse(mk([ev(1)], { result: 'victory' }));
    useCombat.getState().revealHand();
    expect(useCombat.getState().handRevealed).toBe(false);
  });
});
