import { describe, expect, it, vi } from 'vitest';
import type { GraphicsProfile } from '../state/graphicsProfile';
import { groupEvents, planDuration, planPlayback, type PlaybackContext, type PlaybackItem } from './eventPlayer';
import type { CombatEvent, CombatEventType } from './types';
import { parseChoreography, type Choreography } from './vfx/choreography';
import fallbackJson from './vfx/_fallback.json';

let seq = 0;
const ev = (type: CombatEventType | string, payload: Record<string, unknown> = {}, round = 1): CombatEvent => ({ seq: ++seq, round, type: type as CombatEventType, payload });

const fallback = parseChoreography(fallbackJson);
const sig = (full: number, short: number): Choreography => parseChoreography({
  key: 'inferno.meteor', signature: true,
  full: [{ kind: 'rune_circle', at: 0, dur: 1000, params: {} }, { kind: 'camera_zoom', at: 0, dur: 800, params: {} }, { kind: 'wait_for_event', at: 3000, dur: 0, params: {} }, { kind: 'shake', at: 3000, dur: 500, params: {} }, { kind: 'beam', at: 3000, dur: full - 3000, params: {} }],
  short: [{ kind: 'beam', at: 0, dur: short, params: {} }, { kind: 'wait_for_event', at: 800, dur: 0, params: {} }],
});

const ctx = (o: Partial<PlaybackContext> = {}): PlaybackContext => ({
  speed: 1, profile: 'high', reducedMotion: false, choreos: new Map([['_fallback', fallback]]), onUnknownEvent: () => undefined, ...o,
});

const round = (): CombatEvent[] => [
  ev('round_start', { round: 1 }), ev('essence_gain', { slot: 0, amount: 1, essence: 3 }),
  ev('cast', { actor: 0, spell: 'inferno.glutfunke', school: 'inferno', target: 1, resonance: 0 }),
  ev('hit', { actor: 0, target: 1 }), ev('damage', { source: 0, target: 1, amount: 12, school: 'inferno', hp: 38 }),
  ev('status_add', { target: 1, key: 'burn', turns: 2, stacks: 1, value: 3, school: 'inferno', source: 0, refreshed: false }),
  ev('cast', { actor: 1, spell: 'enemy.stoss', school: 'neutral', target: 0, resonance: 0 }),
  ev('miss', { actor: 1, target: 0, reason: 'roll' }),
];

const info = (items: PlaybackItem[]) => items.filter((i) => i.info);
const fx = (items: PlaybackItem[]) => items.filter((i) => !i.info);

describe('groupEvents', () => {
  it('beginnt bei cast oder round_start eine neue Gruppe', () => {
    const g = groupEvents(round());
    expect(g.map((x) => x.map((e) => e.type))).toEqual([
      ['round_start', 'essence_gain'],
      ['cast', 'hit', 'damage', 'status_add'],
      ['cast', 'miss'],
    ]);
  });

  it('sortiert nach seq und kommt mit leerer Liste klar', () => {
    const [a, b] = [ev('cast'), ev('hit')];
    expect(groupEvents([b, a])[0]?.map((e) => e.seq)).toEqual([a.seq, b.seq]);
    expect(groupEvents([])).toEqual([]);
    expect(planPlayback([], ctx())).toEqual([]);
  });
});

