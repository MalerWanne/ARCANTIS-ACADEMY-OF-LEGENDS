// Datengetriebene Zauber-Choreografien (vfx/*.json). Reine Daten, kein ausführbarer Code: der Parser prüft jedes Feld
// von Hand und wirft ChoreographyError mit dem Pfad des fehlerhaften Feldes. Schema-Dokumentation: schema.json.
import type { GraphicsProfile } from '../../state/graphicsProfile';

export const STEP_KINDS = [
  'rune_circle', 'camera_focus', 'camera_zoom', 'particles', 'projectile', 'beam', 'area', 'portal', 'summon',
  'ground_effect', 'shake', 'slowmo', 'flash', 'darken', 'sfx', 'wait_for_event', 'hit_react', 'number',
  'status_icon', 'banner',
] as const;
export type StepKind = (typeof STEP_KINDS)[number];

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
  if (minProfile !== undefined && (typeof minProfile !== 'string' || !(minProfile in PROFILE_RANK))) {
    throw new ChoreographyError(`${path}.minProfile`, 'erlaubt: low, high, ultra');
  }
  const step: Step = { kind: kind as StepKind, at, dur, params: (params as Record<string, unknown> | undefined) ?? {} };
  if (minProfile !== undefined) step.minProfile = minProfile as GraphicsProfile;
  return step;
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

/** Baut die Karte Zauberschlüssel → Choreografie aus den Rohdateien. Fehlerhafte Dateien werden gemeldet und übersprungen. */
export function buildChoreographyMap(files: Record<string, unknown>, onError?: (file: string, e: ChoreographyError) => void): Map<string, Choreography> {
  const map = new Map<string, Choreography>();
  for (const [file, json] of Object.entries(files)) {
    if (/(^|\/)schema\.json$/.test(file)) continue;
    try {
      const c = parseChoreography(isRecord(json) && 'default' in json && Object.keys(json).length === 1 ? json.default : json);
      map.set(c.key, c);
    } catch (e) {
      if (e instanceof ChoreographyError) onError?.(file, e);
      else throw e;
    }
  }
  return map;
}

/** Lädt alle vfx/*.json (Vite bündelt sie zur Bauzeit). */
export function loadChoreographies(onError?: (file: string, e: ChoreographyError) => void): Map<string, Choreography> {
  return buildChoreographyMap(import.meta.glob('./*.json', { eager: true, import: 'default' }), onError);
}
