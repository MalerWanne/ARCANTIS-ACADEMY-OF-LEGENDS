// Signaturzauber Teil D (M3-C Task 21): Zorn des Frosttitans, Auge des Sturms, Wächter des Weltenbaums, Fluch der
// Finsternis. Prüft Schema, Parser, Dauern, die Reihenfolge je Direktive 06, dass kein Signaturzauber mehr als den
// Runenkreis mit einem anderen teilt (Schrittfolgen verglichen, Ruf des Feuerwyrms eingeschlossen), Klänge, Beschwörungen,
// und dass Profil Niedrig und reduzierte Bewegung keine Kampfinformation verlieren.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import schema from './schema.json';
import fallbackJson from './_fallback.json';
import wyrmJson from './inferno.ruf_des_feuerwyrms.json';
import frostJson from './frost.zorn_des_frosttitans.json';
import tempestJson from './tempest.auge_des_sturms.json';
import natureJson from './nature.waechter_des_weltenbaums.json';
import umbraJson from './umbra.fluch_der_finsternis.json';
import { DURATION_CAPS, loadChoreographies, parseChoreography, STEP_VARIANTS, type Choreography, type Step } from './choreography';
import { planPlayback, type PlaybackContext } from '../eventPlayer';
import type { CombatEvent } from '../types';
import { SUMMON_RIGS, summonsForSchool } from '../summonManifest';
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
  'frost.zorn_des_frosttitans': frostJson,
  'tempest.auge_des_sturms': tempestJson,
  'nature.waechter_des_weltenbaums': natureJson,
  'umbra.fluch_der_finsternis': umbraJson,
} as const;
type SigKey = keyof typeof FILES;
const KEYS = Object.keys(FILES) as SigKey[];
const SIG = Object.fromEntries(KEYS.map((k) => [k, parseChoreography(FILES[k])])) as Record<SigKey, Choreography>;
const WYRM = parseChoreography(wyrmJson);
/** Alle Signaturzauber mit Choreografie (Teil D und das Gate). */
const ALL: [string, Choreography][] = [['inferno.ruf_des_feuerwyrms', WYRM], ...KEYS.map((k) => [k, SIG[k]] as [string, Choreography])];

const end = (steps: readonly Step[]) => steps.reduce((m, s) => Math.max(m, s.at + s.dur), 0);
const at = (steps: readonly Step[], kind: Step['kind'], pred: (s: Step) => boolean = () => true) => steps.find((s) => s.kind === kind && pred(s))?.at ?? Number.NaN;

/**
 * Kennung eines Schritts für den Vergleich: Schrittart + ihre Spielart (STEP_VARIANTS: Licht, Kamerafahrt, Beben,
 * Trefferreaktion, Kristall-/Wurzelmodus, Auftauchen), Beschwörung je Rig, Beschwörungsbewegung je Rig und Bewegung,
 * Partikel je Textur, Klang je Cue. So gilt z. B. „Beben (quake)“ ≠ „Beben (thunder)“ ≠ das schlichte Beben des Wyrms.
 */
function identities(steps: readonly Step[]): Set<string> {
  const out = new Set<string>();
  let rig = '';
  for (const s of steps) {
    const v = STEP_VARIANTS[s.kind];
    let id: string = s.kind;
    if (s.kind === 'summon') { rig = String(s.params.rig ?? ''); id = `summon:${rig}:${String(s.params.emerge ?? '')}`; }
    else if (s.kind === 'summon_anim') id = `summon_anim:${rig}:${String(s.params.anim)}`;
    else if (s.kind === 'sfx') id = `sfx:${String(s.params.sound)}`;
    else if (s.kind === 'particles' || s.kind === 'converge' || s.kind === 'breath' || s.kind === 'projectile') id = `${s.kind}:${String(s.params.texture ?? '')}`;
    else if (v) id = `${s.kind}:${String(s.params[v.field] ?? '')}`;
    out.add(id);
  }
  return out;
}
/** Erlaubte gemeinsame Schritte: der Runenkreis und die Trefferzeit-Marke `wait_for_event` (zeichnet nichts, Planer-Marke). */
const SHARED_OK = new Set(['rune_circle', 'wait_for_event']);

