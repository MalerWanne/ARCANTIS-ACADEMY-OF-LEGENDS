// Datengetriebene Zauber-Choreografien (vfx/*.json). Reine Daten, kein ausführbarer Code: der Parser prüft jedes Feld
// von Hand und wirft ChoreographyError mit dem Pfad des fehlerhaften Feldes. Schema-Dokumentation: schema.json.
import type { GraphicsProfile } from '../../state/graphicsProfile';
import { COMBAT_EVENT_TYPES, type CombatEventType } from '../types';

export const STEP_KINDS = [
  'rune_circle', 'camera_focus', 'camera_zoom', 'particles', 'projectile', 'beam', 'area', 'portal', 'summon',
  'ground_effect', 'shake', 'slowmo', 'flash', 'darken', 'sfx', 'wait_for_event', 'hit_react', 'number',
  'status_icon', 'banner', 'summon_anim', 'breath', 'converge',
  // Signaturzauber Teil D (Task 21): eigene Licht-, Kamera- und Effektschritte je Zauber.
  'light', 'camera_path', 'ice_floor', 'crystal_spikes', 'encase', 'storm_clouds', 'lightning', 'vortex', 'roots',
  'life_bloom', 'void_rift', 'shadow_tendrils',
  // Signaturzauber Teil D (Task 22): Himmlisch, Astral, Chronos.
  'sun_rays', 'feather_storm', 'sun_dive', 'sun_halo', 'cosmic_rift', 'constellation', 'star_fall', 'nova_ring',
  'gear_drift', 'time_shards', 'dial_crack',
  // Grund- und Zweitzauber (Task 23): kleine, schulgebundene Effekte ohne Beschwörung.
  'bolt', 'slash', 'drain', 'sky_beam', 'glyph', 'ripple', 'cage', 'sweep', 'sprout', 'volley', 'motes',
  // Elementarreaktionen (Task 23): eigene Inszenierung je Reaktion.
  'wildfire_leap', 'crystal_burst', 'stun_stars', 'eclipse', 'siphon', 'spacetime_tear', 'skew_marks',
] as const;
export type StepKind = (typeof STEP_KINDS)[number];

/** Gemalte Effekttexturen (Kampfmanifest `fx:<name>`), die Schritte über `params.texture` wählen dürfen. */
/** Zeichen des Schritts `glyph` (Schulsiegel, spellFx.ts). */
export const GLYPH_SIGILS = ['clock', 'star', 'sun', 'leaf', 'snowflake', 'flame', 'eye', 'spark'] as const;

export const FX_TEXTURE_NAMES = ['ember', 'flame_tongue', 'ice_shard', 'star_fragment', 'light_feather'] as const;
/** Bewegungsvorrat einer Beschwörung (Rig-Animationen, enemyRig.ts ENEMY_ANIMS) für `summon_anim`. */
export const SUMMON_ANIMS = ['idle', 'attack', 'cast', 'hit', 'heal', 'defeat'] as const;

/**
 * Einordnung jeder Schrittart (Ruling 17): `drawn` = setzt eigenes Sichtbares ins Bild (Runenkreis, Geschoss, Eisboden,
 * Blitze, Wurzeln …) – zwei Signaturzauber dürfen davon nur den Runenkreis teilen. `infrastructure` = allgemeine
 * Bausteine (Licht, Kamera, Beben, Zeitlupe, Trefferreaktion, Beschwörungsrahmen, Klang, Trefferzeit-Marke und die
 * Informationselemente aus den Ereignissen) – gemeinsam erlaubt, aber je Zauber mit eigenen Parametern.
 * Record über alle StepKinds: eine neue Schrittart lässt sich ohne Einordnung nicht kompilieren.
 */
