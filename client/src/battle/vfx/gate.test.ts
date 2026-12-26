// Gate-Choreografien (M3-C Task 15): Glutfunke, Kristallschild, Ruf des Feuerwyrms. Prüft Schema, Parser, Dauern
// (voll/kurz), die Reihenfolge der Wyrm-Inszenierung (Direktive 06), dass Profil Niedrig und reduzierte Bewegung
// keine Kampfinformation verlieren (Zahlen, Status, Schildanzeige) und dass die Schildblase nur Serverereignissen folgt.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import schema from './schema.json';
import fallbackJson from './_fallback.json';
import glutfunkeJson from './inferno.glutfunke.json';
import kristallschildJson from './frost.kristallschild.json';
import wyrmJson from './inferno.ruf_des_feuerwyrms.json';
import { DURATION_CAPS, loadChoreographies, parseChoreography, type Choreography, type Step } from './choreography';
import { planDuration, planPlayback, stepVisible, type PlaybackContext } from '../eventPlayer';
import type { CombatEvent } from '../types';
import { applyShieldChanges, shieldChangeOf, shieldSlotsOf } from '../shieldState';
import { summonRigDef } from '../summonManifest';
import { animDuration, type EnemyAnim } from '../enemyRig';
import { isCueKey } from '../../audio/cues';
import { TRAINING_THEME, trainingThemePlan } from '../arenaThemes/training';
import type { GraphicsProfile } from '../../state/graphicsProfile';

/* ------------------------------------------------------------ kleiner Prüfer für die Teilmenge von JSON Schema */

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
    if (typeof s.minimum === 'number' && value < s.minimum) errs.push(`${path}: < minimum`);
    if (typeof s.maximum === 'number' && value > s.maximum) errs.push(`${path}: > maximum`);
  } else if (type === 'string') {
    if (typeof value !== 'string') return [`${path}: kein Text`];
    if (typeof s.minLength === 'number' && value.length < s.minLength) errs.push(`${path}: zu kurz`);
    if (typeof s.pattern === 'string' && !new RegExp(s.pattern).test(value)) errs.push(`${path}: Muster`);
  } else if (type === 'boolean' && typeof value !== 'boolean') errs.push(`${path}: kein Boolean`);
  return errs;
}

/* ------------------------------------------------------------ Hilfen */

const FILES = {
  'inferno.glutfunke': glutfunkeJson,
  'frost.kristallschild': kristallschildJson,
  'inferno.ruf_des_feuerwyrms': wyrmJson,
} as const;
type GateKey = keyof typeof FILES;
const GATE: Record<GateKey, Choreography> = {
  'inferno.glutfunke': parseChoreography(glutfunkeJson),
  'frost.kristallschild': parseChoreography(kristallschildJson),
  'inferno.ruf_des_feuerwyrms': parseChoreography(wyrmJson),
};
const end = (steps: readonly Step[]) => steps.reduce((m, s) => Math.max(m, s.at + s.dur), 0);
const first = (steps: readonly Step[], kind: Step['kind'], pred: (s: Step) => boolean = () => true) => steps.find((s) => s.kind === kind && pred(s));
const choreos = new Map<string, Choreography>([['_fallback', parseChoreography(fallbackJson)], ...Object.entries(GATE)]);
const ctx = (o: Partial<PlaybackContext> = {}): PlaybackContext => ({
  speed: 1, profile: 'high', reducedMotion: false, choreos, onUnknownEvent: () => undefined, youSlot: 0,
  spellNames: { 'inferno.glutfunke': 'Glutfunke', 'frost.kristallschild': 'Kristallschild', 'inferno.ruf_des_feuerwyrms': 'Ruf des Feuerwyrms' }, ...o,
});

