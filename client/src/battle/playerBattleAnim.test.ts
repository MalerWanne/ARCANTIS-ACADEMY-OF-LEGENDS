import { describe, expect, it } from 'vitest';
import { PLAYER_STATE, playPlayerAnim, rigCuesFor } from './playerBattleAnim';
import type { PlaybackItem } from './eventPlayer';

const info = (params: Record<string, unknown>, kind: PlaybackItem['kind'] = 'banner'): PlaybackItem => ({ seq: 1, group: 0, at: 0, dur: 300, kind, params, info: true });

describe('rigCuesFor', () => {
  it('Wirken mit Schule → cast, schulloser Angriff → attack', () => {
    expect(rigCuesFor(info({ slot: 2, school: 'frost' }), 'cast')).toEqual([{ kind: 'anim', slot: 2, anim: 'cast' }]);
    expect(rigCuesFor(info({ slot: 2, school: 'neutral' }), 'cast')).toEqual([{ kind: 'anim', slot: 2, anim: 'attack' }]);
    expect(rigCuesFor(info({ slot: 2 }), 'cast')).toEqual([{ kind: 'anim', slot: 2, anim: 'attack' }]);
  });

  it('Schaden → hit, Heilung → heal, Niederlage → defeat; Statusende nimmt die Farbe zurück', () => {
    expect(rigCuesFor(info({ slot: 1, tone: 'damage' }, 'number'), 'damage')).toEqual([{ kind: 'anim', slot: 1, anim: 'hit' }]);
    expect(rigCuesFor(info({ slot: 1, tone: 'heal' }, 'number'), 'heal')).toEqual([{ kind: 'anim', slot: 1, anim: 'heal' }]);
    expect(rigCuesFor(info({ slot: 1 }), 'defeat')).toEqual([{ kind: 'anim', slot: 1, anim: 'defeat' }]);
    expect(rigCuesFor(info({ slot: 1, key: 'chilled' }, 'status_icon'), 'status_expire')).toEqual([{ kind: 'status', slot: 1, key: 'chilled', on: false }]);
  });

  it('ohne Ziel, ohne Typ oder bei anderen Ereignissen nichts (Treffer/Verfehlt zeigen Zahl und Text)', () => {
    expect(rigCuesFor(info({ text: 'x' }), 'damage')).toEqual([]);
    expect(rigCuesFor(info({ slot: 1 }), undefined)).toEqual([]);
    expect(rigCuesFor(info({ slot: 1 }), 'hit')).toEqual([]);
    expect(rigCuesFor(info({ slot: 1 }), 'miss')).toEqual([]);
    expect(rigCuesFor(info({ result: 'fled' }), 'result')).toEqual([]);
  });
});

describe('playPlayerAnim', () => {
  const rig = () => { const r = { state: 'battle_idle', calls: [] as string[], play(s: string) { r.calls.push(s); r.state = s; } }; return r; };

  it('Angriff und Wirken → cast, Treffer → hit, Heilung ohne eigene Pose', () => {
    const r = rig();
    playPlayerAnim(r, 'attack');
    playPlayerAnim(r, 'hit');
    playPlayerAnim(r, 'heal');
    expect(r.calls).toEqual(['cast', 'hit']);
    expect(PLAYER_STATE.idle).toBe('battle_idle');
  });

  it('nach der Niederlage bleibt die Figur am Boden', () => {
    const r = rig();
    playPlayerAnim(r, 'defeat');
    playPlayerAnim(r, 'hit');
    playPlayerAnim(r, 'victory');
    expect(r.calls).toEqual(['defeat']);
  });
});
