import { describe, expect, it } from 'vitest';
import {
  distributeParticles, effectiveProfile, lowerProfile, migrateGraphicsSetting, profileParams, renderPixelRatio,
  type GraphicsProfile,
} from './graphicsProfile';

const plain = (profile: GraphicsProfile) => profileParams({ profile, powerSaver: false, reducedMotion: false });

describe('profileParams', () => {
  it('Niedrig: 0,75 × CSS-Pixel, DPR ≤ 1, 15 Partikel, keine dynamischen Lichter, Blob-Schatten, nichts im Hintergrund, kein Hall', () => {
    expect(plain('low')).toEqual({
      resolutionScale: 0.75, dprCap: 1, particles: 15, dynamicLights: 0, shadows: 'blob',
      backgroundAnimation: false, creatures: 0, reverb: 'off', cameraShake: false, slowMotion: false,
    });
  });

  it('Hoch: DPR ≤ 1,5, 60 Partikel, ≤ 6 Lichter, weiche Schatten, Hintergrund an, ≤ 2 Kreaturen, leichter Hall', () => {
    expect(plain('high')).toEqual({
      resolutionScale: 1, dprCap: 1.5, particles: 60, dynamicLights: 6, shadows: 'soft',
      backgroundAnimation: true, creatures: 2, reverb: 'light', cameraShake: false, slowMotion: false,
    });
  });

  it('Ultra: DPR ≤ 2, 120 Partikel, alle Lichter, alle Kreaturen, voller Hall, Shake und Zeitlupe', () => {
    expect(plain('ultra')).toEqual({
      resolutionScale: 1, dprCap: 2, particles: 120, dynamicLights: Infinity, shadows: 'dynamic',
      backgroundAnimation: true, creatures: Infinity, reverb: 'full', cameraShake: true, slowMotion: true,
    });
  });

  it('Energiesparen erzwingt die Niedrig-Werte unabhängig vom Profil', () => {
    for (const profile of ['low', 'high', 'ultra'] as const) {
      expect(profileParams({ profile, powerSaver: true, reducedMotion: false }), profile).toEqual(plain('low'));
    }
  });

  it('reduzierte Bewegung schaltet Shake, Zeitlupe, Partikel, Hintergrundanimation und Kreaturen ab – Auflösung und Lichter bleiben', () => {
    for (const profile of ['low', 'high', 'ultra'] as const) {
      const p = profileParams({ profile, powerSaver: false, reducedMotion: true });
      expect(p.cameraShake, profile).toBe(false);
      expect(p.slowMotion, profile).toBe(false);
      expect(p.particles, profile).toBe(0);
      expect(p.backgroundAnimation, profile).toBe(false);
      expect(p.creatures, profile).toBe(0);
      expect(p.dprCap, profile).toBe(plain(profile).dprCap);
      expect(p.dynamicLights, profile).toBe(plain(profile).dynamicLights);
    }
  });
});

describe('renderPixelRatio', () => {
  it('Gerätepixelverhältnis gedeckelt und mit dem Auflösungsfaktor multipliziert', () => {
    expect(renderPixelRatio(plain('low'), 3)).toBe(0.75);
    expect(renderPixelRatio(plain('low'), 1)).toBe(0.75);
    expect(renderPixelRatio(plain('high'), 3)).toBe(1.5);
    expect(renderPixelRatio(plain('high'), 1)).toBe(1);
    expect(renderPixelRatio(plain('ultra'), 2.625)).toBe(2);
    expect(renderPixelRatio(plain('ultra'), 0)).toBe(1);
  });
});

describe('effectiveProfile', () => {
  it('Automatisch nutzt die automatisch ermittelte Stufe, manuelle Profile gelten unverändert, Energiesparen → Niedrig', () => {
    expect(effectiveProfile({ graphicsProfile: 'auto', powerSaver: false }, 'high')).toBe('high');
    expect(effectiveProfile({ graphicsProfile: 'auto', powerSaver: false }, 'low')).toBe('low');
    expect(effectiveProfile({ graphicsProfile: 'ultra', powerSaver: false }, 'low')).toBe('ultra');
    expect(effectiveProfile({ graphicsProfile: 'ultra', powerSaver: true }, 'high')).toBe('low');
  });

  it('lowerProfile: Ultra → Hoch → Niedrig → keins', () => {
    expect(lowerProfile('ultra')).toBe('high');
    expect(lowerProfile('high')).toBe('low');
    expect(lowerProfile('low')).toBeNull();
  });
});

describe('migrateGraphicsSetting (alte Einstellungen aus 0.3.0)', () => {
  it("'low' → Niedrig, 'medium' → Hoch, 'high' → Automatisch", () => {
    expect(migrateGraphicsSetting({ graphics: 'low', effects: 'low' })).toBe('low');
    expect(migrateGraphicsSetting({ graphics: 'medium', effects: 'medium' })).toBe('high');
    expect(migrateGraphicsSetting({ graphics: 'high', effects: 'high' })).toBe('auto');
  });

  it('bei abweichenden alten Werten gilt die sparsamere Stufe', () => {
    expect(migrateGraphicsSetting({ graphics: 'high', effects: 'low' })).toBe('low');
    expect(migrateGraphicsSetting({ graphics: 'medium', effects: 'high' })).toBe('high');
    expect(migrateGraphicsSetting({ effects: 'medium' })).toBe('high');
  });

  it('ein gültiges neues Feld hat Vorrang', () => {
    expect(migrateGraphicsSetting({ graphicsProfile: 'ultra', graphics: 'low' })).toBe('ultra');
    expect(migrateGraphicsSetting({ graphicsProfile: 'auto' })).toBe('auto');
  });

  it('Müll und fehlende Werte → Automatisch, ohne Absturz', () => {
    expect(migrateGraphicsSetting({})).toBe('auto');
    expect(migrateGraphicsSetting(null)).toBe('auto');
    expect(migrateGraphicsSetting('kaputt')).toBe('auto');
    expect(migrateGraphicsSetting([1, 2])).toBe('auto');
    expect(migrateGraphicsSetting({ graphicsProfile: 'mega', graphics: 42, effects: { x: 1 } })).toBe('auto');
    expect(migrateGraphicsSetting({ graphicsProfile: '__proto__' })).toBe('auto');
  });
});

describe('distributeParticles', () => {
  it('unter dem Budget bleibt alles unverändert', () => {
    expect(distributeParticles([10, 5, 6], 60)).toEqual([10, 5, 6]);
  });

  it('über dem Budget: anteilig gekürzt, Summe genau das Budget, größte Reste zuerst', () => {
    const caps = distributeParticles([90, 40, 10, 6, 6], 15);
    expect(caps.reduce((a, b) => a + b, 0)).toBe(15);
    expect(caps[0]).toBeGreaterThan(caps[1]!);
    for (const c of caps) expect(c).toBeGreaterThanOrEqual(0);
  });

  it('Budget 0 → alles 0; ungültige Wünsche zählen nicht', () => {
    expect(distributeParticles([10, 20], 0)).toEqual([0, 0]);
    expect(distributeParticles([0, -3, 10], 5)).toEqual([0, 0, 5]);
  });
});