describe('planPlayback', () => {
  it('Gruppen laufen nacheinander, Zahlen folgen dem Treffermoment', () => {
    const events = round();
    const items = planPlayback(events, ctx());
    const groupStart = (g: number) => Math.min(...items.filter((i) => i.group === g).map((i) => i.at));
    expect(groupStart(0)).toBe(0);
    expect(groupStart(1)).toBeGreaterThan(groupStart(0));
    expect(groupStart(2)).toBeGreaterThan(groupStart(1));
    const dmg = items.find((i) => i.info && i.params.tone === 'damage');
    const wait = items.find((i) => i.kind === 'wait_for_event' && i.group === 1);
    expect(dmg?.params.text).toBe('−12');
    expect(dmg?.at).toBeGreaterThanOrEqual(wait?.at ?? Infinity);
  });

  it('jedes Ereignis erzeugt auf jeder Stufe mindestens ein Informationselement', () => {
    const all: CombatEvent[] = [
      ev('round_start'), ev('essence_gain', { slot: 0, amount: 2 }), ev('draw', { slot: 0, count: 2 }), ev('mercy_draw', { slot: 0 }),
      ev('exchange', { slot: 0 }), ev('cast', { actor: 0, spell: 'a.b', target: 1 }), ev('hit', { target: 1 }), ev('miss', { target: 1, reason: 'roll' }),
      ev('crit', { target: 1 }), ev('damage', { target: 1, amount: 5 }), ev('absorb', { target: 1, amount: 2 }), ev('heal', { target: 0, amount: 4 }),
      ev('status_add', { target: 1, key: 'burn' }), ev('status_tick', { target: 1, key: 'burn' }), ev('status_expire', { target: 1, key: 'burn' }),
      ev('reaction', { key: 'wildfire', target: 1 }), ev('summon', { slot: 3, name: 'Kristall' }), ev('shield_break', { target: 1, key: 'rune_shield' }),
      ev('phase_change', { slot: 1, to: 2, name: 'Erwacht' }), ev('announce', { actor: 1, spell: 'urteil' }), ev('defeat', { slot: 1 }), ev('flee', { slot: 0 }),
      ev('pause'), ev('resume'), ev('timeout'), ev('result', { result: 'victory' }), ev('reward', { xp: 5, gold: 2 }),
      ev('status_resist', { target: 1, status: 'stun', reason: 'immune' }), ev('announce_cancel', { source: 1, spell: 'urteil', reason: 'stunned' }),
    ];
    const unknown = vi.fn();
    for (const profile of ['low', 'high', 'ultra'] as GraphicsProfile[]) {
      for (const reducedMotion of [false, true]) {
        for (const speed of [1, 2, 'short'] as const) {
          const items = planPlayback(all, ctx({ profile, reducedMotion, speed, onUnknownEvent: unknown }));
          for (const e of all) {
            const mine = info(items).filter((i) => i.seq === e.seq);
            expect(mine.length, `${e.type} ${profile}/${reducedMotion}/${speed}`).toBeGreaterThanOrEqual(1);
            expect(mine.every((i) => ['number', 'status_icon', 'banner'].includes(i.kind))).toBe(true);
          }
        }
      }
    }
    expect(unknown).not.toHaveBeenCalled();
  });

  it('Status und Reaktionen tragen deutsche Namen statt Rohschlüssel', () => {
    const items = planPlayback([ev('status_add', { target: 1, key: 'burn' }), ev('reaction', { key: 'wildfire', target: 1 })], ctx());
    expect(info(items).find((i) => i.kind === 'status_icon')?.params.label).toBe('Verbrennung');
    expect(info(items).find((i) => i.kind === 'banner')?.params.text).toBe('Reaktion: Wildfeuer');
  });

  it('low behält alle Zahlen und Symbole, lässt aber High-Effekte weg', () => {
    const events = round();
    const low = planPlayback(events, ctx({ profile: 'low' }));
    const high = planPlayback(events, ctx({ profile: 'high' }));
    expect(info(low).map((i) => [i.seq, i.kind, i.params])).toEqual(info(high).map((i) => [i.seq, i.kind, i.params]));
    expect(fx(low).length).toBeLessThan(fx(high).length);
    expect(fx(low).some((i) => i.kind === 'particles' || i.kind === 'flash')).toBe(false);
    expect(info(low).some((i) => i.kind === 'status_icon')).toBe(true);
  });

  it('reducedMotion entfernt Wackeln, Zeitlupe und Kamerabewegung, behält Information', () => {
    const choreos = new Map<string, Choreography>([['inferno.meteor', sig(6000, 2500)], ['_fallback', fallback]]);
    const events = [ev('cast', { actor: 0, spell: 'inferno.meteor', target: 1 }), ev('damage', { target: 1, amount: 40 })];
    const normal = planPlayback(events, ctx({ choreos, profile: 'ultra' }));
    const calm = planPlayback(events, ctx({ choreos, profile: 'ultra', reducedMotion: true }));
    expect(normal.some((i) => i.kind === 'shake' || i.kind === 'camera_zoom')).toBe(true);
    expect(calm.some((i) => ['shake', 'slowmo', 'camera_zoom', 'camera_focus'].includes(i.kind))).toBe(false);
    expect(calm.some((i) => i.kind === 'beam')).toBe(true);
    expect(info(calm).map((i) => i.params.text)).toEqual(info(normal).map((i) => i.params.text));
  });

  it('hält die Dauerobergrenzen ein (Signatur 6,0/2,5 s, normal 2,0/1,0 s)', () => {
    const choreos = new Map<string, Choreography>([['inferno.meteor', sig(6000, 2500)], ['_fallback', fallback]]);
    const signature = [ev('cast', { actor: 0, spell: 'inferno.meteor', target: 1 })];
    const normal = [ev('cast', { actor: 0, spell: 'unbekannt.zauber', target: 1 })];
    const end = (items: PlaybackItem[]) => Math.max(...fx(items).map((i) => i.at + i.dur));
    expect(end(planPlayback(signature, ctx({ choreos })))).toBeLessThanOrEqual(6000);
    expect(end(planPlayback(signature, ctx({ choreos, speed: 'short' })))).toBeLessThanOrEqual(2500);
    expect(end(planPlayback(normal, ctx({ choreos })))).toBeLessThanOrEqual(2000);
    expect(end(planPlayback(normal, ctx({ choreos, speed: 'short' })))).toBeLessThanOrEqual(1000);
  });

  it('2× halbiert die Zeiten, Kurz nutzt die kurze Variante', () => {
    const events = round();
    const one = planDuration(planPlayback(events, ctx()));
    const two = planDuration(planPlayback(events, ctx({ speed: 2 })));
    const short = planDuration(planPlayback(events, ctx({ speed: 'short' })));
    expect(two).toBeCloseTo(one / 2, 5);
    expect(short).toBeLessThan(one);
  });

  it('unbekannter Zauber nutzt _fallback, bekannter seine eigene Choreografie', () => {
    const own = parseChoreography({ key: 'frost.splitter', full: [{ kind: 'beam', at: 0, dur: 300, params: {} }], short: [{ kind: 'beam', at: 0, dur: 100, params: {} }] });
    const choreos = new Map<string, Choreography>([['frost.splitter', own], ['_fallback', fallback]]);
    const a = planPlayback([ev('cast', { spell: 'frost.splitter' })], ctx({ choreos }));
    const b = planPlayback([ev('cast', { spell: 'nirgends.zauber' })], ctx({ choreos }));
    expect(fx(a).map((i) => i.kind)).toEqual(['beam']);
    expect(fx(b).some((i) => i.kind === 'projectile')).toBe(true);
  });

  it('ohne jede Choreografie bleibt die Information erhalten', () => {
    const items = planPlayback([ev('cast', { spell: 'a.b' }), ev('damage', { target: 1, amount: 3 })], ctx({ choreos: new Map() }));
    expect(fx(items)).toEqual([]);
    expect(info(items)).toHaveLength(2);
  });

  it('nutzt Anzeigenamen, sonst den Schlüssel', () => {
    const e = [ev('cast', { spell: 'inferno.glutfunke' })];
    expect(info(planPlayback(e, ctx({ spellNames: { 'inferno.glutfunke': 'Glutfunke' } })))[0]?.params.text).toBe('Glutfunke');
    expect(info(planPlayback(e, ctx()))[0]?.params.text).toBe('inferno.glutfunke');
  });

  it('unbekannter Ereignistyp: Banner statt Absturz, Fehler wird gemeldet, Rest läuft weiter', () => {
    const onUnknownEvent = vi.fn();
    const unknown = ev('zukunft_ereignis', { x: 1 });
    const items = planPlayback([ev('cast', { spell: 'a.b' }), unknown, ev('damage', { target: 1, amount: 3 })], ctx({ onUnknownEvent }));
    const banner = info(items).find((i) => i.seq === unknown.seq);
    expect(banner?.kind).toBe('banner');
    expect(banner?.params.text).toBe('Unbekanntes Ereignis');
    expect(onUnknownEvent).toHaveBeenCalledTimes(1);
    expect(onUnknownEvent).toHaveBeenCalledWith(unknown);
    expect(info(items).some((i) => i.params.tone === 'damage')).toBe(true);
  });

  it('übersteht Ereignisse mit fehlender oder fehlerhafter Payload', () => {
    const bad = [ev('damage', {}), ev('status_add', { key: 5, turns: 'x' }), { seq: 99, round: 1, type: 'heal', payload: undefined } as unknown as CombatEvent];
    const items = planPlayback(bad, ctx());
    expect(info(items)).toHaveLength(3);
  });

  it('erfindet keine Werte: Zahlen stammen aus der Payload', () => {
    const items = planPlayback([ev('cast', { spell: 'a.b' }), ev('damage', { target: 1, amount: 17, hp: 33 }), ev('heal', { target: 0, amount: 4, hp: 50 })], ctx());
    const nums = info(items).filter((i) => i.kind === 'number');
    expect(nums.map((i) => [i.params.amount, i.params.hp])).toEqual([[17, 33], [4, 50]]);
  });
});