export const STEP_CLASS: Readonly<Record<StepKind, 'drawn' | 'infrastructure'>> = {
  rune_circle: 'drawn', particles: 'drawn', projectile: 'drawn', beam: 'drawn', area: 'drawn', portal: 'drawn',
  ground_effect: 'drawn', flash: 'drawn', darken: 'drawn', breath: 'drawn', converge: 'drawn',
  ice_floor: 'drawn', crystal_spikes: 'drawn', encase: 'drawn', storm_clouds: 'drawn', lightning: 'drawn', vortex: 'drawn',
  roots: 'drawn', life_bloom: 'drawn', void_rift: 'drawn', shadow_tendrils: 'drawn',
  sun_rays: 'drawn', feather_storm: 'drawn', sun_dive: 'drawn', sun_halo: 'drawn', cosmic_rift: 'drawn', constellation: 'drawn',
  star_fall: 'drawn', nova_ring: 'drawn', gear_drift: 'drawn', time_shards: 'drawn', dial_crack: 'drawn',
  bolt: 'drawn', slash: 'drawn', drain: 'drawn', sky_beam: 'drawn', glyph: 'drawn', ripple: 'drawn', cage: 'drawn',
  sweep: 'drawn', sprout: 'drawn', volley: 'drawn', motes: 'drawn',
  wildfire_leap: 'drawn', crystal_burst: 'drawn', stun_stars: 'drawn', eclipse: 'drawn', siphon: 'drawn',
  spacetime_tear: 'drawn', skew_marks: 'drawn',
  light: 'infrastructure', camera_path: 'infrastructure', camera_focus: 'infrastructure', camera_zoom: 'infrastructure',
  shake: 'infrastructure', slowmo: 'infrastructure', hit_react: 'infrastructure', summon: 'infrastructure',
  summon_anim: 'infrastructure', sfx: 'infrastructure', wait_for_event: 'infrastructure',
  number: 'infrastructure', status_icon: 'infrastructure', banner: 'infrastructure',
};

/**
 * Verhalten des Arenalichts je Stimmung (nicht nur Farbe): `curve` = Verlauf, `from` = Richtung, aus der es kommt.
 * signatureFx.ts zeichnet je `curve` einen eigenen Ablauf.
 * - creep: Reif senkt sich von oben über die Arena und steht dann still (Frost: Boden gefriert).
 * - flicker: Dunkel unter der Wolkendecke, Wetterleuchten hellt es kurz auf (höchstens etwa 1,5 je Sekunde; Sturm).
 * - swell: Lebensenergie steigt vom Boden auf und atmet langsam (Natur).
 * - close: Finsternis zieht sich von den Rändern zusammen (Finsternis).
 * - beams: warmes Licht fällt in schrägen Strahlenbündeln von oben in die Arena, die langsam wandern (Himmlisch).
 * - flash_dark: kosmischer Blitz aus dem Riss, danach versinkt die Arena im Dunkel des Alls, Sterne glimmen (Astral).
 * - tick: die Zeit gefriert – die Farbe weicht aus der Arena, im Takt der Uhr pulsiert sie stufenweise (Chronos).
 */
export const LIGHT_BEHAVIOUR = {
  frost: { curve: 'creep', from: 'top' },
  storm: { curve: 'flicker', from: 'sky' },
  verdant: { curve: 'swell', from: 'floor' },
  eclipse: { curve: 'close', from: 'edges' },
  radiant: { curve: 'beams', from: 'above' },
  cosmic: { curve: 'flash_dark', from: 'rift' },
  stasis: { curve: 'tick', from: 'center' },
} as const;

/**
 * Benannte Spielarten einzelner Schritte (Feld je Schrittart → erlaubte Werte). Jede Signatur-Choreografie hat ihr
 * eigenes Licht (light.mood), ihre eigene Kamerafahrt (camera_path.move), ihr eigenes Beben (shake.pattern) und ihre
 * eigene Trefferreaktion (hit_react.style); ohne Angabe gelten die Gate-Formen (Wackeln, Zurückweichen).
 */
