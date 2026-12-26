import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CombatAudio, cuesForEvents, effectiveCrossfade, loopStarts, musicFor, playBufferLoop, playableFormats, preloadKeysFor,
  type AudioOutput,
} from './combatAudio';
import { CUES, MUSIC_CROSSFADE_S, type CueKey } from './cues';
import { AudioEngine } from './engine';
import { FakeAudioContext, type FakeNode } from './fakeAudio';
import type { CombatEvent, CombatView } from '../battle/types';

/** Puffer, den FakeAudioContext.decodeAudioData als Datei der Länge `seconds` liest. */
const fileOf = (seconds: number): ArrayBuffer => new Float64Array([seconds]).buffer;

function fakeOut(volumes = { sfx: 0.7, music: 0.6 }) {
  const ctx = new FakeAudioContext();
  const sfx = ctx.createGain();
  const music = ctx.createGain();
  sfx.connect(ctx.destination);
  music.connect(ctx.destination);
  const out: AudioOutput = {
    ctx: ctx as unknown as BaseAudioContext,
    bus: (k) => (k === 'music' ? music : sfx) as unknown as AudioNode,
    volume: (k) => volumes[k],
  };
  return { ctx, sfx, music, out, volumes };
}

/** Führt ein Pfad von `from` (über Verbindungen) zu `to`? */
function reaches(from: FakeNode, to: FakeNode, seen = new Set<FakeNode>()): boolean {
  if (from === to) return true;
  if (seen.has(from)) return false;
  seen.add(from);
  return [...from.outputs].some((n) => n instanceof Object && 'outputs' in n && reaches(n as FakeNode, to, seen));
}

const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

describe('Formatwahl', () => {
  it('Opus zuerst, AAC für Safari, nichts ohne Unterstützung', () => {
    expect(playableFormats((m) => (m.includes('ogg') || m.includes('mp4') ? 'probably' : ''))).toEqual(['ogg', 'm4a']);
    expect(playableFormats((m) => (m.includes('mp4') ? 'maybe' : ''))).toEqual(['m4a']);
    expect(playableFormats(() => '')).toEqual([]);
    expect(playableFormats(() => { throw new Error('x'); })).toEqual([]);
  });
});