let seq = 0;
const ev = (type: CombatEvent['type'], payload: Record<string, unknown>): CombatEvent => ({ seq: ++seq, round: 2, type, payload });
/** Ereignisse eines Zuges wie vom Server (Form wie EffectEngine/StatusEngine). */
function turn(spell: GateKey): CombatEvent[] {
  if (spell === 'frost.kristallschild') {
    return [
      ev('cast', { actor: 0, spell, target: 0, school: 'frost', essence: 2 }),
      ev('status_add', { target: 0, key: 'shield', turns: 2, stacks: 1, school: null }),
      ev('status_add', { target: 0, key: 'elemental_resist', turns: 2, stacks: 1, school: 'elemental' }),
    ];
  }
  const big = spell === 'inferno.ruf_des_feuerwyrms';
  return [
    ev('cast', { actor: 0, spell, target: 1, school: 'inferno', essence: big ? 7 : 1 }),
    ev('hit', { actor: 0, target: 1 }),
    ev('damage', { source: 0, target: 1, amount: big ? 205 : 28, hp: big ? 0 : 87, school: 'inferno', crit: false }),
    ev('status_add', { target: 1, key: 'burn', turns: big ? 3 : 2, stacks: big ? 2 : 1, school: 'inferno' }),
  ];
}

const PROFILES: GraphicsProfile[] = ['low', 'high', 'ultra'];

/* ------------------------------------------------------------ Tests */

describe('Gate-Choreografien: Format', () => {
  it.each(Object.keys(FILES) as GateKey[])('%s besteht schema.json und den Parser, Schlüssel = Datei = Zauber im Content', (key) => {
    expect(validate(FILES[key], schema as Schema, schema as Schema)).toEqual([]);
    const c = GATE[key];
    expect(c.key).toBe(key);
    const school = key.split('.')[0]!;
    const content = JSON.parse(readFileSync(join(process.cwd(), 'content/spells', `${school}.json`), 'utf8')) as { spells: { key: string; tags: string[] }[] };
    const spell = content.spells.find((s) => s.key === key);
    expect(spell, key).toBeDefined();
    expect(c.signature, key).toBe(spell!.tags.includes('signature'));
  });

  it('Prüfer erkennt Fehler (Gegenprobe)', () => {
    expect(validate({ key: 'x', full: [{ kind: 'eval', at: 0, dur: 1 }], short: [] }, schema as Schema, schema as Schema)).not.toEqual([]);
    expect(validate({ key: 'x', full: [{ kind: 'breath', at: 0, dur: 1, params: { texture: 'gold' } }], short: [] }, schema as Schema, schema as Schema)).not.toEqual([]);
    expect(validate({ key: 'x', full: [], short: [], code: 'alert(1)' }, schema as Schema, schema as Schema)).not.toEqual([]);
  });

  it('der Parser lehnt fremde Texturen, unbekannte Bewegungen und ungültige Rig-Schlüssel ab', () => {
    const doc = (step: Record<string, unknown>) => ({ key: 'x.y', full: [{ at: 0, dur: 100, ...step }], short: [] });
    expect(() => parseChoreography(doc({ kind: 'particles', params: { texture: '../../secret' } }))).toThrow(/texture/);
    expect(() => parseChoreography(doc({ kind: 'summon_anim', params: { anim: 'dance' } }))).toThrow(/anim/);
    expect(() => parseChoreography(doc({ kind: 'summon_anim', params: {} }))).toThrow(/anim/);
    expect(() => parseChoreography(doc({ kind: 'summon', params: { rig: 'Feuer Wyrm' } }))).toThrow(/rig/);
    expect(() => parseChoreography(doc({ kind: 'converge', params: { texture: 'ice_shard', count: 5 } }))).not.toThrow();
  });

  it('die Laufzeit lädt alle drei Dateien fehlerfrei', () => {
    const errors: string[] = [];
    const map = loadChoreographies((f, e) => errors.push(`${f}: ${e.message}`));
    expect(errors).toEqual([]);
    for (const key of Object.keys(FILES)) expect(map.get(key)?.key).toBe(key);
  });

  it('sfx-Schritte nennen nur bekannte Klang-Cues', () => {
    for (const c of Object.values(GATE)) {
      for (const s of [...c.full, ...c.short]) if (s.kind === 'sfx') expect(isCueKey(String(s.params.sound)), String(s.params.sound)).toBe(true);
    }
  });
});