export const STEP_VARIANTS: Partial<Record<StepKind, { field: string; values: readonly string[]; required: boolean }>> = {
  light: { field: 'mood', values: ['frost', 'storm', 'verdant', 'eclipse', 'radiant', 'cosmic', 'stasis'], required: true },
  camera_path: { field: 'move', values: ['crane_up', 'storm_sway', 'dolly_in', 'dutch_tilt', 'sky_descend', 'rift_pullback', 'tick_push'], required: true },
  shake: { field: 'pattern', values: ['quake', 'thunder', 'rumble', 'throb', 'flare', 'barrage', 'shatter'], required: false },
  hit_react: { field: 'style', values: ['freeze', 'jolt', 'entangle', 'wither', 'sear', 'stagger', 'stutter'], required: false },
  crystal_spikes: { field: 'mode', values: ['erupt', 'wave'], required: true },
  roots: { field: 'mode', values: ['weave', 'bind'], required: true },
  summon: { field: 'emerge', values: ['rise', 'ascend', 'grow', 'reach', 'descend', 'unfold'], required: false },
  time_shards: { field: 'mode', values: ['drift', 'burst'], required: true },
  glyph: { field: 'sigil', values: GLYPH_SIGILS, required: true },
  sprout: { field: 'mode', values: ['leaves', 'vines'], required: true },
  motes: { field: 'mode', values: ['rise', 'fall'], required: true },
  // Reaktionsfolgen getrennt nach dem, was der Server meldet: Scheibe immer, Splitter nur bei entfernten Stärkungen;
  // Dauerpfeile je Seite nur bei der gemeldeten Verschiebung dieser Seite.
  eclipse: { field: 'mode', values: ['disc', 'purge'], required: true },
  skew_marks: { field: 'mode', values: ['debuff', 'buff'], required: true },
};

/**
 * Schrittarten der Grund- und Zweitzauber (Task 23, spellFx.ts): kleiner als die Signaturzauber, ohne Beschwörung,
 * Licht und Kamerafahrt. Elementarreaktionen (REACTION_STEP_KINDS) inszenieren nur ihre Reaktion.
 */
export const MINOR_STEP_KINDS = ['bolt', 'slash', 'drain', 'sky_beam', 'glyph', 'ripple', 'cage', 'sweep', 'sprout', 'volley', 'motes'] as const;
export const REACTION_STEP_KINDS = ['wildfire_leap', 'crystal_burst', 'stun_stars', 'eclipse', 'siphon', 'spacetime_tear', 'skew_marks'] as const;
export type MinorStepKind = (typeof MINOR_STEP_KINDS)[number] | (typeof REACTION_STEP_KINDS)[number];

/** Schlüsselpräfix der Reaktions-Choreografien (vfx/reaction.<schlüssel>.json, Schlüssel aus content/reactions.json). */
export const REACTION_PREFIX = 'reaction.';

/**
 * Bedingung eines Schritts (`params.when`): er läuft nur, wenn in seinem Abschnitt (Zauber bzw. Reaktion bis zur
 * nächsten) ein Ereignis dieses Typs mit den genannten Payload-Werten vorkommt – z. B. Betäubungssterne nur, wenn die
 * Kristallentladung tatsächlich betäubt hat (Seed-Chance). Die Information selbst kommt weiter aus dem Ereignis.
 */
export interface StepWhen { event: CombatEventType; key?: string; reason?: string; effect?: string; side?: string }

export interface Step {
  kind: StepKind;
  /** Startzeit in ms ab Beginn der Choreografie. */
  at: number;
  dur: number;
  params: Record<string, unknown>;
  /** Kleinste Grafikstufe, ab der der Schritt gespielt wird (ohne Angabe: überall). */
  minProfile?: GraphicsProfile;
}

export interface Choreography {
  key: string;
  /** Signaturzauber dürfen länger dauern (voll 6000 ms, kurz 2500 ms). */
  signature: boolean;
  full: Step[];
  short: Step[];
}

/** Obergrenzen je Variante in ms (Plan, Global Constraints). */
export const DURATION_CAPS = {
  signature: { full: 6000, short: 2500 },
  normal: { full: 2000, short: 1000 },
} as const;

