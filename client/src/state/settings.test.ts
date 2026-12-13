import { describe, expect, it } from 'vitest';
import { particleBudget } from './settings';

describe('particleBudget', () => {
  it('respektiert reduzierte Bewegung und Energiesparmodus', () => {
    expect(particleBudget({ effects: 'high', powerSaver: false, reducedMotion: true })).toBe(0);
    expect(particleBudget({ effects: 'high', powerSaver: false, reducedMotion: false })).toBe(90);
    expect(particleBudget({ effects: 'high', powerSaver: true, reducedMotion: false })).toBe(30);
    expect(particleBudget({ effects: 'low', powerSaver: false, reducedMotion: false })).toBe(15);
  });
});
