// Grund- und Zweitzauber und Elementarreaktionen (M3-C Task 23). Prüft:
// - Format: jede neue Datei besteht schema.json und den Parser, Schlüssel = Datei = Zauber bzw. Reaktion im Content.
// - Vollständigkeit: jeder der 24 Zauber aus content/spells hat eine eigene Choreografie, jede Reaktion aus
//   content/reactions.json eine eigene Inszenierung.
// - Eigenständigkeit: keine zwei Choreografien (alle Dateien, voll und kurz) mit identischer Schrittfolge; die 16 Grund-
//   und Zweitzauber unterscheiden sich zusätzlich paarweise in ihren gezeichneten Schrittarten.
// - Kleiner als Signaturzauber: keine Beschwörung, kein Arenalicht, keine Kamerafahrt/-fokus, keine Zeitlupe, keine
//   gezeichneten Signaturformen (Ruling 17), höchstens halb so lang wie der kürzeste Signaturzauber; Schulklang je Zauber.
// - Reaktionen: eigene Formen je Reaktion, passend zur Mechanik (Spec §7.7), bedingte Schritte über `when`, Planung
//   ab dem Ereignis `reaction`, Folgeereignisse nach dem Treffermoment der Inszenierung.
// - Profil Niedrig und reduzierte Bewegung verlieren keine Kampfinformation.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import schema from './schema.json';
import {
  DURATION_CAPS, MINOR_STEP_KINDS, REACTION_PREFIX, REACTION_STEP_KINDS, STEP_CLASS, loadChoreographies, parseChoreography, stepWhen,
  type Choreography, type Step, type StepKind,
} from './choreography';
import { planDuration, planPlayback, type PlaybackContext } from '../eventPlayer';
import { StepRunner, castsOf, type StepHost } from '../stepRunner';
import type { CombatEvent } from '../types';
import { isCueKey } from '../../audio/cues';
import type { GraphicsProfile } from '../../state/graphicsProfile';

type Schema = Record<string, unknown>;
function validate(value: unknown, s: Schema, root: Schema, path = '$'): string[] {
  if (typeof s.$ref === 'string') return validate(value, (root.$defs as Record<string, Schema>)[s.$ref.replace('#/$defs/', '')]!, root, path);
  const errs: string[] = [];
  if (Array.isArray(s.enum) && !s.enum.includes(value)) errs.push(`${path}: nicht in enum`);
  const type = s.type;
  if (type === 'object') {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return [`${path}: kein Objekt`];
    const v = value as Record<string, unknown>;
    for (const r of (s.required as string[] | undefined) ?? []) if (!(r in v)) errs.push(`${path}.${r}: fehlt`);
    const props = (s.properties as Record<string, Schema> | undefined) ?? {};
    for (const [k, x] of Object.entries(v)) {
      if (props[k]) errs.push(...validate(x, props[k]!, root, `${path}.${k}`));
      else if (s.additionalProperties === false) errs.push(`${path}.${k}: nicht erlaubt`);
    }
  } else if (type === 'array') {
    if (!Array.isArray(value)) return [`${path}: keine Liste`];
    value.forEach((x, i) => errs.push(...validate(x, s.items as Schema, root, `${path}[${i}]`)));
  } else if (type === 'number') {
    if (typeof value !== 'number') return [`${path}: keine Zahl`];
  } else if (type === 'string') {
    if (typeof value !== 'string') return [`${path}: kein Text`];
    if (typeof s.minLength === 'number' && value.length < s.minLength) errs.push(`${path}: zu kurz`);
    if (typeof s.pattern === 'string' && !new RegExp(s.pattern).test(value)) errs.push(`${path}: Muster`);
  } else if (type === 'boolean' && typeof value !== 'boolean') errs.push(`${path}: kein Boolean`);
  return errs;
}

/* ------------------------------------------------------------ Content und Dateien */

