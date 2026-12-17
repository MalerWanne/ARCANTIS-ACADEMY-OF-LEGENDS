import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, parseSettings } from './settings';

describe('parseSettings', () => {
  it('Standard: Profil „Automatisch“', () => {
    expect(DEFAULT_SETTINGS.graphicsProfile).toBe('auto');
    expect(parseSettings({}).graphicsProfile).toBe('auto');
  });

  it('übernimmt alte Einstellungen aus 0.3.0 und ergänzt fehlende Felder', () => {
    const old = { musicVolume: 20, sfxVolume: 0, graphics: 'medium', effects: 'medium', reducedMotion: true, powerSaver: true, shortAnimations: false };
    const s = parseSettings(old);
    expect(s).toEqual({ musicVolume: 20, sfxVolume: 0, graphicsProfile: 'high', reducedMotion: true, powerSaver: true, shortAnimations: false });
    expect(s).not.toHaveProperty('graphics');
    expect(s).not.toHaveProperty('effects');
    expect(parseSettings({ graphics: 'low', effects: 'low' }).graphicsProfile).toBe('low');
    expect(parseSettings({ graphics: 'high', effects: 'high' }).graphicsProfile).toBe('auto');
  });

  it('kaputte Werte fallen auf den Standard zurück, ohne Absturz', () => {
    const s = parseSettings({ musicVolume: 'laut', sfxVolume: 500, graphicsProfile: 'mega', reducedMotion: 'ja', powerSaver: 1 });
    expect(s.musicVolume).toBe(DEFAULT_SETTINGS.musicVolume);
    expect(s.sfxVolume).toBe(100);
    expect(s.graphicsProfile).toBe('auto');
    expect(s.reducedMotion).toBe(DEFAULT_SETTINGS.reducedMotion);
    expect(s.powerSaver).toBe(false);
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings([1, 2, 3])).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('x')).toEqual(DEFAULT_SETTINGS);
  });
});
