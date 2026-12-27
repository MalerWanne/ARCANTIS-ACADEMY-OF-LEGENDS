import { describe, expect, it } from 'vitest';
import { RUNNERS, StepRunner, castsOf, eventTypesOf, type StepHost } from './stepRunner';
import type { RigCue } from './playerBattleAnim';
import type { PlaybackItem } from './eventPlayer';
import { STEP_KINDS, type StepKind } from './vfx/choreography';
import { FeedbackMirror } from './feedback';

function host() {
  const calls: string[] = [];
  const h: StepHost = {
    slotPoint: (slot, anchor = 'head') => (slot >= 0 && slot < 4 ? { x: slot * 100, y: anchor === 'foot' ? 200 : 50 } : null),
    center: () => ({ x: 500, y: 300 }),
    feedback: (fb, at) => calls.push(at ? `float ${at.x} ${fb.text} ${fb.tone}` : `banner ${fb.text}`),
    banner: (text) => calls.push(`banner ${text}`),
    ring: (at) => calls.push(`ring ${at.x}`),
    projectile: (a, b) => calls.push(`projectile ${a.x}->${b.x}`),
    beam: (a, b) => calls.push(`beam ${a.x}->${b.x}`),
    particles: (at, n) => calls.push(`particles ${at.x} ${n}`),
    area: (at, r) => calls.push(`area ${at.x} ${r}`),
    portal: (at, _d, _s, _st, flat) => calls.push(`portal ${at.x}${flat ? ',' + at.y + ' flat' : ''}`),
    summonFx: (at) => calls.push(`summon ${at.x}`),
    summonRig: (seq, at, dur, spec) => calls.push(`rig ${spec.rig} ${seq} ${at.x},${at.y} ${dur} f${spec.facing} r${spec.rise}`),
    summonAnim: (seq, anim, dur) => calls.push(`anim ${seq} ${anim} ${dur}`),
    summonPoint: (seq, part) => (seq === 5 ? { x: part === 'head' ? 77 : 70, y: 10 } : null),
    breath: (a, b, _d, w, st) => calls.push(`breath ${a.x}->${b.x} ${w} ${st.texture ?? '-'}`),
    converge: (at, n, r, _d, st) => calls.push(`converge ${at.x} ${n} ${r} ${st.texture ?? '-'}`),
    groundEffect: (at, r) => calls.push(`ground ${at.x},${at.y} ${r}`),
    flash: () => calls.push('flash'),
    shake: (_d, _i, pattern) => calls.push(pattern ? `shake ${pattern}` : 'shake'),
    darken: () => calls.push('darken'),
    slowmo: (_d, f) => calls.push(`slowmo ${f}`),
    cameraFocus: (at) => calls.push(`focus ${at.x}`),
    cameraZoom: (_d, f) => calls.push(`zoom ${f}`),
    sfx: (sound, seq) => calls.push(`sfx ${sound} ${seq}`),
    hitReact: (slot, _d, style) => calls.push(style ? `hit ${slot} ${style}` : `hit ${slot}`),
    light: (mood, _d, k) => calls.push(`light ${mood} ${k}`),
    cameraPath: (move, at) => calls.push(`camera ${move} ${at.x}`),
    iceFloor: (at, r) => calls.push(`ice ${at.x},${at.y} ${r}`),
    crystalSpikes: (mode, a, b, n) => calls.push(`spikes ${mode} ${a.x}${b ? '->' + b.x : ''} ${n}`),
    encase: (slot) => calls.push(`encase ${slot}`),
    stormClouds: (_d, n) => calls.push(`clouds ${n}`),
    lightning: (pts, _d, extra) => calls.push(`lightning ${pts.map((p) => p.x).join('+')} ${extra}`),
    vortex: (at, r, _d, n) => calls.push(`vortex ${at.x} ${r} ${n}`),
    roots: (mode, from, pts, n) => calls.push(`roots ${mode} ${from.x} ${pts.map((p) => p.x).join('+')} ${n}`),
    lifeBloom: (_d, n) => calls.push(`bloom ${n}`),
    voidRift: (at, _d, k) => calls.push(`rift ${at.x},${at.y} ${k}`),
    shadowTendrils: (from, pts, n) => calls.push(`tendrils ${from.x} ${pts.map((p) => p.x).join('+')} ${n}`),
    wait: (ms) => { calls.push(`wait ${ms}`); return Promise.resolve(); },
  };
  return { h, calls };
}