describe('Rückfall bei fehlender oder kaputter Datei', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('fehlende Datei (404) → prozedural, ohne Ausnahme, Meldung genau einmal, kein zweiter Ladeversuch', async () => {
    const { ctx, out } = fakeOut();
    const load = vi.fn(() => Promise.reject(new Error('HTTP 404')));
    const report = vi.fn();
    const ca = new CombatAudio({ output: () => out, load, canPlayType: () => 'probably', report });
    expect(() => ca.playCue('spell.inferno.glutfunke.cast')).not.toThrow();
    // Sofort hörbar: prozedurale Quelle läuft, während die Datei lädt.
    expect(ctx.nodes.some((n) => n.kind === 'osc' && n.started)).toBe(true);
    await flush();
    expect(load).toHaveBeenCalledTimes(2); // .ogg, dann .m4a
    expect(load.mock.calls.map((c) => (c as unknown[])[0])).toEqual(['/audio/sfx/inferno-cast.ogg', '/audio/sfx/inferno-cast.m4a']);
    expect(report).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith('sfx/inferno-cast', 'http', 'HTTP 404');
    const oscBefore = ctx.nodes.filter((n) => n.kind === 'osc').length;
    vi.advanceTimersByTime(100);
    ca.playCue('spell.inferno.flammensturm.cast');
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
    expect(ctx.nodes.filter((n) => n.kind === 'osc').length).toBeGreaterThan(oscBefore);
  });

  it('nicht dekodierbares Opus → AAC wird versucht und benutzt', async () => {
    const { ctx, out } = fakeOut();
    const load = vi.fn((url: string) => Promise.resolve(url.endsWith('.ogg') ? new ArrayBuffer(2) : fileOf(1.5)));
    const report = vi.fn();
    const ca = new CombatAudio({ output: () => out, load, canPlayType: () => 'probably', report });
    expect(await ca.load('sfx/frost-hit')).not.toBeNull();
    expect(report).not.toHaveBeenCalled();
    ca.playCue('spell.frost.eissplitter.hit');
    const buf = ctx.nodes.filter((n) => n.kind === 'buffer' && n.started);
    expect(buf.length).toBe(1);
    expect((buf[0]!.buffer as { duration: number }).duration).toBeCloseTo(1.5);
  });

  it('jeder Cue spielt ohne Datei prozedural und wirft nie', () => {
    const { ctx, out } = fakeOut();
    const ca = new CombatAudio({ output: () => out, load: () => Promise.reject(new Error('offline')), canPlayType: () => '', report: () => undefined });
    for (const k of Object.keys(CUES) as CueKey[]) {
      const before = ctx.nodes.length;
      expect(() => ca.playCue(k), k).not.toThrow();
      vi.advanceTimersByTime(100);
      if (!k.startsWith('music.')) expect(ctx.nodes.length, k).toBeGreaterThan(before);
    }
  });

  it('ohne Audioausgang (kein WebAudio, vor der ersten Geste) passiert nichts und nichts wirft', async () => {
    const load = vi.fn(() => Promise.resolve(fileOf(1)));
    const ca = new CombatAudio({ output: () => null, load, canPlayType: () => 'probably' });
    expect(() => { ca.playCue('ui.select'); ca.startMusic('music.battle'); ca.stopMusic(); }).not.toThrow();
    await flush();
    expect(load).not.toHaveBeenCalled();
  });

  it('Musik ohne Datei läuft prozedural als Schleife weiter', async () => {
    const { ctx, out } = fakeOut();
    const ca = new CombatAudio({ output: () => out, load: () => Promise.reject(new Error('HTTP 404')), canPlayType: () => 'probably', report: () => undefined });
    ca.startMusic('music.battle');
    await flush();
    const first = ctx.nodes.filter((n) => n.kind === 'osc').length;
    expect(first).toBeGreaterThan(0);
    ctx.advance(8);
    vi.advanceTimersByTime(8000);
    expect(ctx.nodes.filter((n) => n.kind === 'osc').length).toBeGreaterThan(first);
    expect(ca.currentMusic()).toBe('music.battle');
  });
});

describe('Audiofreigabe erst nach Kampfbeginn', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('ohne laufenden Ausgang beim Start: Musik und Vorladen holen nach, sobald der Ausgang da ist', async () => {
    const { ctx, out } = fakeOut();
    let available: AudioOutput | null = null;
    const load = vi.fn(() => Promise.resolve(fileOf(20)));
    const ca = new CombatAudio({ output: () => available, load, canPlayType: () => 'probably', report: () => undefined });
    void ca.preload(['spell.frost.eissplitter.cast']);
    ca.startMusic('music.battle');
    await flush();
    expect(load).not.toHaveBeenCalled();
    expect(ctx.nodes.filter((n) => n.kind === 'buffer')).toHaveLength(0);
    // Erste Geste: der Kontext läuft.
    available = out;
    ca.outputAvailable();
    await flush();
    expect(load.mock.calls.map((c) => (c as unknown[])[0])).toEqual(expect.arrayContaining(['/audio/music/battle.ogg', '/audio/sfx/frost-eissplitter-cast.ogg']));
    expect(ca.currentMusic()).toBe('music.battle');
    expect(ctx.runningSources().filter((n) => n.kind === 'buffer')).toHaveLength(1);
    // Erneute Meldung startet nicht doppelt.
    ca.outputAvailable();
    await flush();
    expect(ctx.runningSources().filter((n) => n.kind === 'buffer')).toHaveLength(1);
  });

  it('nach dem Verlassen des Kampfs startet die Freigabe weder Musik noch Vorladen', async () => {
    const { ctx, out } = fakeOut();
    let available: AudioOutput | null = null;
    const load = vi.fn(() => Promise.resolve(fileOf(20)));
    const ca = new CombatAudio({ output: () => available, load, canPlayType: () => 'probably', report: () => undefined });
    void ca.preload(['spell.frost.eissplitter.cast']);
    ca.startMusic('music.battle');
    ca.leave();
    available = out;
    ca.outputAvailable();
    await flush();
    expect(load).not.toHaveBeenCalled();
    expect(ctx.nodes.filter((n) => n.kind === 'buffer')).toHaveLength(0);
    expect(ca.currentMusic()).toBeNull();
  });

  it('die Engine meldet den laufenden Kontext nach der Geste (unlock)', async () => {
    const g = globalThis as unknown as { AudioContext?: unknown };
    const saved = g.AudioContext;
    g.AudioContext = FakeAudioContext;
    try {
      const engine = new AudioEngine();
      const seen = vi.fn();
      const off = engine.onRunning(seen);
      await engine.unlock();
      expect(seen).toHaveBeenCalledTimes(1);
      off();
      await engine.unlock();
      expect(seen).toHaveBeenCalledTimes(1);
    } finally {
      g.AudioContext = saved;
    }
  });
});