describe('Gate-Choreografien: Dauern', () => {
  it.each(Object.keys(FILES) as GateKey[])('%s hält die Obergrenzen (voll und kurz), kurz ist deutlich kürzer', (key) => {
    const c = GATE[key];
    const caps = c.signature ? DURATION_CAPS.signature : DURATION_CAPS.normal;
    expect(end(c.full)).toBeLessThanOrEqual(caps.full);
    expect(end(c.short)).toBeLessThanOrEqual(caps.short);
    expect(end(c.short)).toBeLessThan(end(c.full) * 0.6);
  });

  it('gemessene Enden (ms) wie im Bericht', () => {
    expect(Object.fromEntries(Object.entries(GATE).map(([k, c]) => [k, [end(c.full), end(c.short)]]))).toEqual({
      'inferno.glutfunke': [1460, 620],
      'frost.kristallschild': [1300, 680],
      'inferno.ruf_des_feuerwyrms': [5600, 2400],
    });
  });

  it('Treffermoment liegt im Ablauf, Zahlen erscheinen erst nach dem Effekt, der sie trägt', () => {
    for (const c of Object.values(GATE)) {
      for (const steps of [c.full, c.short]) {
        const impact = first(steps, 'wait_for_event');
        expect(impact, c.key).toBeDefined();
        expect(steps.filter((s) => s.kind === 'wait_for_event'), c.key).toHaveLength(1);
        expect(impact!.at, c.key).toBeGreaterThan(0);
        expect(impact!.at, c.key).toBeLessThan(end(steps));
      }
    }
  });
});

describe('Ruf des Feuerwyrms (Direktive 06)', () => {
  it.each(['full', 'short'] as const)('%s: Portal → Aufstieg → Brüllen → Flammenatem → Treffer → Zerfall in Glut', (variant) => {
    const steps = GATE['inferno.ruf_des_feuerwyrms'][variant];
    const portal = first(steps, 'portal', (s) => s.params.flat === true)!;
    const summon = first(steps, 'summon', (s) => s.params.rig === 'feuerwyrm')!;
    const roar = first(steps, 'summon_anim', (s) => s.params.anim === 'cast')!;
    const roarSound = first(steps, 'sfx', (s) => s.params.sound === 'summon.feuerwyrm.roar')!;
    const lunge = first(steps, 'summon_anim', (s) => s.params.anim === 'attack')!;
    const breath = first(steps, 'breath')!;
    const impact = first(steps, 'wait_for_event')!;
    const dissolve = first(steps, 'summon_anim', (s) => s.params.anim === 'defeat')!;
    const embers = steps.filter((s) => s.kind === 'particles' && s.params.at === 'summon' && s.params.texture === 'ember' && s.at >= dissolve.at);
    for (const s of [portal, summon, roar, roarSound, lunge, breath, impact, dissolve]) expect(s).toBeDefined();
    expect(portal.at).toBeLessThan(summon.at);
    expect(summon.params.toward).toBe(portal.params.toward); // steigt aus dem Portal
    expect(Number(summon.params.rise)).toBeGreaterThan(0);
    expect(summon.at + Number(summon.params.rise)).toBeLessThanOrEqual(roar.at);
    expect(roarSound.at).toBeGreaterThanOrEqual(roar.at);
    expect(roar.at + roar.dur).toBeLessThanOrEqual(lunge.at);
    expect(breath.at).toBeGreaterThanOrEqual(lunge.at);
    expect(breath.params.from).toBe('summon');
    expect(breath.params.texture).toBe('flame_tongue');
    expect(impact.at).toBeGreaterThan(breath.at);
    expect(impact.at).toBeLessThanOrEqual(breath.at + breath.dur);
    expect(dissolve.at).toBeGreaterThan(impact.at);
    expect(embers.length).toBeGreaterThan(0);
    // Die Beschwörung lebt vom Aufstieg bis zum Ende des Zerfalls; alle Bewegungen liegen darin.
    for (const a of steps.filter((s) => s.kind === 'summon_anim')) {
      expect(a.at).toBeGreaterThanOrEqual(summon.at);
      expect(a.at + a.dur).toBeLessThanOrEqual(summon.at + summon.dur);
    }
  });

  it('das Rig hat jede verwendete Bewegung; Strecken auf die Schrittdauer bleibt in vernünftigem Tempo', () => {
    const def = summonRigDef('feuerwyrm')!;
    expect(def).not.toBeNull();
    for (const variant of ['full', 'short'] as const) {
      for (const s of GATE['inferno.ruf_des_feuerwyrms'][variant].filter((x) => x.kind === 'summon_anim')) {
        const natural = animDuration(def, s.params.anim as EnemyAnim);
        expect(natural, String(s.params.anim)).toBeGreaterThan(0);
        const speed = natural / s.dur;
        expect(speed, `${variant} ${String(s.params.anim)}`).toBeGreaterThan(0.6);
        expect(speed, `${variant} ${String(s.params.anim)}`).toBeLessThan(2.5);
      }
    }
  });

  it('eigene Inszenierung, kein umgefärbter Standardablauf: Beschwörung, Atem und Portal fehlen in _fallback', () => {
    const kinds = (c: Choreography) => new Set(c.full.map((s) => s.kind));
    const fb = kinds(parseChoreography(fallbackJson));
    for (const k of ['summon', 'summon_anim', 'breath', 'portal'] as const) {
      expect(kinds(GATE['inferno.ruf_des_feuerwyrms']).has(k), k).toBe(true);
      expect(fb.has(k), k).toBe(false);
    }
  });
});

