// Grafiken der Arena: Bilder aus client/public/battle/manifest.json (Kampf-Pipeline tools/assets/battle, ab Task 14),
// für jedes fehlende oder nicht ladbare Bild ein prozeduraler Ersatz (der Vordergrund hat keinen: ohne Bild entfällt
// er). Der Kampf läuft immer weiter: loadBattleAssets wirft nie.
// Gemeldet (Fehlerprotokoll) wird nur, was im Manifest steht und nicht lädt – noch nicht gelieferte Bilder sind kein Fehler.
import type { SchoolKey } from '@shared/data';
import { reportClientError } from '../net/clientErrors';
import { moteCanvas } from '../game/textures';
import { loadImage as loadImageFile } from '../game/sprites';
import { ARENAS, type ArenaDef, type ArenaKey } from './arenas';
import { enemyPartTextures, enemyRigDef } from './enemyManifest';
import { summonPartTextures, summonRigDef } from './summonManifest';
import { paintEnemyPart } from './enemyPaint';
import { paintLibraryCircle } from './arenaThemes/library';
import { paintCourtyardCircle } from './arenaThemes/courtyard';
import { paintArchiveCircle } from './arenaThemes/archive';

export const BATTLE_BASE = '/battle/';
export const BATTLE_MANIFEST_URL = `${BATTLE_BASE}manifest.json`;
/** Zeitlimit je Bild; danach gilt es als fehlend (Ersatz statt Hängen). */
export const BATTLE_ASSET_TIMEOUT_MS = 8000;

export type TextureSource = HTMLImageElement | HTMLCanvasElement;

export interface BattleAssetDeps {
  /** Manifest lesen (Standard: fetch BATTLE_MANIFEST_URL). */
  manifest?: () => Promise<unknown>;
  loadImage?: (url: string) => Promise<TextureSource>;
  /** Textur anlegen (BattleScene: textures.addImage/addCanvas). */
  install?: (key: string, source: TextureSource) => void;
  /** Prozeduraler Ersatz je Schlüssel. */
  paint?: (key: string) => TextureSource | null;
  /** Gesammelte Meldung gescheiterter Dateien. */
  report?: (failed: string[]) => void;
  timeoutMs?: number;
}

/** Effekttexturen für die Choreografien (Task 15), in jedem Kampf geladen: Flammenzunge, Glut, Eissplitter. */
export const FX_TEXTURES = ['fx:flame_tongue', 'fx:ember', 'fx:ice_shard'] as const;

/**
 * Gemalte Effekte, die nur ein Signaturzauber braucht (Task 22): geladen nur in Kämpfen einer Figur dieser Schule
 * (Ruling 16, je Kampf statt alles vorab) – Lichtfeder (Ruf des Sonnenphönix), Sternenfragment (Sternenkatastrophe).
 */
export const SCHOOL_FX: Readonly<Partial<Record<SchoolKey, readonly string[]>>> = {
  celestial: ['fx:light_feather'], astral: ['fx:star_fragment'],
};

export function fxForSchool(school: string | null | undefined): string[] {
  return school && Object.hasOwn(SCHOOL_FX, school) ? [...SCHOOL_FX[school as SchoolKey]!] : [];
}

/**
 * Schlüssel einer Arena (Hintergrund, Vordergrund, Boden, Kampfkreis), gemeinsame Effekte und Effekttexturen, je
 * Gegner die Teile seines Rigs (enemyManifest.ts), je Beschwörung die ihres (summonManifest.ts), dazu die
 * Schuleffekte (`fx`, SCHOOL_FX).
 */
export function battleAssetKeys(arena: ArenaKey, enemies: readonly string[] = [], summons: readonly string[] = [], fx: readonly string[] = []): string[] {
  const keys = [`arena:${arena}:backdrop`, `arena:${arena}:foreground`, `arena:${arena}:floor`, `arena:${arena}:circle`, 'battle:mote', 'battle:crystal', ...FX_TEXTURES];
  for (const e of new Set(enemies)) keys.push(...enemyPartTextures(e));
  for (const s of new Set(summons)) keys.push(...summonPartTextures(s));
  for (const f of new Set(fx)) if (!keys.includes(f)) keys.push(f);
  return keys;
}

const SAFE_PATH = /^[a-z0-9][a-z0-9_\-/]*\.(webp|png|jpg)$/i;