interface ContentSpell { key: string; school: string; tags: string[]; target: string; effects: { type: string; target: string; status?: string }[] }
const readJson = <T,>(rel: string): T => JSON.parse(readFileSync(join(process.cwd(), rel), 'utf8')) as T;
const SCHOOLS = ['inferno', 'frost', 'tempest', 'nature', 'umbra', 'celestial', 'astral', 'chronos'] as const;
const CONTENT: ContentSpell[] = SCHOOLS.flatMap((s) => readJson<{ spells: ContentSpell[] }>(`content/spells/${s}.json`).spells);
const REACTIONS = readJson<{ reactions: { key: string; name: string; pair: string[] }[] }>('content/reactions.json').reactions;
const BASE = CONTENT.filter((s) => !s.tags.includes('signature'));
const SIGNATURES = CONTENT.filter((s) => s.tags.includes('signature'));
/** Neu in Task 23 (Glutfunke und Kristallschild stammen aus dem Gate, Task 15). */
const NEW = BASE.filter((s) => s.key !== 'inferno.glutfunke' && s.key !== 'frost.kristallschild');

const RAW: Record<string, unknown> = import.meta.glob('./*.json', { eager: true, import: 'default' });
const rawOf = (key: string) => RAW[`./${key}.json`];
const MAP = loadChoreographies();
const choreo = (key: string): Choreography => { const c = MAP.get(key); if (!c) throw new Error(`keine Choreografie ${key}`); return c; };

const end = (steps: readonly Step[]) => steps.reduce((m, s) => Math.max(m, s.at + s.dur), 0);
const ordered = (steps: readonly Step[]) => [...steps].sort((a, b) => a.at - b.at || a.kind.localeCompare(b.kind));
const sequence = (steps: readonly Step[]) => ordered(steps).map((s) => s.kind).join(' › ');
const drawn = (steps: readonly Step[]) => new Set(steps.filter((s) => STEP_CLASS[s.kind] === 'drawn').map((s) => s.kind));
const kinds = (c: Choreography) => new Set([...c.full, ...c.short].map((s) => s.kind));

/** Gezeichnete Grundformen, die alle Zauber teilen dürfen (Gate-Bestand, Task 15). Alles andere aus Signaturen ist tabu. */
const GENERIC_DRAWN = new Set<StepKind>(['rune_circle', 'particles', 'projectile', 'beam', 'area', 'flash', 'darken', 'ground_effect']);
const SIGNATURE_ONLY = new Set<StepKind>(SIGNATURES.flatMap((s) => [...drawn([...choreo(s.key).full, ...choreo(s.key).short])]).filter((k) => !GENERIC_DRAWN.has(k)));

/* ------------------------------------------------------------ Ereignisse wie vom Server */

