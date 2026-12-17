// Grafikprofile Niedrig/Hoch/Ultra (Spezifikation M3, Abschnitt 6.5). Reine Funktionen: Szene, Umgebung und Audio
// lesen nur profileParams(); der Energiesparmodus erzwingt Niedrig, reduzierte Bewegung schaltet Bewegung ab.
import { create } from 'zustand';

export type GraphicsProfile = 'low' | 'high' | 'ultra';
/** Einstellung: 'auto' = Automatik (Start bei 'high', höchstens ein Abstieg je Karte, autoQuality.ts). */
export type GraphicsSetting = 'auto' | GraphicsProfile;

export interface ProfileParams {
  /** Faktor auf die CSS-Pixel der Leinwand (Niedrig 0,75 → weniger Pixel, vom Browser hochskaliert). */
  resolutionScale: number;
  /** Obergrenze für das Gerätepixelverhältnis. */
  dprCap: number;
  /** Höchstzahl gleichzeitig lebender Partikel aller Emitter der Szene (0 = keine Partikel). */
  particles: number;
  /** Lichtquellen der Karte mit eigenem Lichtfleck, Schein und Flackern; die übrigen sind statisch in den Boden gebacken. */
  dynamicLights: number;
  /** blob = nur Kontaktschatten; soft = dazu Schlagschatten weg vom nächsten Licht; dynamic = wie soft (Ultra). */
  shadows: 'blob' | 'soft' | 'dynamic';
  /** Fahnen, wiegende Bäume, schwebende Kristalle, Bildfolgen, Lichtflackern, Glitzern. */
  backgroundAnimation: boolean;
  /** Arten dekorativer Kreaturen über Außenkarten (Infinity = alle). */
  creatures: number;
  reverb: 'off' | 'light' | 'full';
  /** Kamerawackeln und Zeitlupe (Kampf, ab M3-B). */
  cameraShake: boolean;
  slowMotion: boolean;
}

export const PROFILES: readonly GraphicsProfile[] = ['low', 'high', 'ultra'];
export const SETTINGS_OPTIONS: readonly GraphicsSetting[] = ['auto', 'low', 'high', 'ultra'];

export const PROFILE_LABELS: Record<GraphicsSetting, string> = { auto: 'Automatisch', low: 'Niedrig', high: 'Hoch', ultra: 'Ultra' };

/** Kurze Erklärung je Auswahl im Einstellungsmenü. */
export const PROFILE_HINTS: Record<GraphicsSetting, string> = {
  auto: 'Beginnt mit „Hoch“. Läuft eine Karte in den ersten 10 Sekunden zu langsam, wird einmal eine Stufe gesenkt.',
  low: 'Geringere Auflösung, wenige Partikel, statisches Licht, keine Hintergrundanimation – für schwache Geräte und lange Akkulaufzeit.',
  high: 'Volle Auflösung (bis 1,5-fache Pixeldichte), bis zu 6 lebendige Lichter, leichter Hall.',
  ultra: 'Höchste Pixeldichte (bis 2-fach), alle Lichter und Kreaturen, voller Hall – für starke Geräte.',
};

const BASE: Record<GraphicsProfile, ProfileParams> = {
  low: {
    resolutionScale: 0.75, dprCap: 1, particles: 15, dynamicLights: 0, shadows: 'blob',
    backgroundAnimation: false, creatures: 0, reverb: 'off', cameraShake: false, slowMotion: false,
  },
  high: {
    resolutionScale: 1, dprCap: 1.5, particles: 60, dynamicLights: 6, shadows: 'soft',
    backgroundAnimation: true, creatures: 2, reverb: 'light', cameraShake: false, slowMotion: false,
  },
  ultra: {
    resolutionScale: 1, dprCap: 2, particles: 120, dynamicLights: Infinity, shadows: 'dynamic',
    backgroundAnimation: true, creatures: Infinity, reverb: 'full', cameraShake: true, slowMotion: true,
  },
};

export function profileParams(s: { profile: GraphicsProfile; powerSaver: boolean; reducedMotion: boolean }): ProfileParams {
  const p = { ...BASE[s.powerSaver ? 'low' : s.profile] };
  if (s.reducedMotion) {
    // Wie bisher: keine Partikel, keine Hintergrundbewegung, keine Kreaturen; dazu kein Shake, keine Zeitlupe.
    p.particles = 0;
    p.backgroundAnimation = false;
    p.creatures = 0;
    p.cameraShake = false;
    p.slowMotion = false;
  }
  return p;
}

