// Signaturzauber Teil D (M3-C Task 21 und 22): Zorn des Frosttitans, Auge des Sturms, Wächter des Weltenbaums, Fluch
// der Finsternis, Ruf des Sonnenphönix, Sternenkatastrophe, Zerbrochene Ewigkeit. Prüft Schema, Parser, Dauern, die
// Reihenfolge je Direktive 06, Eigenständigkeit nach Ruling 17 (von den gezeichneten Schrittarten teilen die acht
// Signaturzauber samt Ruf des Feuerwyrms nur den Runenkreis; gemeinsame Bausteine Licht, Kamerafahrt, Kamerafokus,
// Kamerazoom, Beben und Zeitlupe nie mit gleichem Parametersatz – Ruling 18: ohne Start und Dauer verglichen –, Licht
// mit eigenem Verhalten je Stimmung), Klänge, Beschwörungen, und dass Profil Niedrig und reduzierte Bewegung keine
// Kampfinformation verlieren.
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
import celestialJson from './celestial.ruf_des_sonnenphoenix.json';
import astralJson from './astral.sternenkatastrophe.json';
import chronosJson from './chronos.zerbrochene_ewigkeit.json';
import { DURATION_CAPS, LIGHT_BEHAVIOUR, loadChoreographies, parseChoreography, STEP_CLASS, STEP_KINDS, STEP_VARIANTS, type Choreography, type Step } from './choreography';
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
  'celestial.ruf_des_sonnenphoenix': celestialJson,
  'astral.sternenkatastrophe': astralJson,
  'chronos.zerbrochene_ewigkeit': chronosJson,
} as const;
type SigKey = keyof typeof FILES;
const KEYS = Object.keys(FILES) as SigKey[];
const SIG = Object.fromEntries(KEYS.map((k) => [k, parseChoreography(FILES[k])])) as Record<SigKey, Choreography>;
const WYRM = parseChoreography(wyrmJson);
/** Alle Signaturzauber mit Choreografie (Teil D und das Gate). */
const ALL: [string, Choreography][] = [['inferno.ruf_des_feuerwyrms', WYRM], ...KEYS.map((k) => [k, SIG[k]] as [string, Choreography])];

const end = (steps: readonly Step[]) => steps.reduce((m, s) => Math.max(m, s.at + s.dur), 0);
const at = (steps: readonly Step[], kind: Step['kind'], pred: (s: Step) => boolean = () => true) => steps.find((s) => s.kind === kind && pred(s))?.at ?? Number.NaN;

/** Gezeichnete Schrittarten einer Folge (STEP_CLASS, Ruling 17): nur die Art zählt, Farben und Parameter nicht. */
const drawnKinds = (steps: readonly Step[]) => new Set(steps.filter((s) => STEP_CLASS[s.kind] === 'drawn').map((s) => s.kind));
/** Einzige gezeichnete Schrittart, die Signaturzauber teilen dürfen. */
const SHARED_DRAWN = new Set<Step['kind']>(['rune_circle']);
/**
 * Allgemeine Bausteine, deren Parametersatz je Zauber verschieden sein muss (Ruling 18: Kamerafokus, Kamerazoom und
 * Zeitlupe zählen dazu).
 */
const PARAM_CHECKED = ['light', 'camera_path', 'camera_focus', 'camera_zoom', 'shake', 'slowmo'] as const;
const sorted = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).sort(([x], [y]) => x.localeCompare(y)));
/**
 * Parametersatz eines Bausteins: seine Parameter, beim Licht zusätzlich das Verhalten der Stimmung (LIGHT_BEHAVIOUR:
 * Verlauf und Richtung). Start und Dauer zählen bewusst nicht (Ruling 18): ein nur verschobener Baustein ist derselbe.
 */
function paramSet(s: Step): string {
  const behaviour = s.kind === 'light' ? LIGHT_BEHAVIOUR[s.params.mood as keyof typeof LIGHT_BEHAVIOUR] : null;
  return JSON.stringify({ kind: s.kind, params: sorted(s.params), behaviour });
}
/** Bausteine mit gleichem Parametersatz bei zwei verschiedenen Zaubern (leer = alles eigenständig). */
function paramCollisions(list: readonly (readonly [string, Choreography])[]): string[] {
  const out: string[] = [];
  for (const kind of PARAM_CHECKED) {
    const owner = new Map<string, string>();
    for (const [key, c] of list) {
      for (const s of [...c.full, ...c.short].filter((x) => x.kind === kind)) {
        const id = paramSet(s);
        const prev = owner.get(id);
        if (prev !== undefined && prev !== key) out.push(`${kind}: gleicher Parametersatz bei ${prev} und ${key}`);
        owner.set(id, key);
      }
    }
  }
  return out;
}

