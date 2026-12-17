import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { effectiveProfile, migrateGraphicsSetting, profileParams, useAutoProfile, type GraphicsProfile, type GraphicsSetting, type ProfileParams } from './graphicsProfile';

export interface Settings {
  musicVolume: number;      // 0–100
  sfxVolume: number;        // 0–100
  /** Grafikprofil (graphicsProfile.ts); ersetzt seit 0.4.0 die Stufen `graphics`/`effects`. */
  graphicsProfile: GraphicsSetting;
  reducedMotion: boolean;
  /** Energiesparmodus: erzwingt „Niedrig“ und begrenzt die Welt auf 30 Bilder/s. */
  powerSaver: boolean;
  shortAnimations: boolean;
}

export const SETTINGS_KEY = 'arcantis.settings.v1';

export const DEFAULT_SETTINGS: Settings = {
  musicVolume: 60,
  sfxVolume: 70,
  graphicsProfile: 'auto',
  reducedMotion: typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches,
  powerSaver: false,
  shortAnimations: false,
};

const volume = (v: unknown, def: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(100, Math.max(0, Math.round(v))) : def);
const flag = (v: unknown, def: boolean) => (typeof v === 'boolean' ? v : def);

/**
 * Gespeicherte Einstellungen lesen (Schlüssel bleibt `arcantis.settings.v1`): unbekannte oder kaputte Werte fallen
 * auf den Standard zurück, fehlende Felder werden ergänzt, alte Grafikstufen (0.3.0) übernommen (migrateGraphicsSetting).
 */
export function parseSettings(raw: unknown): Settings {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return {
    musicVolume: volume(o.musicVolume, DEFAULT_SETTINGS.musicVolume),
    sfxVolume: volume(o.sfxVolume, DEFAULT_SETTINGS.sfxVolume),
    graphicsProfile: migrateGraphicsSetting(o),
    reducedMotion: flag(o.reducedMotion, DEFAULT_SETTINGS.reducedMotion),
    powerSaver: flag(o.powerSaver, DEFAULT_SETTINGS.powerSaver),
    shortAnimations: flag(o.shortAnimations, DEFAULT_SETTINGS.shortAnimations),
  };
}

function load(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return raw ? parseSettings(JSON.parse(raw)) : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

interface SettingsStore extends Settings {
  update: (patch: Partial<Settings>) => void;
  reset: () => void;
}

export const useSettings = create<SettingsStore>((set, get) => ({
  ...load(),
  update: (patch) => {
    set(patch);
    const s = get();
    const values: Settings = {
      musicVolume: s.musicVolume, sfxVolume: s.sfxVolume, graphicsProfile: s.graphicsProfile,
      reducedMotion: s.reducedMotion, powerSaver: s.powerSaver, shortAnimations: s.shortAnimations,
    };
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(values)); } catch { /* Speicher voll/gesperrt: nur diese Sitzung */ }
  },
  reset: () => {
    try { localStorage.removeItem(SETTINGS_KEY); } catch { /* nichts */ }
    set(DEFAULT_SETTINGS);
  },
}));

export interface ActiveGraphics {
  /** Gewählte Einstellung (auch 'auto'). */
  setting: GraphicsSetting;
  /** Tatsächlich geltendes Profil (Energiesparen → 'low', Automatisch → ermittelte Stufe). */
  profile: GraphicsProfile;
  params: ProfileParams;
}

export function activeGraphics(s: Pick<Settings, 'graphicsProfile' | 'powerSaver' | 'reducedMotion'>, autoProfile: GraphicsProfile): ActiveGraphics {
  const profile = effectiveProfile(s, autoProfile);
  return { setting: s.graphicsProfile, profile, params: profileParams({ profile, powerSaver: s.powerSaver, reducedMotion: s.reducedMotion }) };
}

/** Aktuell geltendes Profil außerhalb von React (z. B. Fehlerprotokoll). */
export function currentGraphics(): ActiveGraphics {
  return activeGraphics(useSettings.getState(), useAutoProfile.getState().autoProfile);
}

/** React-Hook: geltendes Profil und seine Parameter; ändert sich nur, wenn sich eine Eingabe ändert. */
export function useActiveGraphics(): ActiveGraphics {
  const s = useSettings(useShallow((x) => ({ graphicsProfile: x.graphicsProfile, powerSaver: x.powerSaver, reducedMotion: x.reducedMotion })));
  const auto = useAutoProfile((x) => x.autoProfile);
  return activeGraphics(s, auto);
}