/** Nur relative Pfade unter /battle/ (kein „..“, keine fremden Adressen). */
export function parseBattleManifest(raw: unknown): Record<string, string> {
  const files = raw && typeof raw === 'object' ? (raw as { files?: unknown }).files : undefined;
  if (!files || typeof files !== 'object' || Array.isArray(files)) return {};
  const out: Record<string, string> = {};
  for (const [key, file] of Object.entries(files as Record<string, unknown>)) {
    if (typeof file === 'string' && SAFE_PATH.test(file) && !file.includes('..') && !file.includes('//')) out[key] = file;
  }
  return out;
}

async function fetchManifest(): Promise<unknown> {
  const res = await fetch(BATTLE_MANIFEST_URL, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e: unknown) => { clearTimeout(t); reject(e instanceof Error ? e : new Error(String(e))); });
  });
}

function defaultReport(failed: string[]): void {
  void reportClientError({ kind: 'http', asset: failed.length === 1 ? failed[0]! : `${failed[0]} (+${failed.length - 1})`, message: `Kampfgrafik ersetzt: ${failed.join(', ')}`.slice(0, 500) });
}

export async function loadBattleAssets(arena: ArenaKey, deps: BattleAssetDeps = {}, enemies: readonly string[] = [], summons: readonly string[] = [], fx: readonly string[] = []): Promise<{ ok: boolean; missing: string[] }> {
  return loadAssetKeys(battleAssetKeys(arena, enemies, summons, fx), deps);
}

/**
 * Nur die gemalten Teile der genannten Gegner (M3-C Task 25: Gegner in der Welt). Gleiche Quelle, gleicher Ersatz und
 * gleiche Texturschlüssel wie in der Arena – lädt die Welt einen Gegner, findet die Arena ihn schon vor (Ruling 16:
 * nur, was die Karte bzw. der Kampf braucht).
 */
export function loadEnemyArt(enemies: readonly string[], deps: BattleAssetDeps = {}): Promise<{ ok: boolean; missing: string[] }> {
  return loadAssetKeys([...new Set(enemies)].flatMap((e) => enemyPartTextures(e)), deps);
}

/** Lädt die Schlüssel laut Manifest, ersetzt Fehlendes prozedural und meldet nicht ladbare Dateien. Wirft nie. */
export async function loadAssetKeys(keys: readonly string[], deps: BattleAssetDeps = {}): Promise<{ ok: boolean; missing: string[] }> {
  const report = deps.report ?? defaultReport;
  const paint = deps.paint ?? ((key: string) => paintFallback(key));
  const install = deps.install ?? (() => undefined);
  const load = deps.loadImage ?? loadImageFile;
  const timeout = deps.timeoutMs ?? BATTLE_ASSET_TIMEOUT_MS;
  const failed: string[] = [];
  let files: Record<string, string> = {};
  try {
    files = parseBattleManifest(await withTimeout((deps.manifest ?? fetchManifest)(), timeout));
  } catch {
    failed.push('battle/manifest.json');
  }
  const missing: string[] = [];
  await Promise.all(keys.map(async (key) => {
    const file = Object.hasOwn(files, key) ? files[key] : undefined;
    if (file !== undefined) {
      try {
        const img = await withTimeout(load(`${BATTLE_BASE}${file}`), timeout);
        install(key, img);
        return;
      } catch {
        failed.push(key);
      }
    }
    missing.push(key);
    try {
      const src = paint(key);
      if (src) install(key, src);
    } catch { /* Ohne Ersatz zeichnet die Szene schlichte Formen. */ }
  }));
  if (failed.length > 0) {
    try { report(failed); } catch { /* Melden blockiert nie */ }
  }
  missing.sort((a, b) => keys.indexOf(a) - keys.indexOf(b));
  return { ok: missing.length === 0, missing };
}

/* ------------------------------------------------------------------ Prozeduraler Ersatz (eigene Kunst) */

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  return ctx ? [c, ctx] : null;
}

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x6d2b79f5) >>> 0;
    return (s >>> 8) / 16777216;
  };
}

