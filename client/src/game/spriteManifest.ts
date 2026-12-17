// Manifest der vorbereiteten Weltgrafiken (client/public/world/manifest.json, erzeugt von
// tools/assets/build-world-sprites.mjs). Fehlt es oder ist es fehlerhaft, zeichnet die Welt prozedural (Ladeplan im WorldScreen).

/**
 * Ein Sprite in doppelter Auflösung (Anzeige mit Maßstab 0,5).
 * w/h = Größe eines Einzelbilds; anchorX/anchorY = Fußpunkt als Anteil davon: bei Props die vordere
 * (untere) Ecke des Fußabdrucks, bei Bodenkacheln die Rautenmitte.
 */
export interface SpriteEntry {
  key: string;
  file: string;
  w: number;
  h: number;
  anchorX: number;
  anchorY: number;
  /** Grundfläche in Kacheln [x, y]. */
  footprint: [number, number];
  /** Einzelbilder als horizontaler Streifen (Animation oder Bodenvarianten). */
  frames?: number;
  /** Bilder pro Sekunde; fehlt es, sind die Einzelbilder Varianten statt Animation. */
  fps?: number;
  /** Ersetzt die gleichnamige Block- oder Bodenkachel. */
  tile?: string;
  /** 'ground' = Bodenkachel, deren Einzelbilder ein 4×4-Raster einer nahtlosen Textur bilden. */
  kind?: 'prop' | 'ground';
}

export const MANIFEST_URL = '/world/manifest.json';
/** Phaser-Registry-Schlüssel, unter dem die geladenen Einträge für die Szene liegen. */
export const SPRITES_REGISTRY = 'worldSprites';
/** Texturschlüssel eines Sprites in Phaser. */
export const spriteTextureKey = (key: string): string => `sprite:${key}`;

const KEY_RE = /^[a-z0-9_]+$/;
const FILE_RE = /^[a-z0-9_-]+\.(webp|png)$/;

function fail(i: number, msg: string): never {
  throw new Error(`Sprite-Manifest, Eintrag ${i}: ${msg}`);
}

function num(o: Record<string, unknown>, field: string, i: number, min: number, max: number, exclusiveMin = false): number {
  const v = o[field];
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(i, `${field} fehlt oder ist keine Zahl`);
  if ((exclusiveMin ? v <= min : v < min) || v > max) fail(i, `${field} außerhalb des erlaubten Bereichs`);
  return v;
}

/** Prüft ein geladenes Manifest streng; wirft bei jedem Fehler. */
export function validateManifest(m: unknown): SpriteEntry[] {
  const list = Array.isArray(m) ? m : (m && typeof m === 'object' && Array.isArray((m as { sprites?: unknown }).sprites)) ? (m as { sprites: unknown[] }).sprites : null;
  if (!list) throw new Error('Sprite-Manifest: Liste "sprites" fehlt');
  const seen = new Set<string>();
  return list.map((raw, i): SpriteEntry => {
    if (!raw || typeof raw !== 'object') fail(i, 'kein Objekt');
    const o = raw as Record<string, unknown>;
    const key = o.key;
    if (typeof key !== 'string' || !KEY_RE.test(key)) fail(i, 'key fehlt oder ist ungültig');
    if (seen.has(key)) fail(i, `key "${key}" doppelt`);
    seen.add(key);
    if (typeof o.file !== 'string' || !FILE_RE.test(o.file)) fail(i, 'file fehlt oder ist ungültig');
    const fp = o.footprint;
    if (!Array.isArray(fp) || fp.length !== 2 || !fp.every((n) => Number.isInteger(n) && n >= 1 && n <= 16)) fail(i, 'footprint muss [x, y] mit ganzen Zahlen 1–16 sein');
    const entry: SpriteEntry = {
      key, file: o.file,
      w: num(o, 'w', i, 0, 4096, true),
      h: num(o, 'h', i, 0, 4096, true),
      anchorX: num(o, 'anchorX', i, 0, 1),
      anchorY: num(o, 'anchorY', i, 0, 1),
      footprint: [fp[0] as number, fp[1] as number],
    };
    if (o.frames !== undefined) {
      if (!Number.isInteger(o.frames) || (o.frames as number) < 1 || (o.frames as number) > 64) fail(i, 'frames muss eine ganze Zahl 1–64 sein');
      entry.frames = o.frames as number;
    }
    if (o.fps !== undefined) entry.fps = num(o, 'fps', i, 0, 60, true);
    if (o.tile !== undefined) {
      if (typeof o.tile !== 'string' || !KEY_RE.test(o.tile)) fail(i, 'tile ist ungültig');
      entry.tile = o.tile;
    }
    if (o.kind !== undefined) {
      if (o.kind !== 'prop' && o.kind !== 'ground') fail(i, 'kind muss prop oder ground sein');
      entry.kind = o.kind;
    }
    return entry;
  });
}

/** Ein geladenes Sprite: Manifesteintrag + Bild (vorgeladen, bevor Phaser startet). */
export interface WorldSprite {
  entry: SpriteEntry;
  img: HTMLImageElement;
}

/**
 * Lädt und prüft das Manifest streng: HTTP-Fehler werfen `kind: 'http'`, kaputtes JSON oder ungültige Einträge
 * `kind: 'decode'` (Fehlerart für Ladeplan und Fehlerprotokoll).
 */
export async function fetchManifest(url = MANIFEST_URL): Promise<SpriteEntry[]> {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw Object.assign(new Error(`Sprite-Manifest: HTTP ${res.status}`), { kind: 'http' });
  let raw: unknown;
  try {
    raw = await res.json();
    return validateManifest(raw);
  } catch (e) {
    throw Object.assign(e instanceof Error ? e : new Error(String(e)), { kind: 'decode' });
  }
}