describe('Lautstärke folgt den Einstellungen', () => {
  const g = globalThis as unknown as { AudioContext?: unknown };
  let saved: unknown;
  beforeEach(() => { vi.useFakeTimers(); FakeAudioContext.instances = []; saved = g.AudioContext; g.AudioContext = FakeAudioContext; });
  afterEach(() => { g.AudioContext = saved; vi.useRealTimers(); });

  async function engineWithAudio(music: number, sfx: number) {
    const engine = new AudioEngine();
    engine.setVolumes(music, sfx);
    await engine.unlock();
    const ctx = FakeAudioContext.instances[0]!;
    const ca = new CombatAudio({ output: () => engine.output(), load: () => Promise.reject(new Error('HTTP 404')), canPlayType: () => 'probably', report: () => undefined });
    return { engine, ctx, ca };
  }

  it('Effekte hängen am Effektbus (sfxVolume), Musik am Musikbus (musicVolume)', async () => {
    const { engine, ctx, ca } = await engineWithAudio(40, 25);
    const out = engine.output()!;
    const sfxBus = out.bus('sfx') as unknown as FakeNode, musicBus = out.bus('music') as unknown as FakeNode;
    expect(sfxBus.gain.value).toBeCloseTo(0.25 * 0.5);
    expect(musicBus.gain.value).toBeCloseTo(0.4 * 0.35);
    const before = ctx.nodes.length;
    ca.playCue('ui.select');
    const sfxSources = ctx.nodes.slice(before).filter((n) => n.kind === 'osc' || n.kind === 'buffer');
    expect(sfxSources.length).toBeGreaterThan(0);
    for (const s of sfxSources) { expect(reaches(s, sfxBus)).toBe(true); expect(reaches(s, musicBus)).toBe(false); }
    const mid = ctx.nodes.length;
    ca.startMusic('music.tutorial');
    await flush();
    const musicSources = ctx.nodes.slice(mid).filter((n) => n.kind === 'osc' || n.kind === 'buffer');
    expect(musicSources.length).toBeGreaterThan(0);
    for (const s of musicSources) { expect(reaches(s, musicBus)).toBe(true); expect(reaches(s, sfxBus)).toBe(false); }
    // Regler bewegen: der Bus folgt, also auch jeder laufende Kampfklang.
    engine.setVolumes(80, 10);
    expect(sfxBus.gain.value).toBeCloseTo(0.1 * 0.5);
    expect(musicBus.gain.value).toBeCloseTo(0.8 * 0.35);
  });

  it('Effektlautstärke 0 erzeugt keine Knoten', async () => {
    const { ctx, ca } = await engineWithAudio(60, 0);
    const before = ctx.nodes.length;
    ca.playCue('spell.umbra.seelenraub.hit');
    ca.playCue('ui.confirm');
    expect(ctx.nodes.length).toBe(before);
  });

  it('Kampf blendet den Weltklang aus und stellt ihn danach wieder her; Weltwechsel im Kampf wird nur gemerkt', async () => {
    const { engine } = await engineWithAudio(60, 70);
    engine.startWorld('hall', 'indoor');
    expect(engine.worldState().playing).toBe(true);
    engine.enterBattle();
    expect(engine.worldState().playing).toBe(false);
    engine.startWorld('arena', 'arena');
    expect(engine.worldState()).toMatchObject({ music: 'arena', playing: false });
    engine.leaveBattle();
    expect(engine.worldState()).toMatchObject({ music: 'arena', playing: true });
    expect(engine.battleActive()).toBe(false);
  });
});