/** Tatsächliches Verhältnis Leinwandpixel / CSS-Pixel: min(DPR, Obergrenze) × Auflösungsfaktor. */
export function renderPixelRatio(p: Pick<ProfileParams, 'dprCap' | 'resolutionScale'>, devicePixelRatio: number): number {
  const dpr = devicePixelRatio > 0 ? devicePixelRatio : 1;
  return Math.min(dpr, p.dprCap) * p.resolutionScale;
}

/** Bildratenbegrenzung der Welt: Energiesparen halbiert auf 30 Bilder/s, sonst keine (0). */
export function frameLimit(s: { powerSaver: boolean }): number {
  return s.powerSaver ? 30 : 0;
}

export function lowerProfile(p: GraphicsProfile): GraphicsProfile | null {
  return p === 'ultra' ? 'high' : p === 'high' ? 'low' : null;
}

/** Profil, das tatsächlich gilt: Energiesparen → Niedrig; Automatisch → automatisch ermittelte Stufe. */
export function effectiveProfile(s: { graphicsProfile: GraphicsSetting; powerSaver: boolean }, autoProfile: GraphicsProfile): GraphicsProfile {
  if (s.powerSaver) return 'low';
  return s.graphicsProfile === 'auto' ? autoProfile : s.graphicsProfile;
}

const isSetting = (v: unknown): v is GraphicsSetting => typeof v === 'string' && (SETTINGS_OPTIONS as readonly string[]).includes(v);
const OLD_RANK: Record<string, number> = { low: 0, medium: 1, high: 2 };
const OLD_TO_NEW: GraphicsSetting[] = ['low', 'high', 'auto'];

/**
 * Grafik-Einstellung aus gespeicherten Daten. Gültiges `graphicsProfile` gilt; sonst Übernahme aus 0.3.0
 * (`graphics`/`effects`: low → Niedrig, medium → Hoch, high → Automatisch; abweichend → die sparsamere Stufe);
 * alles andere → Automatisch.
 */
export function migrateGraphicsSetting(raw: unknown): GraphicsSetting {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'auto';
  const o = raw as Record<string, unknown>;
  if (isSetting(o.graphicsProfile)) return o.graphicsProfile;
  let rank: number | null = null;
  for (const v of [o.graphics, o.effects]) {
    if (typeof v === 'string' && Object.prototype.hasOwnProperty.call(OLD_RANK, v)) rank = Math.min(rank ?? 2, OLD_RANK[v]!);
  }
  return rank === null ? 'auto' : OLD_TO_NEW[rank]!;
}

/**
 * Verteilt ein Partikelbudget anteilig auf Emitter-Obergrenzen. Unter dem Budget unverändert; darüber abgerundet
 * anteilig, der Rest nach den größten Nachkommaanteilen – die Summe ist dann genau das Budget.
 */
export function distributeParticles(requests: readonly number[], budget: number): number[] {
  const req = requests.map((r) => (Number.isFinite(r) && r > 0 ? Math.floor(r) : 0));
  const sum = req.reduce((a, b) => a + b, 0);
  const total = Math.max(0, Math.floor(budget));
  if (sum <= total) return req;
  const k = total / sum;
  const caps = req.map((r) => Math.floor(r * k));
  let rest = total - caps.reduce((a, b) => a + b, 0);
  const order = req.map((r, i) => ({ i, frac: r * k - caps[i]! })).filter((e) => req[e.i]! > 0).sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const e of order) {
    if (rest <= 0) break;
    caps[e.i]!++;
    rest--;
  }
  return caps;
}

/** Automatisch ermittelte Stufe dieser Sitzung (nicht gespeichert: jede Sitzung beginnt bei 'high'). */
interface AutoProfileStore { autoProfile: GraphicsProfile; setAutoProfile: (p: GraphicsProfile) => void }
export const useAutoProfile = create<AutoProfileStore>((set) => ({
  autoProfile: 'high',
  setAutoProfile: (autoProfile) => set({ autoProfile }),
}));