let seq = 0;
const ev = (type: CombatEvent['type'], payload: Record<string, unknown>): CombatEvent => ({ seq: ++seq, round: 2, type, payload });
/** Zug eines Grundzaubers aus seinen Content-Effekten (Wirker 0, Gegner 1 und 2). */
function turn(spell: ContentSpell): CombatEvent[] {
  const self = spell.target === 'self' || spell.target === 'ally';
  const out: CombatEvent[] = [ev('cast', { actor: 0, spell: spell.key, target: self ? 0 : 1, school: spell.school, essence: 2 })];
  for (const e of spell.effects) {
    const targets = e.target === 'all_enemies' ? [1, 2] : e.target === 'self' || e.target === 'ally' ? [0] : [1];
    for (const t of targets) {
      if (e.type === 'damage' || e.type === 'drain') out.push(ev('hit', { actor: 0, target: t }), ev('damage', { source: 0, target: t, amount: 20, hp: 60, school: spell.school, crit: false }));
      else if (e.type === 'heal') out.push(ev('heal', { target: t, amount: 13, hp: 90 }));
      else if (e.type === 'shield') out.push(ev('status_add', { target: t, key: 'shield', turns: 2, stacks: 1, school: null }));
      else if (e.type === 'status' && e.status) out.push(ev('status_add', { target: t, key: e.status, turns: 2, stacks: 1, school: spell.school }));
      else if (e.type === 'modify_duration') out.push(ev('status_tick', { target: t, key: 'slow', effect: 'modify_duration', side: 'debuff', delta: 1 }));
    }
    if (e.type === 'drain') out.push(ev('heal', { target: 0, amount: 10, hp: 95 }));
  }
  return out;
}
/** Zug mit Reaktion wie Reactions::resolve: Partnerzauber trifft, `reaction`, Folgeereignisse. */
type Skew = false | 'debuff' | 'buff' | 'both';
function reactionTurn(key: string, opts: { stun?: boolean; heal?: boolean; purge?: boolean; skew?: Skew } = {}): CombatEvent[] {
  const spell = { wildfire: 'nature.lebensfunke', crystal_discharge: 'tempest.blitzschlag', arcane_eclipse: 'celestial.lichtstrahl', spacetime_rift: 'astral.sternenfunke' }[key]!;
  const school = spell.split('.')[0];
  const out = [
    ev('cast', { actor: 0, spell, target: 1, school, essence: 1 }),
    ev('hit', { actor: 0, target: 1 }),
    ev('damage', { source: 0, target: 1, amount: 20, hp: 70, school, crit: false }),
    ev('reaction', { key, pair: [], contributors: [0], target: 1, consumed: 'x' }),
  ];
  if (key === 'arcane_eclipse' && opts.purge !== false) out.push(ev('status_expire', { target: 1, key: 'empower', school: null, reason: 'reaction' }));
  out.push(ev('damage', { source: 0, target: 1, amount: 27, hp: 43, school: null, crit: false, reaction: key }));
  if (key === 'arcane_eclipse' && opts.heal !== false) out.push(ev('heal', { target: 0, amount: 6, hp: 80 }));
  if (key === 'wildfire') for (const t of [1, 2]) out.push(ev('status_add', { target: t, key: 'burn', turns: 2, stacks: 1, school: 'inferno' }));
  if (key === 'crystal_discharge' && opts.stun) out.push(ev('status_add', { target: 1, key: 'stun', turns: 1, stacks: 1, school: null }));
  // Wie StatusEngine::modifyDuration: ein `status_tick` je Seite, nur wenn sich auf dieser Seite etwas verschob.
  const skew = opts.skew ?? 'debuff';
  if (key === 'spacetime_rift' && (skew === 'debuff' || skew === 'both')) out.push(ev('status_tick', { target: 1, effect: 'modify_duration', side: 'debuff', delta: 1, statuses: [{ key: 'weaken', turns: 3 }] }));
  if (key === 'spacetime_rift' && (skew === 'buff' || skew === 'both')) out.push(ev('status_tick', { target: 1, effect: 'modify_duration', side: 'buff', delta: -1, statuses: [{ key: 'empower', turns: 1 }] }));
  return out;
}

const ctx = (o: Partial<PlaybackContext> = {}): PlaybackContext => ({ speed: 1, profile: 'high', reducedMotion: false, choreos: MAP, onUnknownEvent: () => undefined, youSlot: 0, ...o });
const PROFILES: GraphicsProfile[] = ['low', 'high', 'ultra'];

/* ------------------------------------------------------------ Tests */

