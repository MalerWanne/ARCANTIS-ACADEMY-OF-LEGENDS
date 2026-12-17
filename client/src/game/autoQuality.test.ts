import { describe, expect, it } from 'vitest';
import { AutoQuality, autoDowngradeText } from './autoQuality';
import type { GraphicsProfile } from '../state/graphicsProfile';

/** Speist gleichmäßig fps-Werte im Abstand von 500 ms von startMs bis endMs (inklusive). */
function feed(q: AutoQuality, fps: number, startMs: number, endMs: number): void {
  for (let t = startMs; t <= endMs; t += 500) q.sample(fps, t);
}

describe('AutoQuality', () => {
  it('Median 27 in den ersten 10 s → genau ein Abstieg (Hoch → Niedrig)', () => {
    const calls: GraphicsProfile[] = [];
    const q = new AutoQuality((to) => calls.push(to));
    q.reset();
    feed(q, 27, 1000, 30000);
    expect(calls).toEqual(['low']);
  });

  it('Median 29 → kein Abstieg', () => {
    const calls: GraphicsProfile[] = [];
    const q = new AutoQuality((to) => calls.push(to));
    q.reset();
    feed(q, 29, 0, 30000);
    expect(calls).toEqual([]);
  });

  it('Median entscheidet, nicht einzelne Ausreißer', () => {
    const calls: GraphicsProfile[] = [];
    const q = new AutoQuality((to) => calls.push(to));
    q.reset();
    for (let t = 0; t <= 10000; t += 500) q.sample(t < 3000 ? 5 : 40, t);
    q.sample(40, 10500);
    expect(calls).toEqual([]);
  });

  it('nach 10 s löst eine niedrige Bildrate keinen Abstieg mehr aus', () => {
    const calls: GraphicsProfile[] = [];
    const q = new AutoQuality((to) => calls.push(to));
    q.reset();
    feed(q, 50, 0, 10000);
    feed(q, 10, 10500, 40000);
    expect(calls).toEqual([]);
  });

  it('Ultra → Hoch → Niedrig nur über zwei Karten (reset je Karte)', () => {
    const calls: GraphicsProfile[] = [];
    const q = new AutoQuality((to) => calls.push(to), 'ultra');
    q.reset();
    feed(q, 12, 0, 30000);
    expect(calls).toEqual(['high']);
    // Selbe Karte: kein zweiter Abstieg.
    feed(q, 12, 30500, 60000);
    expect(calls).toEqual(['high']);
    // Nächste Karte.
    q.reset();
    feed(q, 12, 70000, 90000);
    expect(calls).toEqual(['high', 'low']);
    // Niedrig ist die unterste Stufe.
    q.reset();
    feed(q, 5, 100000, 120000);
    expect(calls).toEqual(['high', 'low']);
  });

  it('zu wenige Messwerte im Fenster (z. B. Tab im Hintergrund) → keine Entscheidung', () => {
    const calls: GraphicsProfile[] = [];
    const q = new AutoQuality((to) => calls.push(to));
    q.reset();
    q.sample(5, 0);
    q.sample(5, 12000);
    expect(calls).toEqual([]);
  });

  it('ohne reset() wird nicht gemessen; reset(profile) übernimmt die aktuelle Stufe', () => {
    const calls: GraphicsProfile[] = [];
    const q = new AutoQuality((to) => calls.push(to));
    feed(q, 10, 0, 20000);
    expect(calls).toEqual([]);
    q.reset('ultra');
    feed(q, 10, 30000, 50000);
    expect(calls).toEqual(['high']);
  });

  it('Hinweistext nennt das neue Profil', () => {
    expect(autoDowngradeText('high')).toBe('Grafik automatisch auf ‚Hoch‘ gesenkt, um flüssig zu bleiben.');
    expect(autoDowngradeText('low')).toBe('Grafik automatisch auf ‚Niedrig‘ gesenkt, um flüssig zu bleiben.');
  });
});
