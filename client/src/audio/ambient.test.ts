import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AMBIENT, AMBIENT_ALIASES, AMBIENT_KEYS, CROSSFADE_S, LAYER_KINDS, MAX_LAYER_LEVEL, MUSIC,
  layersFor, recipeKeyFor, reverbRouting, startWorldSound,
} from './ambient';
import { AudioEngine } from './engine';
import { FakeAudioContext, type FakeNode, type FakeParamCall } from './fakeAudio';

const ROOT = join(__dirname, '..', '..', '..');

/** Uhr des Kontexts und die Wanduhr (Fake-Timer) gemeinsam in 100-ms-Schritten vorstellen. */
function tick(ctx: FakeAudioContext, ms: number) {
  for (let left = ms; left > 0; left -= 100) {
    const step = Math.min(100, left);
    ctx.advance(step / 1000);
    vi.advanceTimersByTime(step);
  }
}

/** music/ambient aller Karten aus content/maps (Tiled-JSON). */
function mapProps(): { key: string; music: string; ambient: string }[] {
  return readdirSync(join(ROOT, 'content/maps')).filter((f) => f.endsWith('.json')).map((f) => {
    const m = JSON.parse(readFileSync(join(ROOT, 'content/maps', f), 'utf8')) as { properties: { name: string; value: unknown }[] };
    const p = (n: string) => String(m.properties.find((x) => x.name === n)?.value ?? '');
    return { key: p('key'), music: p('music'), ambient: p('ambient') };
  });
}

describe('Umgebungsrezepte', () => {
  it('genau die sechs Rezepte indoor, plaza, library, market, arena, hall', () => {
    expect(Object.keys(AMBIENT).sort()).toEqual(['arena', 'hall', 'indoor', 'library', 'market', 'plaza']);
    expect([...AMBIENT_KEYS].sort()).toEqual(Object.keys(AMBIENT).sort());
  });

  it('jedes Rezept hat mindestens zwei Schichten, jede mit Pegel > 0 und ≤ 0,6', () => {
    expect(MAX_LAYER_LEVEL).toBeLessThanOrEqual(0.6);
    for (const [key, recipe] of Object.entries(AMBIENT)) {
      expect(recipe.layers.length, key).toBeGreaterThanOrEqual(2);
      for (const l of recipe.layers) {
        expect(LAYER_KINDS, `${key}: ${l.kind}`).toContain(l.kind);
        expect(l.level, `${key}: ${l.kind}`).toBeGreaterThan(0);
        expect(l.level, `${key}: ${l.kind}`).toBeLessThanOrEqual(0.6);
      }
    }
  });

  it('alle sechs Schichtarten kommen in den Rezepten vor', () => {
    const used = new Set(Object.values(AMBIENT).flatMap((r) => r.layers.map((l) => l.kind)));
    expect([...used].sort()).toEqual([...LAYER_KINDS].sort());
  });

  it('jede ambient-Eigenschaft aller Karten hat ein Rezept (auch ohne passende music)', () => {
    const maps = mapProps();
    expect(maps.length).toBeGreaterThanOrEqual(8);
    for (const m of maps) {
      expect(AMBIENT_ALIASES[m.ambient], `${m.key}: ambient „${m.ambient}“`).toBeDefined();
      expect(AMBIENT[AMBIENT_ALIASES[m.ambient]!]).toBeDefined();
      expect(recipeKeyFor('', m.ambient), m.key).not.toBeNull();
      expect(recipeKeyFor(m.music, m.ambient), m.key).not.toBeNull();
    }
  });

  it('jede music-Eigenschaft aller Karten hat ein Musikthema und ein gleichnamiges Rezept', () => {
    for (const m of mapProps()) {
      expect(MUSIC[m.music], `${m.key}: music „${m.music}“`).toBeDefined();
      expect(recipeKeyFor(m.music, m.ambient), m.key).toBe(m.music);
    }
  });

  it('Markt und Arena haben eigene Rezepte', () => {
    const byKey = Object.fromEntries(mapProps().map((m) => [m.key, recipeKeyFor(m.music, m.ambient)]));
    expect(byKey['arcantis.market']).toBe('market');
    expect(byKey['arcantis.arena']).toBe('arena');
    expect(byKey['arcantis.library']).toBe('library');
    expect(byKey['arcantis.quiet_archive']).toBe('library');
    expect(byKey['arcantis.plaza']).toBe('plaza');
    expect(byKey['arcantis.entrance_hall']).toBe('hall');
  });

  it('Zuordnung: music vor ambient, unbekannt → null', () => {
    expect(recipeKeyFor('hall', 'outdoor')).toBe('hall');
    expect(recipeKeyFor('???', 'indoor')).toBe('indoor');
    expect(recipeKeyFor('???', 'outdoor')).toBe('plaza');
    expect(recipeKeyFor('???', '???')).toBeNull();
    expect(recipeKeyFor('', '')).toBeNull();
  });

  it('Qualität „low“ halbiert die Schichten (aufgerundet, die lautesten bleiben)', () => {
    for (const recipe of Object.values(AMBIENT)) {
      const low = layersFor(recipe, 'low');
      expect(low.length).toBe(Math.ceil(recipe.layers.length / 2));
      const minKept = Math.min(...low.map((l) => l.level));
      const dropped = recipe.layers.filter((l) => !low.includes(l));
      for (const d of dropped) expect(d.level).toBeLessThanOrEqual(minKept);
      expect(layersFor(recipe, 'high')).toEqual(recipe.layers);
    }
  });
});