describe('Profile und Bewegung verlieren keine Kampfinformation', () => {
  it.each(Object.keys(FILES) as GateKey[])('%s: Niedrig/Hoch/Ultra × voll/kurz zeigen dieselben Zahlen und Status aus der Payload', (key) => {
    const events = turn(key);
    const infoOf = (o: Partial<PlaybackContext>) => planPlayback(events, ctx(o)).filter((i) => i.info)
      .map((i) => `${i.kind}|${String(i.params.feedback ?? '')}|${String(i.params.text ?? i.params.label ?? '')}|${String(i.params.slot ?? '')}`);
    const reference = infoOf({ profile: 'ultra' });
    for (const profile of PROFILES) {
      for (const speed of [1, 2, 'short'] as const) {
        for (const reducedMotion of [false, true]) expect(infoOf({ profile, speed, reducedMotion }), `${profile} ${String(speed)} rm=${reducedMotion}`).toEqual(reference);
      }
    }
    if (key !== 'frost.kristallschild') {
      const dmg = events.find((e) => e.type === 'damage')!;
      expect(reference).toContain(`number|damage|−${String(dmg.payload.amount)}|1`);
      expect(reference.some((r) => r.startsWith('status_icon|status_add|Verbrennung'))).toBe(true);
    }
  });

  it('Kristallschild auf Niedrig: Schildanzeige entsteht aus dem Ereignis (status_add shield), unabhängig vom Profil', () => {
    for (const profile of PROFILES) {
      for (const speed of [1, 'short'] as const) {
        const plan = planPlayback(turn('frost.kristallschild'), ctx({ profile, speed }));
        const changes = plan.map(shieldChangeOf).filter((c) => c !== null);
        expect(changes, `${profile} ${String(speed)}`).toEqual([{ slot: 0, on: true, how: 'add' }]);
        // Der Schild erscheint am Treffermoment der Choreografie (wenn sich die Kuppel schließt), nicht davor.
        const steps = GATE['frost.kristallschild'][speed === 'short' ? 'short' : 'full'];
        const at = plan.find((i) => shieldChangeOf(i))!.at;
        expect(at).toBe(first(steps, 'wait_for_event')!.at);
      }
    }
  });

  it.each(Object.keys(FILES) as GateKey[])('%s: reduzierte Bewegung ist eine gültige Fassung (ohne Kamera/Wackeln, Treffermoment bleibt, Grenzen gelten)', (key) => {
    const c = GATE[key];
    const caps = c.signature ? DURATION_CAPS.signature : DURATION_CAPS.normal;
    for (const variant of ['full', 'short'] as const) {
      for (const profile of PROFILES) {
        const steps = c[variant].filter((s) => stepVisible(s, { profile, reducedMotion: true }));
        expect(steps.some((s) => ['shake', 'slowmo', 'camera_zoom', 'camera_focus'].includes(s.kind)), `${variant} ${profile}`).toBe(false);
        expect(first(steps, 'wait_for_event')?.at, `${variant} ${profile}`).toBe(first(c[variant], 'wait_for_event')!.at);
        expect(end(steps)).toBeLessThanOrEqual(caps[variant]);
        // Das Re-parsen der gefilterten Fassung muss gelingen (gültige Choreografie).
        expect(() => parseChoreography({ key: c.key, signature: c.signature, full: steps, short: [] })).not.toThrow();
      }
    }
    // Der Wyrm bleibt auch ohne Bewegung sichtbar: Portal, Beschwörung und Atem sind keine Bewegungsschritte.
    if (key === 'inferno.ruf_des_feuerwyrms') {
      const kinds = new Set(c.full.filter((s) => stepVisible(s, { profile: 'low', reducedMotion: true })).map((s) => s.kind));
      for (const k of ['portal', 'summon', 'breath', 'summon_anim'] as const) expect(kinds.has(k), k).toBe(true);
    }
  });

  it('Niedrig behält den Kern jeder Choreografie (Geschoss/Atem/Kuppel, Treffer); nur Zierschritte fallen weg', () => {
    const low = (k: GateKey, v: 'full' | 'short') => GATE[k][v].filter((s) => stepVisible(s, { profile: 'low', reducedMotion: false })).map((s) => s.kind);
    expect(low('inferno.glutfunke', 'full')).toEqual(expect.arrayContaining(['projectile', 'wait_for_event', 'area', 'hit_react']));
    expect(low('frost.kristallschild', 'full')).toEqual(expect.arrayContaining(['rune_circle', 'converge', 'wait_for_event']));
    expect(low('inferno.ruf_des_feuerwyrms', 'full')).toEqual(expect.arrayContaining(['portal', 'summon', 'summon_anim', 'breath', 'wait_for_event', 'hit_react']));
    expect(low('inferno.ruf_des_feuerwyrms', 'short')).toEqual(expect.arrayContaining(['portal', 'summon', 'breath', 'wait_for_event']));
  });

  it('geplante Gesamtdauer eines Wyrm-Zuges: voll ≤ 6 s Choreografie + gestaffelte Rückmeldungen, kurz deutlich kürzer', () => {
    const full = planDuration(planPlayback(turn('inferno.ruf_des_feuerwyrms'), ctx()));
    const short = planDuration(planPlayback(turn('inferno.ruf_des_feuerwyrms'), ctx({ speed: 'short' })));
    const double = planDuration(planPlayback(turn('inferno.ruf_des_feuerwyrms'), ctx({ speed: 2 })));
    expect(full).toBeLessThanOrEqual(6000);
    expect(short).toBeLessThanOrEqual(2500);
    expect(double).toBeCloseTo(full / 2, 0);
  });
});