const choreos = new Map<string, Choreography>([['_fallback', parseChoreography(fallbackJson)], ['inferno.ruf_des_feuerwyrms', WYRM], ...KEYS.map((k) => [k, SIG[k]] as [string, Choreography])]);
const ctx = (o: Partial<PlaybackContext> = {}): PlaybackContext => ({ speed: 1, profile: 'high', reducedMotion: false, choreos, onUnknownEvent: () => undefined, youSlot: 0, ...o });
let seq = 0;
const ev = (type: CombatEvent['type'], payload: Record<string, unknown>): CombatEvent => ({ seq: ++seq, round: 3, type, payload });
/** Ereignisse eines Zuges wie vom Server: Flächenzauber (Sturm, Natur) treffen zwei Gegner. */
function turn(spell: SigKey): CombatEvent[] {
  const school = spell.split('.')[0]!;
  const targets = spell.startsWith('tempest') || spell.startsWith('nature') ? [1, 2] : [1];
  return [
    ev('cast', { actor: 0, spell, target: 1, school, essence: 6 }),
    ...targets.flatMap((t) => [ev('hit', { actor: 0, target: t }), ev('damage', { source: 0, target: t, amount: 80, hp: 20, school, crit: false })]),
    ev('status_add', { target: 1, key: 'weaken', turns: 2, stacks: 1, school }),
  ];
}

/* ------------------------------------------------------------ Tests */

describe('Signaturzauber Teil D: Format und Dauern', () => {
  it.each(KEYS)('%s besteht schema.json und den Parser, ist im Content als Signatur markiert, voll ≤ 6 s, kurz ≤ 2,5 s', (key) => {
    expect(validate(FILES[key], schema as Schema, schema as Schema)).toEqual([]);
    const c = SIG[key];
    expect(c.key).toBe(key);
    expect(c.signature).toBe(true);
    const school = key.split('.')[0]!;
    const content = JSON.parse(readFileSync(join(process.cwd(), 'content/spells', `${school}.json`), 'utf8')) as { spells: { key: string; tags: string[] }[] };
    expect(content.spells.find((s) => s.key === key)?.tags).toContain('signature');
    expect(end(c.full)).toBeLessThanOrEqual(DURATION_CAPS.signature.full);
    expect(end(c.short)).toBeLessThanOrEqual(DURATION_CAPS.signature.short);
    // Ein Signaturzauber füllt seine Bühne: mindestens 4,5 s voll, 1,8 s kurz.
    expect(end(c.full)).toBeGreaterThanOrEqual(4500);
    expect(end(c.short)).toBeGreaterThanOrEqual(1800);
    // Trefferzeitpunkt markiert, Trefferreaktion zur Trefferzeit.
    for (const v of [c.full, c.short]) {
      expect(at(v, 'wait_for_event')).toBe(at(v, 'hit_react'));
    }
  });

  it('die Laufzeit lädt alle vier Dateien fehlerfrei', () => {
    const errors: string[] = [];
    const map = loadChoreographies((f, e) => errors.push(`${f}: ${e.message}`));
    expect(errors).toEqual([]);
    for (const key of KEYS) expect(map.get(key)?.key).toBe(key);
  });

  it('der Parser verlangt die Spielart neuer Schritte und lehnt unbekannte ab', () => {
    const doc = (step: Record<string, unknown>) => ({ key: 'x.y', signature: true, full: [{ at: 0, dur: 100, ...step }], short: [] });
    expect(() => parseChoreography(doc({ kind: 'light', params: {} }))).toThrow(/mood/);
    expect(() => parseChoreography(doc({ kind: 'light', params: { mood: 'disco' } }))).toThrow(/mood/);
    expect(() => parseChoreography(doc({ kind: 'camera_path', params: { move: 'barrel_roll' } }))).toThrow(/move/);
    expect(() => parseChoreography(doc({ kind: 'crystal_spikes', params: {} }))).toThrow(/mode/);
    expect(() => parseChoreography(doc({ kind: 'roots', params: { mode: 'erupt' } }))).toThrow(/mode/);
    expect(() => parseChoreography(doc({ kind: 'shake', params: { pattern: 'wobble' } }))).toThrow(/pattern/);
    expect(() => parseChoreography(doc({ kind: 'shake', params: {} }))).not.toThrow();
    expect(() => parseChoreography(doc({ kind: 'hit_react', params: { style: 'freeze' } }))).not.toThrow();
  });

  it('sfx-Schritte nennen nur bekannte Klang-Cues, Beschwörungen haben ein Rig und werden für ihre Schule geladen', () => {
    for (const key of KEYS) {
      const school = key.split('.')[0]!;
      for (const s of [...SIG[key].full, ...SIG[key].short]) {
        if (s.kind === 'sfx') expect(isCueKey(String(s.params.sound)), String(s.params.sound)).toBe(true);
        if (s.kind === 'summon') {
          expect(SUMMON_RIGS[String(s.params.rig)], key).toBeDefined();
          expect(summonsForSchool(school), key).toContain(String(s.params.rig));
        }
      }
    }
  });
});