const item = (kind: PlaybackItem['kind'], params: Record<string, unknown>, seq = 1, dur = 300): PlaybackItem => ({ seq, group: 0, at: 0, dur, kind, params, info: kind === 'number' || kind === 'banner' || kind === 'status_icon' });

describe('StepRunner', () => {
  it('Zahl erscheint über dem Ziel mit dem Text der Payload und wartet die Dauer ab', async () => {
    const { h, calls } = host();
    await new StepRunner(h, { cameraShake: true }).run(item('number', { slot: 1, text: '−12', tone: 'damage' }));
    expect(calls).toEqual(['float 100 −12 damage', 'wait 300']);
  });

  it('jede Schrittart hat einen Runner, und jeder Effekt zeichnet etwas (wait_for_event ist nur Zeitmarke)', async () => {
    expect(Object.keys(RUNNERS).sort()).toEqual([...STEP_KINDS].sort());
    const params: Partial<Record<StepKind, Record<string, unknown>>> = {
      sfx: { sound: 'spell.inferno.cast' }, number: { slot: 1, text: '−3', tone: 'damage', feedback: 'damage' },
      status_icon: { slot: 1, key: 'burn', label: 'Verbrennung', change: 'add' }, banner: { text: 'Runde 2' },
      summon_anim: { anim: 'cast' },
      light: { mood: 'frost' }, camera_path: { move: 'crane_up' }, crystal_spikes: { mode: 'erupt' }, roots: { mode: 'bind' },
    };
    for (const kind of STEP_KINDS) {
      const { h, calls } = host();
      const r = new StepRunner(h, { cameraShake: true });
      r.setCasts(castsOf([{ seq: 5, type: 'cast', payload: { actor: 0, target: 2, school: 'frost' } }]));
      const info = kind === 'number' || kind === 'status_icon' || kind === 'banner';
      await r.run({ seq: 5, group: 0, at: 0, dur: 200, kind, params: params[kind] ?? {}, info });
      const drawn = calls.filter((c) => !c.startsWith('wait'));
      if (kind === 'wait_for_event') expect(drawn, kind).toEqual([]);
      else expect(drawn.length, kind).toBe(1);
      expect(calls.at(-1), kind).toBe('wait 200');
    }
  });

  it('Effekte folgen Wirker und Ziel des Casts, Bodeneffekte am Fußpunkt, params lenken um', async () => {
    const { h, calls } = host();
    const r = new StepRunner(h, { cameraShake: true });
    r.setCasts(castsOf([{ seq: 5, type: 'cast', payload: { actor: 0, target: 2 } }]));
    const run = (kind: StepKind, params: Record<string, unknown> = {}) => r.run({ seq: 5, group: 0, at: 0, dur: 100, kind, params, info: false });
    await run('beam');
    await run('ground_effect', { radius: 50 });
    await run('area', { at: 'actor', radius: 9999 });
    await run('camera_focus', { on: 'center' });
    await run('particles', { burst: 500 });
    await run('camera_zoom', { zoom: 5 });
    await run('slowmo', { factor: 0.01 });
    expect(calls.filter((c) => !c.startsWith('wait'))).toEqual([
      'beam 0->200', 'ground 200,200 50', 'area 0 400', 'focus 500', 'particles 200 48', 'zoom 1.6', 'slowmo 0.2',
    ]);
  });

  it('Beschwörung: Rig zwischen Wirker und Ziel, Bewegung, Atem aus dem Maul, Kuppel, Bodenportal, Texturen', async () => {
    const { h, calls } = host();
    const r = new StepRunner(h, { cameraShake: true, particleBudget: 6 });
    r.setCasts(castsOf([{ seq: 5, type: 'cast', payload: { actor: 0, target: 2 } }, { seq: 6, type: 'cast', payload: { actor: 2, target: 0 } }]));
    const run = (kind: StepKind, params: Record<string, unknown> = {}, seq = 5) => r.run({ seq, group: 0, at: 0, dur: 400, kind, params, info: false });
    await run('summon', { rig: 'feuerwyrm', toward: 0.25, rise: 9999 });
    await run('summon', { rig: 'feuerwyrm' }, 6);
    await run('summon');
    await run('summon_anim', { anim: 'cast' });
    await run('breath', { from: 'summon', texture: 'flame_tongue', width: 30 });
    await run('breath', { from: 'summon' }, 6);
    await run('particles', { at: 'summon', burst: 3, texture: 'ember' });
    await run('converge', { count: 40, radius: 50, texture: 'ice_shard' });
    await run('portal', { flat: true, toward: 0.5 });
    await run('projectile', { texture: 'nope' });
    expect(calls.filter((c) => !c.startsWith('wait'))).toEqual([
      'rig feuerwyrm 5 50,200 400 f1 r400', 'rig feuerwyrm 6 140,200 400 f-1 r0', 'summon 0', 'anim 5 cast 400',
      // Maul der Beschwörung (Kopf), ohne Beschwörung (seq 6 im Test-Host) der Wirker.
      'breath 77->200 30 fx:flame_tongue', 'breath 200->0 26 -', 'particles 70 3', 'converge 0 6 50 fx:ice_shard', 'portal 100,200 flat',
      'projectile 0->200',
    ]);
  });

  it('Partikel richten sich nach dem Budget des Grafikprofils, ohne Budget keine', async () => {
    const few = host();
    const r = new StepRunner(few.h, { cameraShake: true, particleBudget: 5 });
    r.setCasts(castsOf([{ seq: 5, type: 'cast', payload: { actor: 0, target: 1 } }]));
    await r.run({ seq: 5, group: 0, at: 0, dur: 100, kind: 'particles', params: { burst: 12 }, info: false });
    expect(few.calls[0]).toBe('particles 100 5');
    const none = host();
    const r0 = new StepRunner(none.h, { cameraShake: true, particleBudget: 0 });
    r0.setCasts(castsOf([{ seq: 5, type: 'cast', payload: { actor: 0, target: 1 } }]));
    await r0.run({ seq: 5, group: 0, at: 0, dur: 100, kind: 'particles', params: { burst: 12 }, info: false });
    expect(none.calls).toEqual(['wait 100']);
  });

  it('eine Choreografie erfindet keine Zahlen: number/status_icon ohne Ereignis (info = false) zeigen nichts', async () => {
    const { h, calls } = host();
    await new StepRunner(h, { cameraShake: true }).run({ seq: 1, group: 0, at: 0, dur: 100, kind: 'number', params: { slot: 1, text: '−999', tone: 'damage' }, info: false });
    await new StepRunner(h, { cameraShake: true }).run({ seq: 1, group: 0, at: 0, dur: 100, kind: 'status_icon', params: { slot: 1, key: 'burn', label: 'X' }, info: false });
    expect(calls).toEqual(['wait 100', 'wait 100']);
  });

  it('sfx-Schritt meldet Klang und Cast-seq (die Szene vermeidet Doppelungen)', async () => {
    const { h, calls } = host();
    await new StepRunner(h, { cameraShake: true }).run({ seq: 7, group: 0, at: 0, dur: 0, kind: 'sfx', params: { sound: 'spell.frost.cast' }, info: false });
    await new StepRunner(h, { cameraShake: true }).run({ seq: 7, group: 0, at: 0, dur: 0, kind: 'sfx', params: { sound: 5 }, info: false });
    expect(calls).toEqual(['sfx spell.frost.cast 7', 'wait 0', 'wait 0']);
  });

  it('„Besiegt“ (anchored) steht über der Spalte der Figur, andere Banner in der Mitte', async () => {
    const { h } = host();
    const xs: (number | null | undefined)[] = [];
    h.banner = (_t, _d, x) => { xs.push(x); };
    const r = new StepRunner(h, { cameraShake: true });
    await r.run(item('banner', { slot: 2, text: 'Besiegt', anchored: true }));
    await r.run(item('banner', { slot: 2, text: 'Glutfunke' }));
    await r.run({ ...item('banner', { slot: 2, text: 'Besiegt', anchored: true }), info: false });
    expect(xs).toEqual([200, null, null]);
  });

  it('informationstragende Schritte landen im DOM-Spiegel (data-feedback)', async () => {
    const { h } = host();
    const mirror = new FeedbackMirror(document.body);
    const r = new StepRunner(h, { cameraShake: true, mirror });
    await r.run(item('number', { slot: 1, text: '−12', tone: 'damage', feedback: 'damage' }, 3));
    await r.run(item('banner', { text: 'Runde 2' }, 4));
    await r.run({ ...item('number', { slot: 1, text: '−99', tone: 'damage', feedback: 'damage' }, 5), info: false });
    const spans = [...mirror.el.querySelectorAll('[data-feedback]')].map((e) => `${(e as HTMLElement).dataset.feedback}:${e.textContent}`);
    expect(spans).toEqual(['damage:−12', 'banner:Runde 2']);
    mirror.destroy();
  });

  it('Statussymbol zeigt den deutschen Namen', async () => {
    const { h, calls } = host();
    await new StepRunner(h, { cameraShake: true }).run(item('status_icon', { slot: 1, key: 'burn', label: 'Verbrennung', change: 'add' }));
    expect(calls[0]).toBe('float 100 + Verbrennung status');
  });

  it('Zahl ohne bekannten Platz geht nicht verloren: sie erscheint als Banner', async () => {
    const { h, calls } = host();
    await new StepRunner(h, { cameraShake: true }).run(item('number', { slot: 9, text: 'Verfehlt', tone: 'miss' }));
    expect(calls[0]).toBe('banner Verfehlt');
  });

  it('Choreografieschritte nutzen Wirker und Ziel des Casts', async () => {
    const { h, calls } = host();
    const r = new StepRunner(h, { cameraShake: true });
    r.setCasts(castsOf([{ seq: 5, type: 'cast', payload: { actor: 0, target: 2 } }]));
    await r.run(item('projectile', {}, 5));
    await r.run(item('hit_react', {}, 5));
    await r.run(item('rune_circle', { scale: 1 }, 5));
    expect(calls.filter((c) => !c.startsWith('wait'))).toEqual(['projectile 0->200', 'hit 2', 'ring 0']);
    expect(castsOf([{ seq: 5, type: 'cast', payload: { actor: 0, target: 2, school: 'frost' } }]).get(5)).toEqual({ actor: 0, target: 2, school: 'frost' });
  });

  it('Kamerawackeln nur, wenn das Profil es erlaubt', async () => {
    const off = host();
    await new StepRunner(off.h, { cameraShake: false }).run(item('shake', { intensity: 0.01 }));
    expect(off.calls).toEqual(['wait 300']);
    const on = host();
    await new StepRunner(on.h, { cameraShake: true }).run(item('shake', { intensity: 0.01 }));
    expect(on.calls[0]).toBe('shake');
  });

  it('ein Zeichenfehler hält den Ablauf nicht an', async () => {
    const { h, calls } = host();
    h.banner = () => { throw new Error('kaputt'); };
    await expect(new StepRunner(h, { cameraShake: true }).run(item('banner', { text: 'Runde 2' }))).resolves.toBeUndefined();
    expect(calls).toEqual(['wait 300']);
  });

  it('Ereignisse lösen die Animation der Figuren aus: Wirken, Schaden, Heilung, Niederlage, Statusfarbe, Ergebnis', async () => {
    const { h } = host();
    const cues: RigCue[] = [];
    h.rigCue = (c) => cues.push(c);
    const r = new StepRunner(h, { cameraShake: true });
    r.setEventTypes(eventTypesOf([
      { seq: 1, type: 'cast' }, { seq: 2, type: 'damage' }, { seq: 3, type: 'status_add' }, { seq: 4, type: 'defeat' }, { seq: 5, type: 'result' },
    ]));
    await r.run(item('banner', { slot: 0, spell: 'inferno.funkenschlag', school: 'inferno', text: 'Funkenschlag' }, 1));
    await r.run(item('number', { slot: 1, text: '−12', tone: 'damage', hp: 3 }, 2));
    await r.run(item('status_icon', { slot: 1, key: 'burn', label: 'Verbrennung', change: 'add' }, 3));
    await r.run(item('banner', { slot: 1, text: 'Besiegt' }, 4));
    await r.run(item('banner', { text: 'Sieg', result: 'victory' }, 5));
    expect(cues).toEqual([
      { kind: 'anim', slot: 0, anim: 'cast' },
      { kind: 'anim', slot: 1, anim: 'hit' },
      { kind: 'status', slot: 1, key: 'burn', on: true },
      { kind: 'anim', slot: 1, anim: 'defeat' },
      { kind: 'result', result: 'victory' },
    ]);
  });

  it('Choreografieeffekte (info = false) und Szenen ohne Rig lösen keine Animation aus', async () => {
    const { h } = host();
    const cues: RigCue[] = [];
    h.rigCue = (c) => cues.push(c);
    const r = new StepRunner(h, { cameraShake: true });
    r.setEventTypes(eventTypesOf([{ seq: 1, type: 'cast' }]));
    await r.run({ ...item('banner', { slot: 0, text: 'x' }, 1), info: false });
    expect(cues).toEqual([]);
    const plain = host();
    plain.h.rigCue = undefined;
    await expect(new StepRunner(plain.h, { cameraShake: true }).run(item('banner', { slot: 0, text: 'x' }, 1))).resolves.toBeUndefined();
    expect(plain.calls).toEqual(['banner x', 'wait 300']);
  });
});