export const PROFILE_RANK: Record<GraphicsProfile, number> = { low: 0, high: 1, ultra: 2 };

export class ChoreographyError extends Error {
  readonly path: string;
  constructor(path: string, message: string) {
    super(`${path}: ${message}`);
    this.name = 'ChoreographyError';
    this.path = path;
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function parseStep(raw: unknown, path: string, cap: number): Step {
  if (!isRecord(raw)) throw new ChoreographyError(path, 'Schritt muss ein Objekt sein');
  const { kind, at, dur, params, minProfile } = raw;
  if (typeof kind !== 'string' || !(STEP_KINDS as readonly string[]).includes(kind)) {
    throw new ChoreographyError(`${path}.kind`, `unbekannte Art${typeof kind === 'string' ? ` „${kind}“` : ''}`);
  }
  if (typeof at !== 'number' || !Number.isFinite(at) || at < 0) throw new ChoreographyError(`${path}.at`, 'muss eine Zahl ≥ 0 sein');
  if (typeof dur !== 'number' || !Number.isFinite(dur) || dur < 0) throw new ChoreographyError(`${path}.dur`, 'muss eine Zahl ≥ 0 sein');
  if (dur > 6000) throw new ChoreographyError(`${path}.dur`, 'Dauer über 6000 ms');
  if (at + dur > cap) throw new ChoreographyError(`${path}`, `Ende ${at + dur} ms überschreitet die Obergrenze ${cap} ms`);
  if (params !== undefined && !isRecord(params)) throw new ChoreographyError(`${path}.params`, 'muss ein Objekt sein');
  if (minProfile !== undefined && (typeof minProfile !== 'string' || !Object.hasOwn(PROFILE_RANK, minProfile))) {
    throw new ChoreographyError(`${path}.minProfile`, 'erlaubt: low, high, ultra');
  }
  const p = (params as Record<string, unknown> | undefined) ?? {};
  if (p.texture !== undefined && (typeof p.texture !== 'string' || !(FX_TEXTURE_NAMES as readonly string[]).includes(p.texture))) {
    throw new ChoreographyError(`${path}.params.texture`, `erlaubt: ${FX_TEXTURE_NAMES.join(', ')}`);
  }
  if (kind === 'summon_anim' && (typeof p.anim !== 'string' || !(SUMMON_ANIMS as readonly string[]).includes(p.anim))) {
    throw new ChoreographyError(`${path}.params.anim`, `erlaubt: ${SUMMON_ANIMS.join(', ')}`);
  }
  if (kind === 'summon' && p.rig !== undefined && (typeof p.rig !== 'string' || !/^[a-z][a-z0-9_]{0,31}$/.test(p.rig))) {
    throw new ChoreographyError(`${path}.params.rig`, 'muss ein Schlüssel aus Kleinbuchstaben sein');
  }
  if (p.when !== undefined) parseWhen(p.when, `${path}.params.when`);
  const variant = STEP_VARIANTS[kind as StepKind];
  if (variant) {
    const v = p[variant.field];
    if ((v !== undefined || variant.required) && (typeof v !== 'string' || !variant.values.includes(v))) {
      throw new ChoreographyError(`${path}.params.${variant.field}`, `erlaubt: ${variant.values.join(', ')}`);
    }
  }
  const step: Step = { kind: kind as StepKind, at, dur, params: p };
  if (minProfile !== undefined) step.minProfile = minProfile as GraphicsProfile;
  return step;
}

const WHEN_FIELDS = ['key', 'reason', 'effect', 'side'] as const;

function parseWhen(raw: unknown, path: string): StepWhen {
  if (!isRecord(raw)) throw new ChoreographyError(path, 'muss ein Objekt sein');
  for (const k of Object.keys(raw)) {
    if (k !== 'event' && !(WHEN_FIELDS as readonly string[]).includes(k)) throw new ChoreographyError(`${path}.${k}`, 'unbekanntes Feld');
  }
  if (typeof raw.event !== 'string' || !(COMBAT_EVENT_TYPES as readonly string[]).includes(raw.event)) {
    throw new ChoreographyError(`${path}.event`, 'unbekannter Ereignistyp');
  }
  const out: StepWhen = { event: raw.event as CombatEventType };
  for (const k of WHEN_FIELDS) {
    const v = raw[k];
    if (v === undefined) continue;
    if (typeof v !== 'string' || !/^[a-z][a-z0-9_]{0,31}$/.test(v)) throw new ChoreographyError(`${path}.${k}`, 'muss ein Schlüssel aus Kleinbuchstaben sein');
    out[k] = v;
  }
  return out;
}

/** Bedingung eines Schritts, wenn er eine hat (vom Parser geprüft). */
export function stepWhen(step: Step): StepWhen | null {
  const w = step.params.when;
  return isRecord(w) && typeof w.event === 'string' ? (w as unknown as StepWhen) : null;
}

function parseSteps(raw: unknown, path: string, cap: number): Step[] {
  if (!Array.isArray(raw)) throw new ChoreographyError(path, 'muss eine Liste sein');
  return raw.map((s, i) => parseStep(s, `${path}[${i}]`, cap));
}

export function parseChoreography(json: unknown): Choreography {
  if (!isRecord(json)) throw new ChoreographyError('$', 'muss ein Objekt sein');
  if (typeof json.key !== 'string' || json.key === '') throw new ChoreographyError('key', 'fehlt oder leer');
  if (json.signature !== undefined && typeof json.signature !== 'boolean') throw new ChoreographyError('signature', 'muss true/false sein');
  const signature = json.signature === true;
  const caps = signature ? DURATION_CAPS.signature : DURATION_CAPS.normal;
  return { key: json.key, signature, full: parseSteps(json.full, 'full', caps.full), short: parseSteps(json.short, 'short', caps.short) };
}

export const FALLBACK_KEY = '_fallback';

/**
 * Baut die Karte Zauberschlüssel → Choreografie aus den Rohdateien. Fehlerhafte Dateien und doppelte Schlüssel
 * werden gemeldet und übersprungen (die erste Datei mit dem Schlüssel gilt). Ohne gültige `_fallback`-Choreografie
 * wirft die Funktion: jeder Zauber ohne eigene Datei braucht sie.
 */
export function buildChoreographyMap(files: Record<string, unknown>, onError?: (file: string, e: ChoreographyError) => void): Map<string, Choreography> {
  const map = new Map<string, Choreography>();
  const origin = new Map<string, string>();
  for (const [file, json] of Object.entries(files).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (/(^|\/)schema\.json$/.test(file)) continue;
    try {
      const c = parseChoreography(isRecord(json) && Object.hasOwn(json, 'default') && Object.keys(json).length === 1 ? json.default : json);
      const first = origin.get(c.key);
      if (first !== undefined) throw new ChoreographyError('key', `doppelter Schlüssel „${c.key}“ (schon in ${first})`);
      map.set(c.key, c);
      origin.set(c.key, file);
    } catch (e) {
      if (e instanceof ChoreographyError) onError?.(file, e);
      else throw e;
    }
  }
  if (!map.has(FALLBACK_KEY)) throw new ChoreographyError(FALLBACK_KEY, 'Choreografie _fallback fehlt oder ist ungültig');
  return map;
}

let cached: Map<string, Choreography> | null = null;

/** Lädt alle vfx/*.json (Vite bündelt sie zur Bauzeit); einmal je Sitzung geparst, Fehler meldet der erste Aufruf. */
export function loadChoreographies(onError?: (file: string, e: ChoreographyError) => void): Map<string, Choreography> {
  if (cached === null) {
    cached = buildChoreographyMap(import.meta.glob('./*.json', { eager: true, import: 'default' }), onError);
  }
  return cached;
}
