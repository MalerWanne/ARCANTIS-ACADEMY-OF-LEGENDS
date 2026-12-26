import { describe, expect, it } from 'vitest';
import { TRANSITION_STEPS, transitionDuration, transitionTimeline } from './transition';

describe('transitionTimeline (Spec §8.1)', () => {
  it('voll: alle sieben Schritte in Spec-Reihenfolge, Ende bei 2200 ms', () => {
    const t = transitionTimeline({ short: false, reducedMotion: false });
    expect(t.map((s) => s.step)).toEqual(['rune', 'wave', 'zoom', 'darken', 'arena', 'glide', 'banner']);
    expect(transitionDuration(t)).toBe(2200);
  });

  it('kurz: dieselben Schritte, Ende bei 800 ms', () => {
    const t = transitionTimeline({ short: true, reducedMotion: false });
    expect(t.map((s) => s.step)).toEqual([...TRANSITION_STEPS]);
    expect(transitionDuration(t)).toBe(800);
  });

  it('reduzierte Bewegung: nur Blende (keine Runen, Welle, Kamerafahrt, Gleiten) – Banner bleibt als Information', () => {
    for (const short of [false, true]) {
      const t = transitionTimeline({ short, reducedMotion: true });
      expect(t.map((s) => s.step)).toEqual(['arena', 'banner']);
      expect(transitionDuration(t)).toBeLessThanOrEqual(800);
    }
  });

  it('Schritte beginnen in aufsteigender Reihenfolge, keine negative Zeit oder Dauer', () => {
    for (const short of [false, true]) {
      for (const reducedMotion of [false, true]) {
        const t = transitionTimeline({ short, reducedMotion });
        t.forEach((s, i) => {
          expect(s.at).toBeGreaterThanOrEqual(0);
          expect(s.dur).toBeGreaterThan(0);
          if (i > 0) expect(s.at).toBeGreaterThanOrEqual(t[i - 1]!.at);
        });
      }
    }
  });

  it('gibt Kopien zurück: Änderungen am Ergebnis wirken nicht auf den nächsten Aufruf', () => {
    const a = transitionTimeline({ short: false, reducedMotion: false });
    a[0]!.dur = 99999;
    expect(transitionTimeline({ short: false, reducedMotion: false })[0]!.dur).not.toBe(99999);
  });
});