describe('StepRunner: Schritte der Signaturzauber Teil D', () => {
  it('Spielarten werden durchgereicht, `all` trifft die ganze Seite des Ziels, Umgebungsblitze haben kein Ziel', async () => {
    const { h, calls } = host();
    h.teamSlots = (slot) => (slot >= 1 ? [1, 2] : [0]);
    const r = new StepRunner(h, { cameraShake: true, particleBudget: 8 });
    r.setCasts(castsOf([{ seq: 5, type: 'cast', payload: { actor: 0, target: 1 } }]));
    const run = (kind: StepKind, params: Record<string, unknown> = {}) => r.run({ seq: 5, group: 0, at: 0, dur: 400, kind, params, info: false });
    await run('light', { mood: 'eclipse', strength: 5 });
    await run('light', { mood: 'disco' });
    await run('camera_path', { move: 'dutch_tilt', on: 'target' });
    await run('shake', { pattern: 'thunder' });
    await run('hit_react', { style: 'jolt', all: true });
    await run('hit_react', { style: 'wither' });
    await run('lightning', { ambient: true, extra: 99 });
    await run('lightning', { all: true, extra: 1 });
    await run('roots', { mode: 'bind', toward: 0.5, all: true, count: 99 });
    await run('crystal_spikes', { mode: 'wave', toward: 0.5, count: 3 });
    await run('storm_clouds', { count: 99 });
    expect(calls.filter((c) => !c.startsWith('wait'))).toEqual([
      'light eclipse 0.8', 'camera dutch_tilt 100', 'shake thunder', 'hit 1 jolt', 'hit 2 jolt', 'hit 1 wither',
      'lightning  8', 'lightning 100+200 1', 'roots bind 50 100+200 8', 'spikes wave 50->100 3', 'clouds 8',
    ]);
  });

  it('ohne Kamerabewegung (Einstellung) kein Beben und keine Kamerafahrt', async () => {
    const { h, calls } = host();
    const r = new StepRunner(h, { cameraShake: false });
    r.setCasts(castsOf([{ seq: 5, type: 'cast', payload: { actor: 0, target: 1 } }]));
    await r.run({ seq: 5, group: 0, at: 0, dur: 400, kind: 'shake', params: { pattern: 'quake' }, info: false });
    expect(calls.filter((c) => !c.startsWith('wait'))).toEqual([]);
  });
});