describe('Signaturzauber Teil D: eigenständig (Direktive 06: keine umgefärbten Standardanimationen)', () => {
  const pairs = ALL.flatMap(([a, ca], i) => ALL.slice(i + 1).map(([b, cb]) => [a, ca, b, cb] as const));
  it.each(pairs.map(([a, , b]) => [a, b]))('%s und %s teilen höchstens den Runenkreis (voll und kurz)', (a, b) => {
    const ca = ALL.find(([k]) => k === a)![1], cb = ALL.find(([k]) => k === b)![1];
    for (const v of ['full', 'short'] as const) {
      const shared = [...identities(ca[v])].filter((id) => identities(cb[v]).has(id) && !SHARED_OK.has(id));
      expect(shared, `${a} / ${b} (${v})`).toEqual([]);
    }
  });

  it('Gegenprobe: ein umgefärbter Wyrm (nur Farben und Rig getauscht) fiele durch', () => {
    const recolored = parseChoreography({ ...wyrmJson, key: 'x.recolor', full: wyrmJson.full.map((s) => ({ ...s, params: { ...(s.params ?? {}), color: '#00ffff' } })) });
    const shared = [...identities(recolored.full)].filter((id) => identities(WYRM.full).has(id) && !SHARED_OK.has(id));
    expect(shared.length).toBeGreaterThan(5);
  });

  it('jeder Signaturzauber hat eigenes Licht, eigene Kamera, eigenes Beben, eigene Trefferreaktion und eigenen Klang', () => {
    const variantOf = (c: Choreography, kind: Step['kind'], field: string) => c.full.find((s) => s.kind === kind)?.params[field];
    const moods = KEYS.map((k) => variantOf(SIG[k], 'light', 'mood'));
    const moves = KEYS.map((k) => variantOf(SIG[k], 'camera_path', 'move'));
    const shakes = KEYS.filter((k) => SIG[k].full.some((s) => s.kind === 'shake')).map((k) => variantOf(SIG[k], 'shake', 'pattern'));
    const hits = KEYS.map((k) => variantOf(SIG[k], 'hit_react', 'style'));
    for (const list of [moods, moves, shakes, hits]) {
      expect(list.every((x) => typeof x === 'string')).toBe(true);
      expect(new Set(list).size).toBe(list.length);
    }
    const sounds = KEYS.map((k) => new Set(SIG[k].full.filter((s) => s.kind === 'sfx').map((s) => String(s.params.sound))));
    for (const [i, a] of sounds.entries()) {
      expect(a.size, KEYS[i]).toBeGreaterThanOrEqual(2);
      for (const b of sounds.slice(i + 1)) expect([...a].filter((x) => b.has(x))).toEqual([]);
    }
  });
});