describe('Schildblase folgt nur dem Server', () => {
  const info = (feedback: string, params: Record<string, unknown>) => ({ info: true, params: { feedback, ...params } });

  it('an bei status_add shield, aus bei shield_break (Bruch) und status_expire (Ablauf); andere Status zählen nicht', () => {
    expect(shieldChangeOf(info('status_add', { slot: 0, key: 'shield' }))).toEqual({ slot: 0, on: true, how: 'add' });
    expect(shieldChangeOf(info('shield_break', { slot: 0, key: 'shield' }))).toEqual({ slot: 0, on: false, how: 'break' });
    expect(shieldChangeOf(info('status_expire', { slot: 0, key: 'shield' }))).toEqual({ slot: 0, on: false, how: 'expire' });
    expect(shieldChangeOf(info('status_add', { slot: 0, key: 'burn' }))).toBeNull();
    expect(shieldChangeOf(info('absorb', { slot: 0, key: 'shield' }))).toBeNull();
    expect(shieldChangeOf({ info: false, params: { feedback: 'status_add', slot: 0, key: 'shield' } })).toBeNull();
    expect(shieldChangeOf(info('status_add', { slot: '0', key: 'shield' }))).toBeNull();
  });

  it('Stand aus CombatView und Abfolge über eine Wiedergabe (Neuaufbau nutzt denselben Stand)', () => {
    const from = shieldSlotsOf([
      { slot: 0, defeated: false, statuses: [{ key: 'shield', turns: 1, stacks: 1 }] },
      { slot: 1, defeated: false, statuses: [{ key: 'burn', turns: 1, stacks: 1 }] },
      { slot: 2, defeated: true, statuses: [{ key: 'shield', turns: 1, stacks: 1 }] },
    ]);
    expect([...from]).toEqual([0]);
    const events: CombatEvent[] = [
      ev('absorb', { target: 0, key: 'shield', amount: 5, remaining: 57 }),
      ev('absorb', { target: 0, key: 'shield', amount: 57, remaining: 0 }),
      ev('shield_break', { target: 0, key: 'shield' }),
      ev('cast', { actor: 0, spell: 'frost.kristallschild', target: 0, school: 'frost', essence: 2 }),
      ev('status_add', { target: 0, key: 'shield', turns: 2, stacks: 1 }),
    ];
    const plan = planPlayback(events, ctx({ profile: 'low' }));
    const changes = plan.map(shieldChangeOf);
    expect(changes.filter((c) => c !== null).map((c) => `${c!.how}`)).toEqual(['break', 'add']);
    expect([...applyShieldChanges(from, changes)]).toEqual([0]);
    expect([...applyShieldChanges(from, changes.slice(0, plan.findIndex((i) => shieldChangeOf(i)?.how === 'break') + 1))]).toEqual([]);
  });
});

