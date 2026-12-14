import { describe, expect, it } from 'vitest';
import { actorDepth, inFrontOf, occludes, spriteDepth } from './depth';
import { MAPS } from './content';
import { isWalkable } from './map';

// Brunnen auf dem Akademieplatz: Fußabdruck (12,7)–(16,11), Eckfelder (16,7) und (12,11) sind begehbar.
const plaza = MAPS['arcantis.plaza']!;
const fountain = plaza.props.find((p) => p.name === 'fountain')!;
const boxes = [fountain];
const pd = spriteDepth(fountain.x, fountain.y, fountain.w, fountain.h);
const occ = { x: fountain.x + fountain.w / 2, y: fountain.y + fountain.h / 2, size: (fountain.w + fountain.h) / 2 };
/** Sichtbar: vor dem Brunnen gezeichnet oder der Brunnen blendet aus. */
const visible = (x: number, y: number) => actorDepth(x, y, boxes) > pd || occludes(occ, x, y);

describe('Tiefensortierung am Brunnen', () => {
  it('Eckfelder sind begehbar und die Figur darauf bleibt sichtbar', () => {
    for (const [x, y] of [[16.5, 7.5], [12.5, 11.5], [16.2, 7.2], [12.2, 11.2]] as const) {
      expect(isWalkable(plaza, x, y), `${x},${y} begehbar`).toBe(true);
      expect(visible(x, y), `${x},${y} sichtbar`).toBe(true);
    }
    // Auf der Ostecke steht die Figur auf der Mittel-Diagonale → vor dem Brunnen
    expect(actorDepth(16.5, 7.5, boxes)).toBeGreaterThan(pd);
    expect(actorDepth(12.5, 11.5, boxes)).toBeGreaterThan(pd);
  });

  it('Nordseite: hinter dem Brunnen, der ausblendet', () => {
    expect(actorDepth(14.5, 6.4, boxes)).toBeLessThan(pd);
    expect(occludes(occ, 14.5, 6.4)).toBe(true);
    expect(inFrontOf(fountain, 14.5, 6.4)).toBe(false);
  });

  it('Südseite: vor dem Brunnen, keine Ausblendung', () => {
    expect(actorDepth(14.5, 12.5, boxes)).toBeGreaterThan(pd);
    expect(actorDepth(13.5, 12.6, boxes)).toBeGreaterThan(pd);
    expect(occludes(occ, 14.5, 12.5)).toBe(false);
  });

  it('Anhebung nur knapp über das eigene Prop, nicht darüber hinaus', () => {
    // Seitlich vor der Ostecke, aber mit kleinerer x+y: wird genau auf Prop-Tiefe + 0,02 gehoben.
    expect(actorDepth(17.2, 6.0, boxes)).toBeCloseTo(pd + 0.02, 5);
    // Weit weg: keine Anhebung.
    expect(actorDepth(3.5, 3.5, boxes)).toBeCloseTo(7.02, 5);
    // Eine Blockkachel direkt südlich der Figur (Tiefe x+y+1 = 25 bei (16,8)) bleibt über ihr.
    expect(actorDepth(17.2, 6.0, boxes)).toBeLessThan(16 + 8 + 1);
  });
});