describe('Musikschleife ohne Lücke', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('Startzeiten überlappen um die Überblendung; sehr kurze Dateien höchstens ein Viertel', () => {
    expect(loopStarts(60, 1.5, 0, 3)).toEqual([0, 58.5, 117]);
    expect(effectiveCrossfade(4, 1.5)).toBe(1);
    expect(effectiveCrossfade(60, MUSIC_CROSSFADE_S)).toBe(MUSIC_CROSSFADE_S);
  });

  it('der nächste Durchlauf startet crossfade s vor dem Ende, blendet ein, der alte blendet aus', () => {
    const { ctx, music } = fakeOut();
    const buffer = ctx.createBuffer(2, 10 * ctx.sampleRate) as unknown as AudioBuffer;
    const loop = playBufferLoop(ctx as unknown as BaseAudioContext, music as unknown as AudioNode, buffer, 1.5);
    const sources = () => ctx.nodes.filter((n) => n.kind === 'buffer');
    expect(sources()).toHaveLength(1);
    const t0 = sources()[0]!.startAt!;
    for (let i = 0; i < 80; i++) { ctx.advance(0.25); vi.advanceTimersByTime(250); }
    const all = sources();
    expect(all.length).toBeGreaterThanOrEqual(3);
    const starts = all.map((s) => s.startAt!);
    expect(starts[1]! - starts[0]!).toBeCloseTo(8.5);
    expect(starts[2]! - starts[1]!).toBeCloseTo(8.5);
    expect(starts[0]).toBeCloseTo(t0);
    // Hüllkurven: alter Durchlauf fällt in [8,5 s; 10 s] auf 0, neuer steigt im selben Fenster auf 1 – keine Lücke.
    // Hüllkurvenknoten entsteht direkt vor seiner Quelle (die Quelle trennt sich nach dem Ende).
    const gainOf = (s: FakeNode) => ctx.nodes[ctx.nodes.indexOf(s) - 1]!;
    const oldCalls = gainOf(all[0]!).gain.calls, newCalls = gainOf(all[1]!).gain.calls;
    expect(oldCalls.at(-1)).toMatchObject({ method: 'linearRampToValueAtTime', value: 0 });
    expect(oldCalls.at(-1)!.time).toBeCloseTo(t0 + 10);
    expect(newCalls[0]).toMatchObject({ method: 'setValueAtTime', value: 0 });
    expect(newCalls[0]!.time).toBeCloseTo(t0 + 8.5);
    expect(newCalls[1]).toMatchObject({ method: 'linearRampToValueAtTime', value: 1 });
    expect(newCalls[1]!.time).toBeCloseTo(t0 + 10);
    // Höchstens zwei Durchläufe gleichzeitig hörbar (geplante Quellen ab jetzt).
    loop.stop(0.5);
    ctx.advance(1);
    vi.advanceTimersByTime(1000);
    expect(ctx.runningSources().filter((n) => n.kind === 'buffer')).toHaveLength(0);
  });

  it('geladene Musik läuft als Schleife; Sieg ersetzt sie einmalig; dieselbe Musik startet nicht neu', async () => {
    const { ctx, out } = fakeOut();
    const ca = new CombatAudio({ output: () => out, load: () => Promise.resolve(fileOf(20)), canPlayType: () => 'probably', report: () => undefined });
    ca.startMusic('music.battle');
    await flush();
    expect(ca.hasBuffer('music/battle')).toBe(true);
    const n = ctx.nodes.filter((x) => x.kind === 'buffer').length;
    ca.startMusic('music.battle');
    await flush();
    expect(ctx.nodes.filter((x) => x.kind === 'buffer').length).toBe(n);
    ca.playCue('music.victory');
    await flush();
    expect(ca.currentMusic()).toBe('music.victory');
    ctx.advance(3);
    vi.advanceTimersByTime(3000);
    // Die Kampfmusik ist ausgeblendet und gestoppt; nur der Sieg läuft.
    expect(ctx.runningSources().filter((x) => x.kind === 'buffer').map((x) => (x.buffer as { duration: number }).duration)).toEqual([20]);
    expect(ctx.runningSources().filter((x) => x.kind === 'buffer')).toHaveLength(1);
  });
});

