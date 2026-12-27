import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, parseSettings, playbackSpeed, speedChoice, speedPatch } from './settings';

describe('parseSettings', () => {
  it('Standard: Profil „Automatisch“', () => {
    expect(DEFAULT_SETTINGS.graphicsProfile).toBe('auto');
    expect(parseSettings({}).graphicsProfile).toBe('auto');
  });

  it('übernimmt alte Einstellungen aus 0.3.0 und ergänzt fehlende Felder', () => {
    const old = { musicVolume: 20, sfxVolume: 0, graphics: 'medium', effects: 'medium', reducedMotion: true, powerSaver: true, shortAnimations: false };
    const s = parseSettings(old);
    expect(s).toEqual({ musicVolume: 20, sfxVolume: 0, graphicsProfile: 'high', reducedMotion: true, powerSaver: true, shortAnimations: false, battleSpeed: 1 });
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

describe('Kampfgeschwindigkeit 1× / 2× / Kurz (Task 26)', () => {
  it('liest battleSpeed (nur 1 oder 2), Standard 1×', () => {
    expect(DEFAULT_SETTINGS.battleSpeed).toBe(1);
    expect(parseSettings({ battleSpeed: 2 }).battleSpeed).toBe(2);
    expect(parseSettings({ battleSpeed: 3 }).battleSpeed).toBe(1);
    expect(parseSettings({ battleSpeed: '2' }).battleSpeed).toBe(1);
  });

  it('„Kurz“ = shortAnimations und hat Vorrang; 1×/2× schalten Kurz ab', () => {
    expect(playbackSpeed({ shortAnimations: false, battleSpeed: 1 })).toBe(1);
    expect(playbackSpeed({ shortAnimations: false, battleSpeed: 2 })).toBe(2);
    expect(playbackSpeed({ shortAnimations: true, battleSpeed: 2 })).toBe('short');
    expect(speedChoice({ shortAnimations: true, battleSpeed: 1 })).toBe('short');
    expect(speedChoice({ shortAnimations: false, battleSpeed: 2 })).toBe('2');
    expect(speedPatch('short')).toEqual({ shortAnimations: true });
    expect(speedPatch('2')).toEqual({ shortAnimations: false, battleSpeed: 2 });
    expect(speedPatch('1')).toEqual({ shortAnimations: false, battleSpeed: 1 });
    // Rundlauf: jede Auswahl ergibt wieder sich selbst.
    for (const c of ['1', '2', 'short'] as const) expect(speedChoice({ ...DEFAULT_SETTINGS, battleSpeed: 2, ...speedPatch(c) })).toBe(c);
  });
});
