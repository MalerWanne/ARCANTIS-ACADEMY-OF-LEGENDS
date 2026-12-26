import { describe, expect, it } from 'vitest';
import { cardBox, fanLayout, fanBounds, HAND_MAX_SHARE, MIN_TOUCH } from './fan';

const VIEWPORTS: [number, number][] = [[667, 375], [740, 360], [844, 390], [932, 430], [1180, 820], [1920, 1080]];

describe('fanLayout', () => {
  for (const [w, h] of VIEWPORTS) {
    for (const n of [1, 3, 5, 6]) {
      it(`${w}×${h}, ${n} Karten: ganz im Bild, höchstens 28 % der Höhe, Touch-Ziele ≥ 44 px`, () => {
        const lay = fanLayout(n, w, h);
        expect(lay).toHaveLength(n);
        const b = fanBounds(lay, w, h);
        expect(b.top).toBeGreaterThanOrEqual(h * (1 - HAND_MAX_SHARE) - 0.5);
        expect(b.bottom).toBeLessThanOrEqual(h);
        expect(b.left).toBeGreaterThanOrEqual(0);
        expect(b.right).toBeLessThanOrEqual(w);
        const box = cardBox(w, h);
        expect(box.h).toBeGreaterThanOrEqual(MIN_TOUCH);
        // Sichtbare Breite je Karte (Abstand zur rechten Nachbarin; die letzte ist ganz sichtbar).
        for (let i = 0; i + 1 < n; i++) {
          const a = lay[i]!, c = lay[i + 1]!;
          expect(c.x - a.x).toBeGreaterThanOrEqual(MIN_TOUCH);
        }
        for (const p of lay) {
          expect(box.h * p.scale).toBeGreaterThanOrEqual(MIN_TOUCH);
          expect(Number.isFinite(p.x + p.y + p.rot + p.scale)).toBe(true);
          expect(Math.abs(p.rot)).toBeLessThanOrEqual(10);
        }
      });
    }
  }

  it('symmetrisch um die Mitte, mittlere Karte ohne Neigung bei ungerader Zahl', () => {
    const lay = fanLayout(5, 844, 390);
    expect(lay[2]!.rot).toBeCloseTo(0);
    expect(lay[0]!.rot).toBeCloseTo(-lay[4]!.rot);
    expect(lay[0]!.y).toBeCloseTo(lay[4]!.y);
    expect(lay[0]!.x + lay[4]!.x).toBeCloseTo(2 * lay[2]!.x);
  });

  it('Unsinnseingaben liefern leere bzw. endliche Werte', () => {
    expect(fanLayout(0, 667, 375)).toEqual([]);
    expect(fanLayout(-3, 667, 375)).toEqual([]);
    for (const p of fanLayout(3, 0, 0)) expect(Number.isFinite(p.x + p.y + p.rot + p.scale)).toBe(true);
  });

  it('wenig Breite: Karten werden kleiner, statt einander zu verdecken (Abstand ≥ 90 % der Breite)', () => {
    const w = 693, h = 820;
    const lay = fanLayout(5, w, h);
    const bw = cardBox(w, h).w * lay[0]!.scale;
    expect(lay[0]!.scale).toBeLessThan(1);
    expect(lay[1]!.x - lay[0]!.x).toBeGreaterThanOrEqual(bw * 0.9);
  });

  it('größere Bildschirme bekommen größere Karten (bis zur Obergrenze)', () => {
    expect(cardBox(1920, 1080).h).toBeGreaterThan(cardBox(667, 375).h);
    expect(cardBox(1920, 1080).h).toBeLessThanOrEqual(240);
  });
});
