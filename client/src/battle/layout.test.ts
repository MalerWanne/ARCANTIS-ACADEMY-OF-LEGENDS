import { describe, expect, it } from 'vitest';
import { ACTOR_BOX, slotPosition, smallFxBoost, type SlotPos } from './layout';
import { ARENAS, arenaForEnemy, type ArenaKey } from './arenas';

/** Geprüfte Viewports (Plan, Global Constraints) – simuliert, keine echten Geräte. */
const VIEWPORTS: [number, number][] = [[667, 375], [740, 360], [844, 390], [932, 430], [1180, 820], [1920, 1080]];

/** Umriss einer Figur am Fußpunkt: Breite × Höhe nach ACTOR_BOX, skaliert. */
function box(p: SlotPos) {
  const w = ACTOR_BOX.w * p.scale, h = ACTOR_BOX.h * p.scale;
  return { left: p.x - w / 2, right: p.x + w / 2, top: p.y - h, bottom: p.y };
}
const overlaps = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

describe('slotPosition', () => {
  for (const [w, h] of VIEWPORTS) {
    it(`${w}×${h}: bis zu 4 gegen 4 ohne Überschneidung, im Bild, über der Kartenhand`, () => {
      for (let n0 = 1; n0 <= 4; n0++) {
        for (let n1 = 1; n1 <= 4; n1++) {
          const slots = [
            ...Array.from({ length: n0 }, (_, i) => slotPosition(0, i, n0, w, h)),
            ...Array.from({ length: n1 }, (_, i) => slotPosition(1, i, n1, w, h)),
          ];
          const boxes = slots.map(box);
          for (let a = 0; a < boxes.length; a++) {
            const b0 = boxes[a]!;
            expect(b0.left, `${n0}v${n1} #${a} links im Bild`).toBeGreaterThanOrEqual(0);
            expect(b0.right, `${n0}v${n1} #${a} rechts im Bild`).toBeLessThanOrEqual(w);
            // Oben bleibt Platz für LP-Leisten, unten für die Kartenhand (≤ 28 % der Höhe).
            expect(b0.top, `${n0}v${n1} #${a} oben frei`).toBeGreaterThanOrEqual(h * 0.1);
            expect(b0.bottom, `${n0}v${n1} #${a} über der Kartenhand`).toBeLessThanOrEqual(h * 0.72);
            for (let b = a + 1; b < boxes.length; b++) {
              expect(overlaps(b0, boxes[b]!), `${n0}v${n1}: #${a} und #${b} überschneiden sich`).toBe(false);
            }
          }
        }
      }
    });
  }

  it('Spieler links, Gegner rechts; Vordermann größer als Hintermann (Tiefe)', () => {
    const p = slotPosition(0, 0, 1, 844, 390), e = slotPosition(1, 0, 1, 844, 390);
    expect(p.x).toBeLessThan(844 / 2);
    expect(e.x).toBeGreaterThan(844 / 2);
    const back = slotPosition(1, 0, 3, 1920, 1080), front = slotPosition(1, 2, 3, 1920, 1080);
    expect(front.y).toBeGreaterThan(back.y);
    expect(front.scale).toBeGreaterThan(back.scale);
  });

  it('ungültige Eingaben fallen auf sichere Werte zurück, statt NaN zu liefern', () => {
    const p = slotPosition(0, 7, 0, 0, 0);
    expect(Number.isFinite(p.x) && Number.isFinite(p.y) && p.scale > 0).toBe(true);
  });
});

describe('arenaForEnemy (Spec §8.1)', () => {
  const table: [string, ArenaKey][] = [
    ['training_dummy', 'training'], ['enchanted_broom', 'training'], ['runaway_fire_spirit', 'training'],
    ['book_wyrm', 'library'], ['shadow_spirit', 'library'],
    ['frostling', 'courtyard'], ['crystal_warden', 'courtyard'],
    ['rune_golem', 'archive'], ['forgotten_guardian', 'archive'],
  ];
  it.each(table)('%s → %s', (enemy, arena) => expect(arenaForEnemy(enemy)).toBe(arena));

  it('unbekannter Gegner → Trainingsarena (nie ohne Arena)', () => {
    expect(arenaForEnemy('unbekannt')).toBe('training');
    expect(arenaForEnemy('__proto__')).toBe('training');
  });

  it('vier Arenen mit den Namen aus der Direktive', () => {
    expect(Object.values(ARENAS).map((a) => a.name)).toEqual(['Akademie-Trainingsarena', 'Bibliothek der Geheimnisse', 'Verzauberter Innenhof', 'Stilles Archiv']);
  });
});

describe('smallFxBoost (Gate-Review M3-C)', () => {
  it('vergrößert kleine Effekte nur auf kleinen Querformaten', () => {
    expect(smallFxBoost(375)).toBe(1.3);
    expect(smallFxBoost(430)).toBe(1.3);
    expect(smallFxBoost(820)).toBe(1);
    expect(smallFxBoost(1080)).toBe(1);
    expect(smallFxBoost(565)).toBeCloseTo(1.15, 5);
    expect(smallFxBoost(Number.NaN)).toBe(1.3);
  });
});