/** Hex-Farbe mit Deckkraft. */
function rgba(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export function paintFallback(key: string): TextureSource | null {
  const [kind, a, b] = key.split(':');
  if (kind === 'arena' && a && Object.hasOwn(ARENAS, a)) {
    const def = ARENAS[a as ArenaKey];
    if (b === 'backdrop') return paintBackdrop(def);
    if (b === 'floor') return paintFloor(def);
    if (b === 'circle') return ARENA_CIRCLES[def.key]?.() ?? paintCircle(def);
    // foreground: kein Ersatz – ohne gemalte Rahmung bleibt die Arena offen.
    return null;
  }
  if (key === 'battle:mote' || key === 'fx:ember') return moteCanvas();
  if (key === 'battle:crystal' || key === 'fx:ice_shard') return paintCrystal();
  if (key === 'fx:flame_tongue') return paintFlameTongue();
  // Teil eines Gegner-Rigs: prozedurale Silhouette nach Form und Farbe im Manifest.
  if (kind === 'enemy' && a && b) return paintEnemyPart(enemyRigDef(a), b);
  if (kind === 'summon' && a && b) {
    const def = summonRigDef(a);
    return def ? paintEnemyPart(def, b) : null;
  }
  return null;
}

/** Flammenzunge 256×96 (Ersatz für fx:flame_tongue): waagerechter Flammenstoß, hell im Kern, nach rechts auslaufend. */
function paintFlameTongue(): HTMLCanvasElement | null {
  const made = canvas(256, 96);
  if (!made) return null;
  const [c, ctx] = made;
  const g = ctx.createLinearGradient(0, 0, 256, 0);
  g.addColorStop(0, 'rgba(255,241,207,0.95)'); g.addColorStop(0.35, 'rgba(255,170,60,0.85)'); g.addColorStop(1, 'rgba(255,90,20,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.moveTo(8, 48); ctx.quadraticCurveTo(90, 6, 250, 30); ctx.quadraticCurveTo(150, 48, 250, 70); ctx.quadraticCurveTo(90, 90, 8, 48); ctx.fill();
  return c;
}

/** Hintergrund 1280×720: Verlauf, Lichtschein, Silhouetten je Arena, Vignette. */
function paintBackdrop(def: ArenaDef): HTMLCanvasElement | null {
  const made = canvas(1280, 720);
  if (!made) return null;
  const [c, ctx] = made;
  const { colors } = def;
  const sky = ctx.createLinearGradient(0, 0, 0, 720);
  sky.addColorStop(0, colors.skyTop); sky.addColorStop(1, colors.skyBottom);
  ctx.fillStyle = sky; ctx.fillRect(0, 0, 1280, 720);
  const glow = ctx.createRadialGradient(640, 380, 20, 640, 380, 620);
  glow.addColorStop(0, rgba(colors.glow, 0.35)); glow.addColorStop(1, rgba(colors.glow, 0));
  ctx.fillStyle = glow; ctx.fillRect(0, 0, 1280, 720);
  const r = rng(def.key.length * 7919);
  ctx.fillStyle = rgba(colors.floorEdge, 0.85);
  switch (def.backdrop) {
    case 'pillars':
      for (let i = 0; i < 9; i++) {
        const x = 40 + i * 150 + (r() - 0.5) * 20, w = 46, top = 120 + Math.abs(i - 4) * 18;
        ctx.fillRect(x, top, w, 470 - top);
        ctx.fillRect(x - 10, top - 16, w + 20, 18);
        ctx.fillRect(x - 8, 450, w + 16, 20);
      }
      ctx.fillRect(0, 96, 1280, 22);
      break;
    case 'shelves':
      for (let i = 0; i < 7; i++) {
        const x = i * 190 - 20, top = 60 + Math.abs(i - 3) * 22;
        ctx.fillRect(x, top, 160, 470 - top);
        ctx.fillStyle = rgba(colors.accent, 0.12);
        for (let row = top + 24; row < 450; row += 34) for (let k = 0; k < 9; k++) ctx.fillRect(x + 10 + k * 16, row, 10 + r() * 4, 26 - r() * 8);
        ctx.fillStyle = rgba(colors.floorEdge, 0.85);
      }
      break;
    case 'arches':
      for (let i = 0; i < 5; i++) {
        const x = 40 + i * 260;
        ctx.beginPath(); ctx.moveTo(x, 470); ctx.lineTo(x, 220); ctx.arc(x + 100, 220, 100, Math.PI, 0); ctx.lineTo(x + 200, 470);
        ctx.lineTo(x + 170, 470); ctx.lineTo(x + 170, 230); ctx.arc(x + 100, 230, 70, 0, Math.PI, true); ctx.lineTo(x + 30, 470); ctx.closePath(); ctx.fill();
      }
      for (let i = 0; i < 60; i++) { ctx.fillStyle = rgba(colors.accent, 0.2 + r() * 0.5); ctx.fillRect(r() * 1280, r() * 160, 2, 2); }
      break;
    case 'vaults':
      for (let i = 0; i < 6; i++) {
        const x = i * 240 - 40;
        ctx.beginPath(); ctx.moveTo(x, 480); ctx.lineTo(x, 160); ctx.quadraticCurveTo(x + 120, 20, x + 240, 160); ctx.lineTo(x + 240, 480);
        ctx.lineTo(x + 210, 480); ctx.lineTo(x + 210, 180); ctx.quadraticCurveTo(x + 120, 70, x + 30, 180); ctx.lineTo(x + 30, 480); ctx.closePath(); ctx.fill();
      }
      break;
  }
  const vig = ctx.createRadialGradient(640, 400, 260, 640, 400, 820);
  vig.addColorStop(0, 'rgba(0,0,0,0)'); vig.addColorStop(1, 'rgba(0,0,0,0.65)');
  ctx.fillStyle = vig; ctx.fillRect(0, 0, 1280, 720);
  return c;
}

/** Boden 1024×420: ovale Plattform mit Steinringen und dunkler Kante (Tiefe). */
function paintFloor(def: ArenaDef): HTMLCanvasElement | null {
  const made = canvas(1024, 420);
  if (!made) return null;
  const [c, ctx] = made;
  const { colors } = def;
  ctx.save(); ctx.translate(512, 200); ctx.scale(1, 0.38);
  ctx.fillStyle = colors.floorEdge; ctx.beginPath(); ctx.arc(0, 40, 500, 0, Math.PI * 2); ctx.fill();
  const g = ctx.createRadialGradient(0, -40, 40, 0, 0, 500);
  g.addColorStop(0, colors.floor); g.addColorStop(1, colors.floorEdge);
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 490, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.28)'; ctx.lineWidth = 5;
  for (const rad of [160, 300, 430]) { ctx.beginPath(); ctx.arc(0, 0, rad, 0, Math.PI * 2); ctx.stroke(); }
  for (let i = 0; i < 24; i++) {
    const ang = (i / 24) * Math.PI * 2;
    ctx.beginPath(); ctx.moveTo(Math.cos(ang) * 160, Math.sin(ang) * 160); ctx.lineTo(Math.cos(ang) * 490, Math.sin(ang) * 490); ctx.stroke();
  }
  ctx.restore();
  return c;
}

/** Eigene Kampfkreise der Arenen aus Teil D (arenaThemes/<key>.ts); die Trainingsarena behält den Gate-Kreis. */
const ARENA_CIRCLES: Partial<Record<ArenaKey, () => HTMLCanvasElement | null>> = {
  library: paintLibraryCircle,
  courtyard: paintCourtyardCircle,
  archive: paintArchiveCircle,
};

/** Kampfkreis 512×512 (weiß auf transparent, im Spiel in der Runenfarbe getönt): Ringe und eigene Runenzeichen. */
function paintCircle(def: ArenaDef): HTMLCanvasElement | null {
  const made = canvas(512, 512);
  if (!made) return null;
  const [c, ctx] = made;
  ctx.translate(256, 256);
  ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.shadowColor = 'rgba(255,255,255,0.8)'; ctx.shadowBlur = 10;
  ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(0, 0, 240, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(0, 0, 212, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, 120, 0, Math.PI * 2); ctx.stroke();
  // Zwei verschränkte Dreiecke als Stern, dazwischen Runen (kurze Striche, Haken, Punkte – eigene Zeichen).
  for (const off of [0, Math.PI]) {
    ctx.beginPath();
    for (let k = 0; k <= 3; k++) { const a = off + (k / 3) * Math.PI * 2 - Math.PI / 2; const fn = k === 0 ? 'moveTo' : 'lineTo'; ctx[fn](Math.cos(a) * 205, Math.sin(a) * 205); }
    ctx.stroke();
  }
  const r = rng(def.key.charCodeAt(0) * 31);
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    ctx.save(); ctx.rotate(a); ctx.translate(0, -226);
    ctx.lineWidth = 2.5; ctx.beginPath();
    ctx.moveTo(-6, -7); ctx.lineTo(-6 + r() * 12, 7);
    if (r() > 0.4) { ctx.moveTo(6, -7); ctx.lineTo(6, 3 + r() * 4); }
    if (r() > 0.5) { ctx.moveTo(-6, 0); ctx.lineTo(6, -2); }
    ctx.stroke();
    ctx.restore();
  }
  return c;
}

/** Schwebender Kristall 48×96 (weiß/hell, im Spiel getönt). */
function paintCrystal(): HTMLCanvasElement | null {
  const made = canvas(48, 96);
  if (!made) return null;
  const [c, ctx] = made;
  const g = ctx.createLinearGradient(8, 0, 40, 96);
  g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.5, 'rgba(220,220,255,0.75)'); g.addColorStop(1, 'rgba(160,160,220,0.6)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.moveTo(24, 2); ctx.lineTo(42, 40); ctx.lineTo(24, 94); ctx.lineTo(6, 40); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(24, 2); ctx.lineTo(24, 94); ctx.moveTo(6, 40); ctx.lineTo(42, 40); ctx.stroke();
  return c;
}