describe('Signaturzauber Teil D: Ablauf je Direktive 06', () => {
  it('Zorn des Frosttitans: Boden gefriert → Titan steigt aus Eiskristallen → mächtiger Angriff', () => {
    const f = SIG['frost.zorn_des_frosttitans'].full;
    expect(at(f, 'ice_floor')).toBeLessThan(at(f, 'crystal_spikes'));
    expect(at(f, 'crystal_spikes')).toBeLessThan(at(f, 'summon'));
    expect(f.find((s) => s.kind === 'summon')!.params).toMatchObject({ rig: 'frost_titan', emerge: 'ascend' });
    expect(at(f, 'summon')).toBeLessThan(at(f, 'summon_anim', (s) => s.params.anim === 'attack'));
    expect(at(f, 'summon_anim', (s) => s.params.anim === 'attack')).toBeLessThan(at(f, 'wait_for_event'));
    expect(at(f, 'encase')).toBe(at(f, 'wait_for_event'));
  });

  it('Auge des Sturms: dunkle Wolken → elektrische Entladungen → mächtiger Sturm erfüllt die Arena; trifft alle Gegner', () => {
    const f = SIG['tempest.auge_des_sturms'].full;
    expect(f.some((s) => s.kind === 'summon')).toBe(false);
    expect(at(f, 'storm_clouds')).toBeLessThan(at(f, 'lightning'));
    expect(at(f, 'lightning', (s) => s.params.ambient === true)).toBeLessThan(at(f, 'vortex'));
    expect(f.find((s) => s.kind === 'storm_clouds')!.dur).toBeGreaterThanOrEqual(4500);
    expect(f.find((s) => s.kind === 'lightning' && s.params.all === true)).toBeDefined();
    expect(f.find((s) => s.kind === 'hit_react')!.params.all).toBe(true);
  });

  it('Wächter des Weltenbaums: magische Wurzeln → uralter Wächter → grüne Lebensenergie füllt die Arena', () => {
    const f = SIG['nature.waechter_des_weltenbaums'].full;
    expect(at(f, 'roots', (s) => s.params.mode === 'weave')).toBeLessThan(at(f, 'summon'));
    expect(f.find((s) => s.kind === 'summon')!.params).toMatchObject({ rig: 'world_tree_guardian', emerge: 'grow' });
    expect(at(f, 'summon')).toBeLessThan(at(f, 'life_bloom'));
    expect(f.find((s) => s.kind === 'life_bloom')!.dur).toBeGreaterThanOrEqual(3000);
    expect(f.find((s) => s.kind === 'roots' && s.params.mode === 'bind')!.params.all).toBe(true);
  });

  it('Fluch der Finsternis: Arena verdunkelt sich → Schattenhand steigt aus einem Portal → dunkle Magie', () => {
    const f = SIG['umbra.fluch_der_finsternis'].full;
    expect(f.find((s) => s.kind === 'light')).toMatchObject({ at: 0, params: { mood: 'eclipse' } });
    expect(at(f, 'void_rift')).toBeLessThan(at(f, 'summon'));
    expect(f.find((s) => s.kind === 'summon')!.params).toMatchObject({ rig: 'shadow_hand', emerge: 'reach' });
    expect(at(f, 'summon')).toBeLessThan(at(f, 'shadow_tendrils'));
    expect(at(f, 'shadow_tendrils')).toBeLessThan(at(f, 'wait_for_event'));
  });
});

describe('Signaturzauber Teil D: Profil und reduzierte Bewegung', () => {
  const PROFILES: GraphicsProfile[] = ['low', 'high', 'ultra'];
  const infoOf = (items: ReturnType<typeof planPlayback>) => items.filter((i) => i.info).map((i) => `${i.kind}:${JSON.stringify(i.params)}`);
  it.each(KEYS)('%s: jedes Profil, voll/kurz, mit und ohne Bewegung – gleiche Kampfinformation, Beschwörung und Trefferreaktion bleiben', (key) => {
    const base = infoOf(planPlayback(turn(key), ctx()));
    expect(base.some((x) => x.startsWith('number:'))).toBe(true);
    for (const profile of PROFILES) {
      for (const speed of [1, 'short'] as const) {
        for (const reducedMotion of [false, true]) {
          const items = planPlayback(turn(key), ctx({ profile, speed, reducedMotion }));
          expect(infoOf(items), `${profile}/${speed}/${reducedMotion}`).toEqual(infoOf(planPlayback(turn(key), ctx({ speed }))));
          expect(items.some((i) => i.kind === 'hit_react'), 'Trefferreaktion').toBe(true);
          if (!key.startsWith('tempest')) expect(items.some((i) => i.kind === 'summon'), 'Beschwörung').toBe(true);
          if (reducedMotion) for (const k of ['shake', 'camera_path'] as const) expect(items.some((i) => i.kind === k), k).toBe(false);
        }
      }
    }
  });
});