describe('Ereignisse → Cues', () => {
  const view: Pick<CombatView, 'participants' | 'you'> = {
    you: { slot: 0, hp: 100, hpMax: 100, mana: 0, manaMax: 0, essence: 3, hand: [], deckCount: 0, discardCount: 0, exchangesLeft: 1 },
    participants: [
      { slot: 0, team: 'player', kind: 'player', name: 'A', school: 'inferno', level: 1, hp: 100, hpMax: 100, defeated: false, statuses: [] },
      { slot: 1, team: 'enemy', kind: 'pve', name: 'Puppe', school: 'neutral', level: 1, hp: 50, hpMax: 50, defeated: false, statuses: [], enemyKey: 'training_dummy' },
    ],
  };
  const ev = (seq: number, type: CombatEvent['type'], payload: Record<string, unknown> = {}): CombatEvent => ({ seq, round: 1, type, payload });

  it('Wirken, Treffer (einmal je Zauber), Reaktion, Besiegt, Ergebnis', () => {
    const m = cuesForEvents([
      ev(1, 'round_start', { round: 1 }), ev(2, 'essence_gain', { slot: 0, amount: 1 }), ev(3, 'essence_gain', { slot: 1, amount: 1 }),
      ev(4, 'cast', { actor: 0, target: 1, spell: 'inferno.glutfunke', school: 'inferno' }), ev(5, 'hit', { target: 1 }),
      ev(6, 'damage', { target: 1, amount: 28 }), ev(7, 'reaction', { key: 'wildfire', target: 1 }), ev(8, 'defeat', { slot: 1 }),
      ev(9, 'result', { result: 'victory' }),
    ], view);
    expect(m.get(2)).toEqual(['ui.essence_gain']);
    expect(m.get(3)).toBeUndefined();
    expect(m.get(4)).toEqual(['spell.inferno.glutfunke.cast']);
    expect(m.get(5)).toEqual(['spell.inferno.glutfunke.hit']);
    expect(m.get(6)).toBeUndefined();
    expect(m.get(7)).toEqual(['reaction.wildfire']);
    expect(m.get(8)).toEqual(['enemy.training_dummy.defeat']);
    expect(m.get(9)).toEqual(['music.victory']);
  });

  it('Gegnerangriff: attack beim Wirken, hit beim Auftreffen; unbekannte Schlüssel bleiben stumm', () => {
    const m = cuesForEvents([
      ev(1, 'cast', { actor: 1, target: 0, spell: 'enemy.training_dummy.polsterstoss' }), ev(2, 'damage', { target: 0, amount: 5 }),
      ev(3, 'cast', { actor: 1, target: 0, spell: 'gibts.nicht' }), ev(4, 'damage', { target: 0, amount: 5 }),
      ev(5, 'draw', { slot: 0, count: 1 }), ev(6, 'exchange', { slot: 0 }), ev(7, 'result', { result: 'defeat' }), ev(8, 'reaction', { key: '??' }),
    ], view);
    expect(m.get(1)).toEqual(['enemy.training_dummy.attack']);
    expect(m.get(2)).toEqual(['enemy.training_dummy.hit']);
    expect(m.get(3)).toBeUndefined();
    expect(m.get(4)).toBeUndefined();
    expect(m.get(5)).toEqual(['ui.draw']);
    expect(m.get(6)).toEqual(['ui.exchange']);
    expect(m.get(7)).toEqual(['music.defeat']);
    expect(m.get(8)).toBeUndefined();
  });

  it('Musik je Kampfart und Vorladen nur der benötigten Dateien', () => {
    expect(musicFor({ kind: 'boss' })).toBe('music.boss');
    expect(musicFor({ kind: 'tutorial' })).toBe('music.tutorial');
    expect(musicFor({ kind: 'pve' })).toBe('music.battle');
    const keys = preloadKeysFor({
      inCombat: true, combatRef: 'c', status: 'active', kind: 'pve',
      you: { ...view.you!, hand: [{ id: 'a', spell: 'frost.eissplitter' }] },
    });
    expect(keys).toContain('music.battle');
    expect(keys).toContain('spell.frost.eissplitter.cast');
    expect(keys).not.toContain('music.boss');
    expect(keys).not.toContain('spell.inferno.glutfunke.cast');
  });
});