describe('startWorldSound (WebAudio-Graph)', () => {
  beforeEach(() => { vi.useFakeTimers(); FakeAudioContext.instances = []; });
  afterEach(() => { vi.useRealTimers(); });

  const setup = () => {
    const ctx = new FakeAudioContext();
    const music = ctx.createGain();
    const ambient = ctx.createGain();
    const base = new Set<FakeNode>([ctx.destination, music, ambient]);
    const leaked = () => ctx.connectedNodes().filter((n) => !base.has(n));
    return { ctx, music, ambient, leaked };
  };

  it('blendet über 1,5 s ein und aus und räumt danach alle Knoten ab', () => {
    const { ctx, music, ambient, leaked } = setup();
    const ws = startWorldSound(ctx as unknown as BaseAudioContext, { music: music as unknown as AudioNode, ambient: ambient as unknown as AudioNode }, 'hall', 'indoor', { quality: 'high' })!;
    expect(ws).not.toBeNull();
    expect(ws.key).toBe('hall');
    expect(CROSSFADE_S).toBe(1.5);
    const gainCalls = () => (ws.master.gain as unknown as { calls: FakeParamCall[] }).calls;
    const fadeIn = gainCalls().find((c) => c.method === 'linearRampToValueAtTime')!;
    expect(fadeIn).toMatchObject({ value: 1, time: 1.5 });
    expect(ctx.runningSources().length).toBeGreaterThan(0);
    // Einige Sekunden laufen lassen: Einzelklänge (Tropfen, Glocken) werden geplant.
    tick(ctx, 15_000);
    ws.fadeOut(CROSSFADE_S);
    const fadeOut = gainCalls().at(-1)!;
    expect(fadeOut).toMatchObject({ method: 'linearRampToValueAtTime', value: 0 });
    expect(fadeOut.time).toBeCloseTo(ctx.currentTime + 1.5);
    // Während der Blende klingt es noch.
    expect(ctx.runningSources().length).toBeGreaterThan(0);
    tick(ctx, 2000);
    expect(ctx.runningSources()).toHaveLength(0);
    expect(leaked()).toHaveLength(0);
    expect(ws.closed).toBe(true);
    expect(ws.size()).toBe(0);
    expect(vi.getTimerCount(), 'keine Timer nach dem Abbau').toBe(0);
    // Nach dem Abbau wird nichts mehr geplant.
    const count = ctx.nodes.length;
    vi.advanceTimersByTime(60_000);
    expect(ctx.nodes.length).toBe(count);
  });

  it('kein Leck über viele Kartenwechsel', () => {
    const { ctx, music, ambient, leaked } = setup();
    const out = { music: music as unknown as AudioNode, ambient: ambient as unknown as AudioNode };
    const keys: [string, string][] = [['hall', 'indoor'], ['plaza', 'outdoor'], ['library', 'indoor'], ['market', 'outdoor'], ['arena', 'outdoor'], ['x', 'indoor']];
    let current: ReturnType<typeof startWorldSound> = null;
    for (let i = 0; i < 60; i++) {
      const [m, a] = keys[i % keys.length]!;
      current?.fadeOut(CROSSFADE_S);
      current = startWorldSound(ctx as unknown as BaseAudioContext, out, m, a, { quality: i % 2 ? 'low' : 'high' });
      tick(ctx, 700);
    }
    current?.fadeOut(CROSSFADE_S);
    tick(ctx, 2000);
    expect(ctx.runningSources()).toHaveLength(0);
    expect(leaked()).toHaveLength(0);
    expect(vi.getTimerCount(), 'keine Timer nach dem Abbau').toBe(0);
  });

  it('Einzelklänge enden zu ihrer geplanten Zeit und räumen sich per onended ab (lange Laufzeit bleibt beschränkt)', () => {
    const { ctx, music, ambient, leaked } = setup();
    // Markt: Brunnentropfen alle 0,15–0,6 s, Glocken, Akkorde – viele Einzelklänge.
    const ws = startWorldSound(ctx as unknown as BaseAudioContext, { music: music as unknown as AudioNode, ambient: ambient as unknown as AudioNode }, 'market', 'outdoor', { quality: 'high' })!;
    let maxSize = 0, maxLeak = 0;
    for (let s = 0; s < 600; s++) { // 10 Minuten
      tick(ctx, 1000);
      maxSize = Math.max(maxSize, ws.size());
      maxLeak = Math.max(maxLeak, leaked().length);
    }
    const oneShots = ctx.nodes.filter((n) => n.kind === 'osc' && n.stopped && n.disconnected);
    expect(oneShots.length, 'viele Einzelklänge sind natürlich geendet und getrennt').toBeGreaterThan(500);
    // Geplante, noch nicht geendete Einzelklänge (Akkord ~11 s, Glocken 3,4 s) halten den Bestand klein.
    expect(maxSize).toBeLessThan(120);
    expect(maxLeak).toBeLessThan(120);
    // Kein natürlich geendeter Einzelklang hängt noch am Graphen.
    expect(ctx.nodes.filter((n) => n.stopped && n.outputs.size > 0)).toHaveLength(0);
    ws.fadeOut(CROSSFADE_S);
    tick(ctx, 2000);
    expect(leaked()).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('pause löscht alle Planungs-Timer, resume nimmt die Planung wieder auf', () => {
    const { ctx, music, ambient } = setup();
    const ws = startWorldSound(ctx as unknown as BaseAudioContext, { music: music as unknown as AudioNode, ambient: ambient as unknown as AudioNode }, 'hall', 'indoor', { quality: 'high' })!;
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    ws.pause();
    expect(vi.getTimerCount()).toBe(0);
    const count = ctx.nodes.length;
    tick(ctx, 60_000);
    expect(ctx.nodes.length).toBe(count);
    ws.resume();
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    tick(ctx, 20_000);
    expect(ctx.nodes.length).toBeGreaterThan(count);
    ws.fadeOut(CROSSFADE_S);
    tick(ctx, 2000);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('scheitert der Aufbau mittendrin, bleibt nichts verwaist (Quellen, Knoten, Timer)', () => {
    const { ctx, music, ambient, leaked } = setup();
    let filters = 0;
    const orig = ctx.createBiquadFilter.bind(ctx);
    ctx.createBiquadFilter = () => { if (++filters > 2) throw new Error('Knotenlimit'); return orig(); };
    const ws = startWorldSound(ctx as unknown as BaseAudioContext, { music: music as unknown as AudioNode, ambient: ambient as unknown as AudioNode }, 'hall', 'indoor', { quality: 'high' });
    expect(ws).toBeNull();
    expect(ctx.nodes.some((n) => n.started), 'Aufbau hatte schon Quellen gestartet').toBe(true);
    expect(ctx.runningSources()).toHaveLength(0);
    expect(leaked()).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('plant keine Einzelklänge, solange der Kontext angehalten ist (Hintergrund)', () => {
    const { ctx, music, ambient } = setup();
    const ws = startWorldSound(ctx as unknown as BaseAudioContext, { music: music as unknown as AudioNode, ambient: ambient as unknown as AudioNode }, 'plaza', 'outdoor', { quality: 'high' })!;
    ctx.state = 'suspended';
    const count = ctx.nodes.length;
    vi.advanceTimersByTime(60_000);
    expect(ctx.nodes.length).toBe(count);
    ws.fadeOut(0);
    vi.advanceTimersByTime(1000);
  });

  it('unbekannte Werte → kein Graph', () => {
    const { ctx, music, ambient } = setup();
    expect(startWorldSound(ctx as unknown as BaseAudioContext, { music: music as unknown as AudioNode, ambient: ambient as unknown as AudioNode }, '?', '?', { quality: 'high' })).toBeNull();
  });
});

describe('audio.startWorld / stopWorld', () => {
  const g = globalThis as unknown as { AudioContext?: unknown };
  let saved: unknown;
  beforeEach(() => { vi.useFakeTimers(); FakeAudioContext.instances = []; saved = g.AudioContext; g.AudioContext = FakeAudioContext; });
  afterEach(() => { g.AudioContext = saved; vi.useRealTimers(); });

  it('Kartenwechsel blendet über, gleiche Karte startet nicht neu, stopWorld räumt ab', async () => {
    const engine = new AudioEngine();
    await engine.unlock();
    engine.startWorld('hall', 'indoor');
    expect(engine.worldState()).toEqual({ music: 'hall', ambient: 'indoor', recipe: 'hall', playing: true });
    const ctx = FakeAudioContext.instances[0]!;
    const before = ctx.nodes.length;
    engine.startWorld('hall', 'indoor');
    expect(ctx.nodes.length).toBe(before);
    engine.startWorld('library', 'indoor');
    expect(engine.worldState()).toMatchObject({ recipe: 'library', playing: true });
    tick(ctx, 2000);
    engine.stopWorld();
    expect(engine.worldState()).toMatchObject({ music: null, playing: false });
    tick(ctx, 2000);
    expect(ctx.runningSources()).toHaveLength(0);
    expect(vi.getTimerCount(), 'keine Timer nach stopWorld').toBe(0);
  });

  it('Hintergrund: suspend löscht die Welt-Timer, unlock nimmt die Planung wieder auf', async () => {
    const engine = new AudioEngine();
    await engine.unlock();
    engine.startWorld('plaza', 'outdoor');
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    engine.suspend();
    expect(vi.getTimerCount()).toBe(0);
    await engine.unlock();
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    engine.stopWorld();
  });

  it('Hall je Profil: aus (Niedrig), leicht ohne Umgebung (Hoch), voll (Ultra); Umgebung nur hörbar', async () => {
    const engine = new AudioEngine();
    await engine.unlock();
    expect(engine.reverbSends()).toEqual({ music: true, sfx: true, ambient: true });
    engine.setReverb('off');
    expect(engine.reverbSends()).toEqual({ music: false, sfx: false, ambient: false });
    engine.setReverb('light');
    expect(engine.reverbSends()).toEqual({ music: true, sfx: true, ambient: false });
    engine.setReverb('full');
    expect(engine.ambientReverb()).toBe(true);
    engine.setVolumes(60, 0);
    expect(engine.ambientReverb()).toBe(false);
    engine.setVolumes(60, 70);
    expect(engine.ambientReverb()).toBe(true);
  });

  it('reverbRouting: Anteil steigt von aus über leicht zu voll', () => {
    expect(reverbRouting('off').wet).toBe(0);
    expect(reverbRouting('light').wet).toBeGreaterThan(0);
    expect(reverbRouting('full').wet).toBeGreaterThan(reverbRouting('light').wet);
  });

  it('Titelmusik endet beim Betreten der Welt', async () => {
    const engine = new AudioEngine();
    await engine.unlock();
    engine.startTitleMusic();
    expect(engine.titlePlaying()).toBe(true);
    engine.startWorld('plaza', 'outdoor');
    expect(engine.titlePlaying()).toBe(false);
    engine.stopWorld();
  });

  it('wirft nie: ohne AudioContext, vor der ersten Geste, mit unbekannten Werten', () => {
    g.AudioContext = undefined;
    const engine = new AudioEngine();
    expect(() => engine.startWorld('hall', 'indoor')).not.toThrow();
    expect(engine.worldState()).toMatchObject({ music: 'hall', playing: false });
    expect(() => engine.stopWorld()).not.toThrow();
    g.AudioContext = FakeAudioContext;
    const e2 = new AudioEngine();
    expect(() => e2.startWorld('???', '???')).not.toThrow();
    expect(e2.worldState()).toMatchObject({ recipe: null, playing: false });
  });

  it('vor der ersten Geste wird nichts gebaut; die Geste startet den gemerkten Klang', async () => {
    const engine = new AudioEngine();
    engine.startWorld('market', 'outdoor');
    expect(FakeAudioContext.instances).toHaveLength(0);
    expect(engine.worldState()).toMatchObject({ recipe: 'market', playing: false });
    window.dispatchEvent(new Event('pointerdown'));
    await Promise.resolve(); await Promise.resolve();
    expect(engine.worldState()).toMatchObject({ recipe: 'market', playing: true });
    engine.stopWorld();
  });

  it('Lautstärke 0 (stumm) bei Musik und Effekten setzt beide Busse auf 0', async () => {
    const engine = new AudioEngine();
    engine.setVolumes(0, 0);
    await engine.unlock();
    engine.startWorld('hall', 'indoor');
    expect(engine.busLevels()).toEqual({ music: 0, ambient: 0 });
    engine.setVolumes(50, 100);
    expect(engine.busLevels().music).toBeGreaterThan(0);
    expect(engine.busLevels().ambient).toBeGreaterThan(0);
    engine.stopWorld();
  });
});
