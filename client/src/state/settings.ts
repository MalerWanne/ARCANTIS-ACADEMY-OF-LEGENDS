import { create } from 'zustand';

export interface Settings {
  musicVolume: number;      // 0–100
  sfxVolume: number;        // 0–100
  graphics: 'low' | 'medium' | 'high';
  effects: 'low' | 'medium' | 'high';
  reducedMotion: boolean;
  powerSaver: boolean;
  shortAnimations: boolean;
}

const KEY = 'arcantis.settings.v1';

export const DEFAULT_SETTINGS: Settings = {
  musicVolume: 60,
  sfxVolume: 70,
  graphics: 'high',
  effects: 'high',
  reducedMotion: typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches,
  powerSaver: false,
  shortAnimations: false,
};

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) } : DEFAULT_SETTINGS;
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
    const values: Record<string, unknown> = { ...get() };
    delete values.update;
    delete values.reset;
    localStorage.setItem(KEY, JSON.stringify(values));
  },
  reset: () => {
    localStorage.removeItem(KEY);
    set(DEFAULT_SETTINGS);
  },
}));

/** Effektive Partikelanzahl abhängig von Qualität und Energiesparmodus. */
export function particleBudget(s: Pick<Settings, 'effects' | 'powerSaver' | 'reducedMotion'>): number {
  if (s.reducedMotion) return 0;
  const base = s.effects === 'high' ? 90 : s.effects === 'medium' ? 45 : 15;
  return s.powerSaver ? Math.round(base / 3) : base;
}

/** Qualitätsstufe der lebendigen Umgebung: Energiesparmodus und niedrige Effekte halbieren die Partikel. */
export function ambienceQuality(s: Pick<Settings, 'effects' | 'powerSaver'>): 'low' | 'high' {
  return s.powerSaver || s.effects === 'low' ? 'low' : 'high';
}