describe('Trainingsarena-Thema je Profil', () => {
  const opts = (profile: GraphicsProfile, motion = true) => {
    const particles = { low: 15, high: 60, ultra: 120 }[profile];
    return { profile, motion, backgroundAnimation: motion && profile !== 'low', particles: motion ? particles : 0 };
  };

  it('Niedrig: keine Kristalle, keine Lichtbahnen, keine Runenlichter, nichts schwebt; Kreis dreht noch', () => {
    const p = trainingThemePlan(TRAINING_THEME, opts('low'));
    expect(p).toMatchObject({ crystals: [], shafts: 0, runeLights: 0, embers: 0, circlePulse: false, crystalFloat: false, circleSpin: true });
    expect(p.dust).toBeLessThanOrEqual(15);
  });

  it('Hoch < Ultra, Partikel nie über dem Profilbudget, Kristalle wenige und im Bild', () => {
    const high = trainingThemePlan(TRAINING_THEME, opts('high'));
    const ultra = trainingThemePlan(TRAINING_THEME, opts('ultra'));
    expect(high.crystals.length).toBeLessThanOrEqual(2);
    expect(ultra.crystals.length).toBeGreaterThanOrEqual(high.crystals.length);
    expect(ultra.shafts).toBeGreaterThanOrEqual(high.shafts);
    expect(ultra.runeLights).toBeGreaterThan(high.runeLights);
    for (const [p, budget] of [[high, 60], [ultra, 120]] as const) {
      expect(p.embers + p.dust).toBeLessThanOrEqual(budget);
      expect(p.circlePulse && p.crystalFloat && p.runePulse && p.shaftSway).toBe(true);
    }
    for (const [u, v, k] of TRAINING_THEME.crystals.at) {
      expect(u).toBeGreaterThan(0); expect(u).toBeLessThan(1); expect(v).toBeGreaterThan(0); expect(v).toBeLessThan(0.6); expect(k).toBeLessThanOrEqual(1);
    }
  });

  it('reduzierte Bewegung: alles steht, keine Partikel', () => {
    for (const profile of PROFILES) {
      const p = trainingThemePlan(TRAINING_THEME, opts(profile, false));
      expect(p).toMatchObject({ circleSpin: false, circlePulse: false, runePulse: false, shaftSway: false, crystalFloat: false, embers: 0, dust: 0 });
    }
  });
});