const choreos = new Map<string, Choreography>([['_fallback', parseChoreography(fallbackJson)], ['inferno.ruf_des_feuerwyrms', WYRM], ...KEYS.map((k) => [k, SIG[k]] as [string, Choreography])]);
/** Flächenzauber gegen alle Gegner (Content target all_enemies). */
const AOE = (spell: string) => spell.startsWith('tempest') || spell.startsWith('nature') || spell.startsWith('astral');
/** Signaturzauber ohne Beschwörung (Wolken, Blitze, Riss und Sternenfragmente sind Effekte). */
const NO_SUMMON = (spell: string) => spell.startsWith('tempest') || spell.startsWith('astral');
const ctx = (o: Partial<PlaybackContext> = {}): PlaybackContext => ({ speed: 1, profile: 'high', reducedMotion: false, choreos, onUnknownEvent: () => undefined, youSlot: 0, ...o });
let seq = 0;
const ev = (type: CombatEvent['type'], payload: Record<string, unknown>): CombatEvent => ({ seq: ++seq, round: 3, type, payload });
/** Ereignisse eines Zuges wie vom Server: Flächenzauber (Sturm, Natur, Astral) treffen zwei Gegner. */
function turn(spell: SigKey): CombatEvent[] {
  const school = spell.split('.')[0]!;
  const targets = AOE(spell) ? [1, 2] : [1];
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

  it('die Laufzeit lädt alle sieben Dateien fehlerfrei', () => {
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

describe('Signaturzauber Teil D: eigenständig (Direktive 06, Ruling 17)', () => {
  it('jede Schrittart ist ausdrücklich als gezeichnet oder Baustein eingeordnet', () => {
    expect(Object.keys(STEP_CLASS).sort()).toEqual([...STEP_KINDS].sort());
    for (const k of STEP_KINDS) expect(['drawn', 'infrastructure'], k).toContain(STEP_CLASS[k]);
    for (const k of ['light', 'camera_path', 'shake', 'hit_react', 'summon', 'summon_anim', 'sfx', 'wait_for_event'] as const) expect(STEP_CLASS[k], k).toBe('infrastructure');
    expect(STEP_CLASS.rune_circle).toBe('drawn');
  });

  const pairs = ALL.flatMap(([a], i) => ALL.slice(i + 1).map(([b]) => [a, b] as const));
  it.each(pairs)('%s und %s: von den gezeichneten Schrittarten gemeinsam nur der Runenkreis (voll und kurz)', (a, b) => {
    const ca = ALL.find(([k]) => k === a)![1], cb = ALL.find(([k]) => k === b)![1];
    for (const v of ['full', 'short'] as const) {
      const other = drawnKinds(cb[v]);
      const shared = [...drawnKinds(ca[v])].filter((k) => other.has(k) && !SHARED_DRAWN.has(k));
      expect(shared, `${a} / ${b} (${v})`).toEqual([]);
    }
  });

  it('Gegenprobe: ein umgefärbter Wyrm und ein Frosttitan mit dem Bodenportal des Wyrms fielen durch', () => {
    const recolored = parseChoreography({ ...wyrmJson, key: 'x.recolor', full: wyrmJson.full.map((s) => ({ ...s, params: { ...(s.params ?? {}), color: '#00ffff' } })) });
    expect([...drawnKinds(recolored.full)].filter((k) => drawnKinds(WYRM.full).has(k) && !SHARED_DRAWN.has(k)).length).toBeGreaterThan(4);
    const borrowed = parseChoreography({ ...frostJson, key: 'x.borrow', full: [...frostJson.full, { kind: 'portal', at: 600, dur: 900, params: { color: '#9fdcff' } }] });
    expect([...drawnKinds(borrowed.full)].filter((k) => drawnKinds(WYRM.full).has(k) && !SHARED_DRAWN.has(k))).toEqual(['portal']);
  });

  it('Bausteine Licht, Kamerafahrt, Kamerafokus, Kamerazoom, Beben, Zeitlupe: kein Parametersatz bei zwei Zaubern gleich (ohne Start/Dauer)', () => {
    expect(paramCollisions(ALL)).toEqual([]);
    // Alle Bausteinarten kommen vor (sonst prüfte die Schleife ins Leere).
    for (const kind of PARAM_CHECKED) expect(ALL.some(([, c]) => c.full.some((s) => s.kind === kind)), kind).toBe(true);
  });

  it('Gegenprobe (Ruling 18): eine Kamerafahrt des Frosttitans, nur zeitlich verschoben, fällt durch – ebenso Zoom und Zeitlupe', () => {
    // Der geänderte Zauber ersetzt sein Original in der Liste (sonst kollidierte er mit sich selbst).
    const swap = (c: Choreography) => ALL.map(([k, v]) => [k, k === c.key ? c : v] as const);
    const frostPath = frostJson.full.find((s) => s.kind === 'camera_path')!;
    const shifted = parseChoreography({ ...celestialJson, full: [...celestialJson.full, { ...frostPath, at: frostPath.at + 1234, dur: frostPath.dur - 700 }] });
    expect(paramCollisions(swap(shifted))).toEqual(['camera_path: gleicher Parametersatz bei frost.zorn_des_frosttitans und celestial.ruf_des_sonnenphoenix']);
    const wyrmZoom = wyrmJson.full.find((s) => s.kind === 'camera_zoom')!;
    const zoomed = parseChoreography({ ...astralJson, short: [...astralJson.short, { ...wyrmZoom, at: 100, dur: 300 }] });
    expect(paramCollisions(swap(zoomed))).toEqual(['camera_zoom: gleicher Parametersatz bei inferno.ruf_des_feuerwyrms und astral.sternenkatastrophe']);
    const slow = chronosJson.full.find((s) => s.kind === 'slowmo')!;
    const copied = parseChoreography({ ...frostJson, full: [...frostJson.full, { ...slow, at: 10, dur: 900 }] });
    expect(paramCollisions(swap(copied))).toEqual(['slowmo: gleicher Parametersatz bei frost.zorn_des_frosttitans und chronos.zerbrochene_ewigkeit']);
    // Mit Start und Dauer im Vergleich (vor Ruling 18) wäre die verschobene Kamerafahrt durchgerutscht.
    const withTiming = (x: Step) => JSON.stringify({ kind: x.kind, at: x.at, dur: x.dur, params: sorted(x.params) });
    expect(withTiming(shifted.full.at(-1)!)).not.toBe(withTiming(SIG['frost.zorn_des_frosttitans'].full.find((x) => x.kind === 'camera_path')!));
  });

  it('Licht unterscheidet sich im Verhalten, nicht nur in der Farbe: jede Stimmung eigener Verlauf und eigene Richtung', () => {
    const moods = KEYS.map((k) => String(SIG[k].full.find((s) => s.kind === 'light')?.params.mood));
    expect(new Set(moods).size).toBe(KEYS.length);
    expect(Object.keys(LIGHT_BEHAVIOUR).sort()).toEqual([...(STEP_VARIANTS.light?.values ?? [])].sort());
    const behaviours = moods.map((m) => LIGHT_BEHAVIOUR[m as keyof typeof LIGHT_BEHAVIOUR]);
    expect(new Set(behaviours.map((b) => b.curve)).size).toBe(KEYS.length);
    expect(new Set(behaviours.map((b) => b.from)).size).toBe(KEYS.length);
  });

  it('jeder Signaturzauber hat eigene Kamerafahrt, eigenes Beben, eigene Trefferreaktion und eigene Klänge', () => {
    const variantOf = (c: Choreography, kind: Step['kind'], field: string) => c.full.find((s) => s.kind === kind)?.params[field];
    const moves = KEYS.map((k) => variantOf(SIG[k], 'camera_path', 'move'));
    const shakes = KEYS.filter((k) => SIG[k].full.some((s) => s.kind === 'shake')).map((k) => variantOf(SIG[k], 'shake', 'pattern'));
    const hits = KEYS.map((k) => variantOf(SIG[k], 'hit_react', 'style'));
    for (const list of [moves, shakes, hits]) {
      expect(list.every((x) => typeof x === 'string')).toBe(true);
      expect(new Set(list).size).toBe(list.length);
    }
    const sounds = ALL.map(([, c]) => new Set(c.full.filter((s) => s.kind === 'sfx').map((s) => String(s.params.sound))));
    for (const [i, a] of sounds.entries()) {
      expect(a.size, ALL[i]![0]).toBeGreaterThanOrEqual(2);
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

describe('Signaturzauber Teil D (Task 22): Ablauf je Direktive 06', () => {
  it('Ruf des Sonnenphönix: Lichtstrahlen und magische Federn → goldener Phönix erscheint dazwischen → Sturzflug, Sonnenring', () => {
    const f = SIG['celestial.ruf_des_sonnenphoenix'].full;
    const summon = f.find((s) => s.kind === 'summon')!;
    expect(summon.params).toMatchObject({ rig: 'sun_phoenix', emerge: 'descend' });
    // Strahlen und Federn sind vor dem Phönix da und noch da, wenn er erschienen ist (er erscheint zwischen ihnen).
    for (const kind of ['sun_rays', 'feather_storm'] as const) {
      const s = f.find((x) => x.kind === kind)!;
      expect(s.at, kind).toBeLessThan(summon.at);
      expect(s.at + s.dur, kind).toBeGreaterThan(summon.at + Number(summon.params.rise));
    }
    expect(at(f, 'summon')).toBeLessThan(at(f, 'sun_dive'));
    expect(at(f, 'sun_dive')).toBeLessThan(at(f, 'wait_for_event'));
    expect(f.find((s) => s.kind === 'sun_halo')!.params.on).toBe('actor');
    expect(f.find((s) => s.kind === 'feather_storm')!.params.texture ?? 'light_feather').toBe('light_feather');
  });

  it('Sternenkatastrophe: kosmischer Riss öffnet sich → Sterne und Fragmente stürzen → magische Energie; trifft alle Gegner', () => {
    const f = SIG['astral.sternenkatastrophe'].full;
    expect(f.some((s) => s.kind === 'summon')).toBe(false);
    expect(at(f, 'cosmic_rift')).toBeLessThan(at(f, 'constellation'));
    expect(at(f, 'constellation')).toBeLessThan(at(f, 'star_fall'));
    expect(at(f, 'star_fall')).toBeLessThan(at(f, 'wait_for_event'));
    expect(at(f, 'nova_ring')).toBe(at(f, 'wait_for_event'));
    for (const kind of ['constellation', 'star_fall', 'nova_ring', 'hit_react'] as const) expect(f.find((s) => s.kind === kind)!.params.all, kind).toBe(true);
    const rift = f.find((s) => s.kind === 'cosmic_rift')!;
    expect(rift.at + rift.dur).toBeGreaterThan(at(f, 'wait_for_event'));
  });

  it('Zerbrochene Ewigkeit: gigantische Uhr erscheint → Zahnräder und Zeitfragmente schweben → Ziffernblatt zerbricht', () => {
    const f = SIG['chronos.zerbrochene_ewigkeit'].full;
    expect(f.find((s) => s.kind === 'summon')!.params).toMatchObject({ rig: 'giant_clock', emerge: 'unfold' });
    expect(at(f, 'summon')).toBeLessThan(at(f, 'gear_drift'));
    expect(at(f, 'gear_drift')).toBeLessThan(at(f, 'time_shards', (s) => s.params.mode === 'drift'));
    expect(at(f, 'time_shards', (s) => s.params.mode === 'drift')).toBeLessThan(at(f, 'dial_crack'));
    expect(f.find((s) => s.kind === 'dial_crack')!.params.at).toBe('summon');
    // Erst bricht das Zifferblatt (dial_crack zerbricht nach 60 % seiner Dauer), dann schießen die Splitter ins Ziel.
    const crack = f.find((s) => s.kind === 'dial_crack')!;
    expect(crack.at + crack.dur * 0.6).toBeLessThanOrEqual(at(f, 'time_shards', (s) => s.params.mode === 'burst'));
    expect(at(f, 'time_shards', (s) => s.params.mode === 'burst')).toBeLessThan(at(f, 'wait_for_event'));
    expect(at(f, 'slowmo')).toBe(at(f, 'time_shards', (s) => s.params.mode === 'burst'));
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
          if (!NO_SUMMON(key)) expect(items.some((i) => i.kind === 'summon'), 'Beschwörung').toBe(true);
          if (reducedMotion) for (const k of ['shake', 'camera_path', 'slowmo'] as const) expect(items.some((i) => i.kind === k), k).toBe(false);
        }
      }
    }
  });
});
