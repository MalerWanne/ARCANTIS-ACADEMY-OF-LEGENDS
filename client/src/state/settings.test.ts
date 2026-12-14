import { describe, expect, it } from 'vitest';
import { ambienceQuality, particleBudget } from './settings';

describe('particleBudget', () => {
  it('respektiert reduzierte Bewegung und Energiesparmodus', () => {
    expect(particleBudget({ effects: 'high', powerSaver: false, reducedMotion: true })).toBe(0);
    expect(particleBudget({ effects: 'high', powerSaver: false, reducedMotion: false })).toBe(90);
    expect(particleBudget({ effects: 'high', powerSaver: true, reducedMotion: false })).toBe(30);
    expect(particleBudget({ effects: 'low', powerSaver: false, reducedMotion: false })).toBe(15);
  });
});

describe('ambienceQuality', () => {
  it("Energiesparmodus und niedrige Effekte nutzen 'low'", () => {
    expect(ambienceQuality({ effects: 'high', powerSaver: false })).toBe('high');
    expect(ambienceQuality({ effects: 'medium', powerSaver: false })).toBe('high');
    expect(ambienceQuality({ effects: 'high', powerSaver: true })).toBe('low');
    expect(ambienceQuality({ effects: 'low', powerSaver: false })).toBe('low');
  });
});
