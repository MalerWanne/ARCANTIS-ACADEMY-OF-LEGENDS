import { describe, expect, it } from 'vitest';
import { ACTOR_BOX, HUD_TOP, fitFigure, hudBand, plateHeight, slotPosition, unstackPlates } from './layout';
import { ENEMY_RIGS } from './enemyManifest';
import { enemyNaturalHeight } from './participantView';

// Geprüfte Viewports der Global Constraints (simuliert).
const VIEWPORTS: [number, number][] = [[667, 375], [740, 360], [844, 390], [932, 430], [1180, 820], [1920, 1080]];

describe('Figuren passen in die Arena', () => {
  it('jedes Rig, jede Teamgröße, alle sechs Viewports: Kopf, Namensschild und Zahlenanker unter der Kampfleiste und in der Leinwand', () => {
    for (const [w, h] of VIEWPORTS) {
      for (const def of Object.values(ENEMY_RIGS)) {
        for (const quality of ['low', 'high'] as const) {
          for (let count = 1; count <= 4; count++) {
            for (let i = 0; i < count; i++) {
              const slot = slotPosition(1, i, count, w, h);
              const hud = hudBand(w, h, count);
              const fit = fitFigure(enemyNaturalHeight(def, quality), slot, hud.top, hud.band);
              const at = `${def.key} ${w}×${h} ${count}/${i} ${quality}`;
              expect(fit.headY, at).toBeGreaterThanOrEqual(hud.top);
              // Schild und Zahlenanker unter allen Gegnerschildern der Leiste und über der Kartenhand (≤ 28 % unten).
              expect(fit.plateY - plateHeight(slot.scale), at).toBeGreaterThanOrEqual(hud.band);
              expect(fit.anchorY, at).toBeGreaterThanOrEqual(hud.band);
              expect(fit.plateY, at).toBeLessThanOrEqual(0.72 * h);
              expect(fit.anchorY, at).toBeLessThanOrEqual(0.72 * h);
            }
          }
        }
      }
    }
  });

  it('der Boss bleibt auch eingepasst größer als die Spielfigur; kleine Gegner werden nicht verändert', () => {
    for (const [w, h] of VIEWPORTS) {
      for (let count = 1; count <= 3; count++) {
        for (let i = 0; i < count; i++) {
          const slot = slotPosition(1, i, count, w, h);
          const hud = hudBand(w, h, count);
          expect(fitFigure(enemyNaturalHeight(ENEMY_RIGS.forgotten_guardian!, 'high'), slot, hud.top, hud.band).height, `${w}×${h}`).toBeGreaterThan(ACTOR_BOX.h * 1.15);
        }
      }
      const dummy = enemyNaturalHeight(ENEMY_RIGS.training_dummy!, 'high');
      expect(fitFigure(dummy, slotPosition(1, 0, 1, w, h)).height).toBeCloseTo(dummy, 9);
    }
  });

  it('die Spielfigur passt ebenso', () => {
    for (const [w, h] of VIEWPORTS) {
      const hud = hudBand(w, h);
      const fit = fitFigure(ACTOR_BOX.h, slotPosition(0, 0, 1, w, h), hud.top);
      expect(fit.height).toBe(ACTOR_BOX.h);
      expect(fit.plateY - plateHeight(slotPosition(0, 0, 1, w, h).scale)).toBeGreaterThanOrEqual(hud.top);
    }
  });
});

describe('fitFigure', () => {
  it('deckelt eine zu hohe Figur und hebt das Schild nie über die Kampfleiste', () => {
    const slot = { x: 400, y: 195, scale: 0.52 };
    const fit = fitFigure(400, slot);
    expect(fit.headY).toBeCloseTo(HUD_TOP + 4, 9);
    expect(fit.plateY).toBeCloseTo(HUD_TOP + plateHeight(0.52), 9);
    expect(fit.anchorY).toBeCloseTo(HUD_TOP + plateHeight(0.52), 9);
    const small = fitFigure(100, slot);
    expect(small.height).toBe(100);
    expect(small.plateY).toBeCloseTo(195 - 52 - 14 * 0.52, 9);
    // Weitere Gegnerschilder in der Leiste schieben nur das Schild nach unten, nicht die Figurgröße.
    const crowded = fitFigure(100, slot, HUD_TOP, HUD_TOP + 80);
    expect(crowded.height).toBe(100);
    expect(crowded.plateY).toBeCloseTo(HUD_TOP + 80 + plateHeight(0.52), 9);
  });

  it('hudBand: je weiterem Gegner eine Schildreihe, große Bildschirme mit größeren Schildern', () => {
    expect(hudBand(667, 375, 1)).toEqual({ top: HUD_TOP, band: HUD_TOP });
    expect(hudBand(667, 375, 3).band).toBe(HUD_TOP + 80);
    expect(hudBand(1920, 1080, 2)).toEqual({ top: 84, band: 150 });
  });
});

describe('unstackPlates', () => {
  it('überlappende Schilder untereinander, freie bleiben, wo sie sind', () => {
    const ys = unstackPlates([{ x: 100, y: 110, w: 120, h: 30 }, { x: 150, y: 110, w: 100, h: 30 }, { x: 400, y: 110, w: 100, h: 30 }]);
    expect(ys).toEqual([110, 140, 110]);
  });

  it('drei gedeckelte Schilder stapeln sich, ohne sich danach noch zu schneiden', () => {
    const ys = unstackPlates([{ x: 100, y: 100, w: 100, h: 30 }, { x: 120, y: 105, w: 100, h: 30 }, { x: 140, y: 100, w: 100, h: 30 }]);
    expect([...ys].sort((a, b) => a - b)).toEqual([100, 130, 160]);
  });
});