describe('Grund- und Zweitzauber, Reaktionen: Format und Vollständigkeit', () => {
  it('Content: 16 Grund- und Zweitzauber, davon 14 neu in Task 23; vier Reaktionen', () => {
    expect(BASE).toHaveLength(16);
    expect(NEW).toHaveLength(14);
    expect(REACTIONS.map((r) => r.key).sort()).toEqual(['arcane_eclipse', 'crystal_discharge', 'spacetime_rift', 'wildfire']);
  });

  it.each(NEW.map((s) => s.key))('%s besteht schema.json und den Parser, ist kein Signaturzauber, voll ≤ 2 s, kurz ≤ 1 s', (key) => {
    expect(validate(rawOf(key), schema as Schema, schema as Schema)).toEqual([]);
    const c = parseChoreography(rawOf(key));
    expect(c.key).toBe(key);
    expect(c.signature).toBe(false);
    expect(end(c.full)).toBeLessThanOrEqual(DURATION_CAPS.normal.full);
    expect(end(c.short)).toBeLessThanOrEqual(DURATION_CAPS.normal.short);
  });

  it.each(REACTIONS.map((r) => r.key))('Reaktion %s: eigene Datei reaction.<schlüssel>.json, besteht Schema und Parser, normale Dauergrenzen', (key) => {
    const raw = rawOf(`${REACTION_PREFIX}${key}`);
    expect(raw, key).toBeDefined();
    expect(validate(raw, schema as Schema, schema as Schema)).toEqual([]);
    const c = parseChoreography(raw);
    expect(c.key).toBe(`${REACTION_PREFIX}${key}`);
    expect(c.signature).toBe(false);
  });

  it('jeder der 24 Zauber hat eine eigene Choreografie (keiner fällt auf _fallback zurück); die Laufzeit lädt alles fehlerfrei', () => {
    const errors: string[] = [];
    // Frisch aufgebaut, damit Fehler hier gemeldet werden (loadChoreographies merkt sich den ersten Aufruf).
    const keys = Object.keys(RAW).filter((f) => !/schema\.json$/.test(f));
    for (const f of keys) {
      try { parseChoreography(RAW[f]); } catch (e) { errors.push(`${f}: ${(e as Error).message}`); }
    }
    expect(errors).toEqual([]);
    for (const s of CONTENT) expect(MAP.has(s.key), s.key).toBe(true);
    // + _fallback + Urteil des Bosses (enemy.forgotten_guardian.urteil_der_ewigkeit, Task 24)
    expect(MAP.size).toBe(CONTENT.length + REACTIONS.length + 2);
    expect(MAP.has('enemy.forgotten_guardian.urteil_der_ewigkeit')).toBe(true);
  });

  it('der Parser prüft `when` (Ereignistyp, Felder) und die Spielarten der neuen Schritte', () => {
    const doc = (step: Record<string, unknown>) => ({ key: 'x.y', full: [{ at: 0, dur: 100, ...step }], short: [] });
    expect(() => parseChoreography(doc({ kind: 'stun_stars', params: { when: { event: 'teleport' } } }))).toThrow(/when\.event/);
    expect(() => parseChoreography(doc({ kind: 'stun_stars', params: { when: { event: 'status_add', code: 'x' } } }))).toThrow(/when\.code/);
    expect(() => parseChoreography(doc({ kind: 'stun_stars', params: { when: { event: 'status_add', key: 'Stun!' } } }))).toThrow(/when\.key/);
    expect(() => parseChoreography(doc({ kind: 'glyph', params: {} }))).toThrow(/sigil/);
    expect(() => parseChoreography(doc({ kind: 'glyph', params: { sigil: 'skull' } }))).toThrow(/sigil/);
    expect(() => parseChoreography(doc({ kind: 'sprout', params: { mode: 'weave' } }))).toThrow(/mode/);
    expect(() => parseChoreography(doc({ kind: 'motes', params: { mode: 'fall' } }))).not.toThrow();
    expect(() => parseChoreography(doc({ kind: 'skew_marks', params: { when: { event: 'status_tick', side: 'Buff' }, mode: 'buff' } }))).toThrow(/when\.side/);
    expect(() => parseChoreography(doc({ kind: 'skew_marks', params: {} }))).toThrow(/mode/);
    expect(() => parseChoreography(doc({ kind: 'eclipse', params: { mode: 'both' } }))).toThrow(/mode/);
    expect(stepWhen(parseChoreography(doc({ kind: 'skew_marks', params: { mode: 'buff', when: { event: 'status_tick', side: 'buff' } } })).full[0]!)).toEqual({ event: 'status_tick', side: 'buff' });
  });
});

describe('Eigenständigkeit (Task 23: keine zwei Choreografien mit identischer Schrittfolge)', () => {
  const all = [...MAP.entries()];

  it('alle Choreografien (Zauber, Reaktionen, _fallback): volle Schrittfolgen paarweise verschieden', () => {
    const owner = new Map<string, string>();
    const clash: string[] = [];
    for (const [key, c] of all) {
      const s = sequence(c.full);
      const prev = owner.get(s);
      if (prev !== undefined) clash.push(`${prev} = ${key}: ${s}`);
      owner.set(s, key);
    }
    expect(clash).toEqual([]);
  });

  it('alle Choreografien: kurze Schrittfolgen paarweise verschieden', () => {
    const owner = new Map<string, string>();
    const clash: string[] = [];
    for (const [key, c] of all) {
      const s = sequence(c.short);
      const prev = owner.get(s);
      if (prev !== undefined) clash.push(`${prev} = ${key}: ${s}`);
      owner.set(s, key);
    }
    expect(clash).toEqual([]);
  });

  it('Gegenprobe: ein nur umgefärbter und zeitlich verschobener Zauber hätte dieselbe Schrittfolge', () => {
    const a = choreo('frost.eissplitter');
    const b: Choreography = { ...a, key: 'x.y', full: a.full.map((s) => ({ ...s, at: s.at + 10, params: { ...s.params, color: '#000000' } })) };
    expect(sequence(b.full)).toBe(sequence(a.full));
  });

  it('die 16 Grund- und Zweitzauber unterscheiden sich paarweise in ihren gezeichneten Schrittarten (nicht nur in der Reihenfolge)', () => {
    const sets = BASE.map((s) => [s.key, [...drawn(choreo(s.key).full)].sort().join(',')] as const);
    const seen = new Map<string, string>();
    const clash: string[] = [];
    for (const [key, id] of sets) {
      if (seen.has(id)) clash.push(`${seen.get(id)} = ${key}: ${id}`);
      seen.set(id, key);
    }
    expect(clash).toEqual([]);
  });
});

describe('Grundzauber: kleiner als Signaturzauber, erkennbar je Schule', () => {
  const minLen = Math.min(...SIGNATURES.map((s) => end(choreo(s.key).full)));

  it.each(BASE.map((s) => s.key))('%s: keine Beschwörung, kein Arenalicht, keine Kamerafahrt, keine Zeitlupe, keine Signaturformen; höchstens halb so lang wie der kürzeste Signaturzauber', (key) => {
    const c = choreo(key);
    const k = kinds(c);
    for (const banned of ['summon', 'summon_anim', 'light', 'camera_path', 'camera_focus', 'camera_zoom', 'slowmo'] as StepKind[]) expect(k.has(banned), `${key}: ${banned}`).toBe(false);
    for (const x of k) expect(SIGNATURE_ONLY.has(x), `${key} nutzt die Signaturform ${x}`).toBe(false);
    for (const x of k) expect((REACTION_STEP_KINDS as readonly string[]).includes(x), `${key} nutzt die Reaktionsform ${x}`).toBe(false);
    expect(end(c.full)).toBeLessThanOrEqual(minLen / 2);
    // Gemalte Signatur-Texturen (Lichtfeder, Sternenfragment) sind je Kampf nur für die Signaturschule geladen: Grundzauber nicht.
    for (const s of [...c.full, ...c.short]) expect(['star_fragment', 'light_feather']).not.toContain(s.params.texture);
  });

  it('Signaturzauber nutzen keine der neuen Formen (Ruling 17 bleibt unberührt)', () => {
    for (const s of SIGNATURES) for (const k of kinds(choreo(s.key))) {
      expect((MINOR_STEP_KINDS as readonly string[]).includes(k) || (REACTION_STEP_KINDS as readonly string[]).includes(k), `${s.key}: ${k}`).toBe(false);
    }
  });

  it.each(NEW.map((s) => s.key))('%s: eigener Schulklang (spellfx.<schule>.*), eine neue Form aus Task 23, Treffermoment am passenden Ereignis', (key) => {
    const c = choreo(key);
    const school = key.split('.')[0]!;
    const sfx = c.full.filter((s) => s.kind === 'sfx').map((s) => String(s.params.sound));
    expect(sfx.length, key).toBeGreaterThan(0);
    for (const sound of sfx) { expect(isCueKey(sound), sound).toBe(true); expect(sound.startsWith(`spellfx.${school}.`), sound).toBe(true); }
    for (const v of [c.full, c.short]) expect(v.some((s) => (MINOR_STEP_KINDS as readonly string[]).includes(s.kind)), key).toBe(true);
    const spell = BASE.find((s) => s.key === key)!;
    const events = turn(spell);
    for (const v of [c.full, c.short]) {
      const wait = v.find((s) => s.kind === 'wait_for_event');
      expect(wait, key).toBeDefined();
      expect(events.some((e) => e.type === wait!.params.event), `${key}: ${String(wait!.params.event)}`).toBe(true);
    }
  });

  it('Flächenzauber treffen sichtbar alle Gegner, Lebensfunke alle Gegner des Wirkers, Donnerkette springt weiter', () => {
    const flags = (key: string, kind: StepKind) => choreo(key).full.filter((s) => s.kind === kind).map((s) => s.params);
    expect(flags('inferno.flammensturm', 'sweep')[0]?.all).toBe(true);
    expect(flags('inferno.flammensturm', 'hit_react')[0]?.all).toBe(true);
    expect(flags('nature.lebensfunke', 'hit_react')[0]?.foes).toBe(true);
    expect(flags('tempest.donnerkette', 'bolt')[0]?.chain).toBe(true);
  });

  it.each(BASE.map((s) => s.key))('%s: jedes Profil, voll/kurz, mit und ohne Bewegung – gleiche Kampfinformation', (key) => {
    const events = turn(BASE.find((s) => s.key === key)!);
    const info = (o: Partial<PlaybackContext>) => planPlayback(events, ctx(o)).filter((i) => i.info).map((i) => `${i.seq}:${i.kind}:${JSON.stringify(i.params)}`);
    const base = info({});
    expect(base.length).toBeGreaterThan(0);
    for (const profile of PROFILES) for (const speed of [1, 'short'] as const) for (const reducedMotion of [false, true]) {
      expect(info({ profile, speed, reducedMotion }), `${key} ${profile} ${speed} ${reducedMotion}`).toEqual(base);
    }
  });
});

describe('Elementarreaktionen: eigene Inszenierung je Reaktion', () => {
  const R = (key: string) => choreo(`${REACTION_PREFIX}${key}`);

  it('jede Reaktion hat eine eigene Reaktionsform, die keine andere Reaktion nutzt; nur Reaktionen nutzen Reaktionsformen', () => {
    for (const r of REACTIONS) {
      const own = [...kinds(R(r.key))].filter((k) => (REACTION_STEP_KINDS as readonly string[]).includes(k));
      const others = REACTIONS.filter((x) => x.key !== r.key).flatMap((x) => [...kinds(R(x.key))]);
      expect(own.filter((k) => !others.includes(k)).length, r.key).toBeGreaterThan(0);
    }
    for (const [key, c] of MAP) if (!key.startsWith(REACTION_PREFIX)) for (const k of kinds(c)) expect((REACTION_STEP_KINDS as readonly string[]).includes(k), `${key}: ${k}`).toBe(false);
  });

  it('passend zur Mechanik (Spec §7.7): Wildfeuer springt auf alle Gegner; Kristallentladung Bersten + Betäubung; Arkane Finsternis Reinigung + Lebensraub; Raumzeitbruch Riss + Dauern ±1', () => {
    const step = (key: string, kind: StepKind) => R(key).full.find((s) => s.kind === kind);
    expect(step('wildfire', 'wildfire_leap')?.params.foes).toBe(true);
    expect(step('wildfire', 'hit_react')?.params.foes).toBe(true);
    expect(step('crystal_discharge', 'crystal_burst')).toBeDefined();
    expect(stepWhen(step('crystal_discharge', 'stun_stars')!)).toEqual({ event: 'status_add', key: 'stun' });
    const all = (key: string, kind: StepKind) => R(key).full.filter((s) => s.kind === kind);
    expect(all('arcane_eclipse', 'eclipse').map((s) => [s.params.mode, stepWhen(s)])).toEqual([['disc', null], ['purge', { event: 'status_expire', reason: 'reaction' }]]);
    expect(stepWhen(step('arcane_eclipse', 'siphon')!)).toEqual({ event: 'heal' });
    expect(step('spacetime_rift', 'spacetime_tear')).toBeDefined();
    for (const v of ['full', 'short'] as const) {
      expect(R('spacetime_rift')[v].filter((s) => s.kind === 'skew_marks').map((s) => [s.params.mode, stepWhen(s)]), v).toEqual([
        ['debuff', { event: 'status_tick', effect: 'modify_duration', side: 'debuff' }],
        ['buff', { event: 'status_tick', effect: 'modify_duration', side: 'buff' }],
      ]);
      // Reinigung ebenso in der kurzen Variante nur bedingt.
      for (const s of R('arcane_eclipse')[v].filter((x) => x.kind === 'eclipse' && x.params.mode === 'purge')) expect(stepWhen(s), v).toEqual({ event: 'status_expire', reason: 'reaction' });
    }
    for (const r of REACTIONS) expect(R(r.key).full.some((s) => s.kind === 'wait_for_event' && s.params.event === 'damage'), r.key).toBe(true);
  });

  it.each(REACTIONS.map((r) => r.key))('%s: Planung ab dem Ereignis `reaction` (eigene seq), Folgen erst nach dem Treffermoment, Reihenfolge der Ereignisse bleibt', (key) => {
    const events = reactionTurn(key, { stun: true, skew: 'both' });
    const reaction = events.find((e) => e.type === 'reaction')!;
    const plan = planPlayback(events, ctx());
    const staged = plan.filter((i) => !i.info && i.seq === reaction.seq);
    expect(staged.length, key).toBe(R(key).full.length);
    const banner = plan.find((i) => i.info && i.seq === reaction.seq)!;
    expect(banner.params.text).toBe(`Reaktion: ${REACTIONS.find((r) => r.key === key)!.name}`);
    expect(Math.min(...staged.map((i) => i.at))).toBe(banner.at);
    const hit = staged.find((i) => i.kind === 'wait_for_event')!;
    const after = events.filter((e) => e.seq > reaction.seq);
    for (const e of after) for (const i of plan.filter((x) => x.info && x.seq === e.seq)) expect(i.at, `${key} ${e.type}`).toBeGreaterThanOrEqual(hit.at);
    const infos = plan.filter((i) => i.info && i.seq !== events[0]!.seq).map((i) => i.seq);
    expect(infos).toEqual([...infos].sort((a, b) => a - b));
    // Volle Inszenierung samt Zauber in einem vertretbaren Rahmen (Zauber ≤ 2 s + Reaktion ≤ 2 s + Rückmeldungen).
    expect(planDuration(plan)).toBeLessThan(5500);
  });

  it('bedingte Schritte: Betäubungssterne nur bei Betäubung, Lebensraubstrom nur bei Heilung, Dauerpfeile nur bei Dauerverschiebung', () => {
    const has = (events: CombatEvent[], kind: StepKind) => planPlayback(events, ctx()).some((i) => !i.info && i.kind === kind);
    expect(has(reactionTurn('crystal_discharge', { stun: true }), 'stun_stars')).toBe(true);
    expect(has(reactionTurn('crystal_discharge', { stun: false }), 'stun_stars')).toBe(false);
    expect(has(reactionTurn('crystal_discharge', { stun: false }), 'crystal_burst')).toBe(true);
    expect(has(reactionTurn('arcane_eclipse'), 'siphon')).toBe(true);
    expect(has(reactionTurn('arcane_eclipse', { heal: false }), 'siphon')).toBe(false);

    // Eine Betäubung aus dem Zauberabschnitt (vor der Reaktion) zählt nicht für die Reaktion.
    const events = reactionTurn('crystal_discharge');
    events.splice(3, 0, ev('status_add', { target: 1, key: 'stun', turns: 1, stacks: 1, school: null }));
    const first = events[0]!.seq;
    events.forEach((e, i) => { e.seq = first + i; });
    expect(events[3]!.type).toBe('status_add');
    expect(has(events, 'stun_stars')).toBe(false);
  });

  it('Arkane Finsternis: Splitter (verschluckte Stärkungen) nur, wenn der Server entfernte Stärkungen meldet', () => {
    for (const speed of [1, 'short'] as const) {
      const modes = (events: CombatEvent[]) => planPlayback(events, ctx({ speed })).filter((i) => !i.info && i.kind === 'eclipse').map((i) => i.params.mode);
      expect(modes(reactionTurn('arcane_eclipse')), String(speed)).toEqual(['disc', 'purge']);
      expect(modes(reactionTurn('arcane_eclipse', { purge: false })), String(speed)).toEqual(['disc']);
      // Ein Ablauf aus anderem Grund (Laufzeit) ist keine Reinigung.
      const other = reactionTurn('arcane_eclipse', { purge: false });
      other.push(ev('status_expire', { target: 1, key: 'empower', school: null, reason: 'duration' }));
      expect(modes(other), String(speed)).toEqual(['disc']);
    }
  });

  it.each([
    ['debuff', ['debuff']],
    ['buff', ['buff']],
    ['both', ['debuff', 'buff']],
    [false, []],
  ] as const)('Raumzeitbruch: Dauerpfeile je gemeldeter Seite (%s)', (skew, expected) => {
    for (const speed of [1, 'short'] as const) {
      const plan = planPlayback(reactionTurn('spacetime_rift', { skew }), ctx({ speed }));
      expect(plan.filter((i) => !i.info && i.kind === 'skew_marks').map((i) => i.params.mode), String(speed)).toEqual(expected);
      expect(plan.some((i) => !i.info && i.kind === 'spacetime_tear'), String(speed)).toBe(true);
    }
  });

  it('der Zeichner bekommt die Seite der Dauerpfeile und den Modus der Finsternis als mode', async () => {
    const seen: string[] = [];
    const host = new Proxy({} as StepHost, {
      get: (_t, prop: string) => {
        if (prop === 'slotPoint') return (slot: number) => ({ x: slot * 100, y: 200 });
        if (prop === 'center') return () => ({ x: 0, y: 0 });
        if (prop === 'summonPoint') return () => null;
        if (prop === 'wait') return () => Promise.resolve();
        if (prop === 'spellFx') return (kind: string, fx: { mode: string | null }) => seen.push(`${kind}:${fx.mode ?? '-'}`);
        if (prop === 'then') return undefined;
        return () => undefined;
      },
    });
    for (const events of [reactionTurn('spacetime_rift', { skew: 'buff' }), reactionTurn('arcane_eclipse', { purge: false })]) {
      const runner = new StepRunner(host, { cameraShake: true });
      runner.setCasts(castsOf(events));
      for (const it of planPlayback(events, ctx())) await runner.run(it);
    }
    expect(seen.filter((x) => x.startsWith('skew_marks'))).toEqual(['skew_marks:buff']);
    expect(seen.filter((x) => x.startsWith('eclipse'))).toEqual(['eclipse:disc']);
  });

  it('ohne Reaktionsdatei bleibt es beim Banner (kein Rückfall auf _fallback)', () => {
    const events = reactionTurn('wildfire');
    const reaction = events.find((e) => e.type === 'reaction')!;
    const choreos = new Map([...MAP].filter(([k]) => !k.startsWith(REACTION_PREFIX)));
    const plan = planPlayback(events, ctx({ choreos }));
    expect(plan.filter((i) => i.seq === reaction.seq).map((i) => i.kind)).toEqual(['banner']);
  });

  it('die Engine zeichnet Reaktionen am Ziel und Wirker aus der Payload: Wildfeuer an allen Gegnern, Lebensraub vom Ziel zum Wirker', async () => {
    const calls: string[] = [];
    const host = new Proxy({} as StepHost, {
      get: (_t, prop: string) => {
        if (prop === 'slotPoint') return (slot: number) => ({ x: slot * 100, y: 200 });
        if (prop === 'center') return () => ({ x: 0, y: 0 });
        if (prop === 'summonPoint') return () => null;
        if (prop === 'foeSlots') return (slot: number) => (slot === 0 ? [1, 2] : [0]);
        if (prop === 'teamSlots') return (slot: number) => (slot === 0 ? [0] : [1, 2]);
        if (prop === 'wait') return () => Promise.resolve();
        if (prop === 'spellFx') return (kind: string, fx: { from: { x: number } | null; to: { x: number } | null; slots: number[] }) => calls.push(`${kind} ${fx.from?.x ?? '-'}->${fx.to?.x ?? '-'} [${fx.slots.join(',')}]`);
        if (prop === 'then') return undefined;
        return () => undefined;
      },
    });
    for (const key of ['wildfire', 'arcane_eclipse']) {
      const events = reactionTurn(key);
      const runner = new StepRunner(host, { cameraShake: true });
      runner.setCasts(castsOf(events));
      for (const it of planPlayback(events, ctx())) await runner.run(it);
    }
    expect(calls).toContain('wildfire_leap 0->100 [1,2]');
    expect(calls).toContain('eclipse 0->100 [1]');
    expect(calls).toContain('siphon 0->100 [1]');
  });

  it.each(REACTIONS.map((r) => r.key))('%s: jedes Profil, voll/kurz, mit und ohne Bewegung – gleiche Kampfinformation', (key) => {
    const events = reactionTurn(key, { stun: true });
    const info = (o: Partial<PlaybackContext>) => planPlayback(events, ctx(o)).filter((i) => i.info).map((i) => `${i.seq}:${i.kind}:${JSON.stringify(i.params)}`);
    const base = info({});
    for (const profile of PROFILES) for (const speed of [1, 2, 'short'] as const) for (const reducedMotion of [false, true]) {
      expect(info({ profile, speed, reducedMotion }), `${key} ${profile} ${speed} ${reducedMotion}`).toEqual(base);
    }
  });
});
