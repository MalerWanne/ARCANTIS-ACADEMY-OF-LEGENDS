import { describe, expect, it } from 'vitest';
import { actorDepth, inFrontOf, occludes, signDepth, spriteDepth } from './depth';
import { MAPS } from './content';
import { isWalkable, type MapData, type MapProp } from './map';
import { OCCLUDES } from './textures';

// Brunnen auf dem Akademieplatz: Fußabdruck (12,7)–(16,11), Eckfelder (16,7) und (12,11) sind begehbar.
const plaza = MAPS['arcantis.plaza']!;
const fountain = plaza.props.find((p) => p.name === 'fountain')!;
const occOf = (p: MapProp) => ({ x: p.x + p.w / 2, y: p.y + p.h / 2, size: (p.w + p.h) / 2 });
const fades = (map: MapData, p: MapProp) => {
  for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) if (OCCLUDES.has(map.blocks[y]![x]!)) return true;
  return false;
};

describe('Tiefensortierung an Props', () => {
  it('kein begehbarer Punkt in einem Fußabdruck liegt unausgeblendet hinter dem Prop (alle Karten, Raster 0,1)', () => {
    let checked = 0;
    const bad: string[] = [];
    for (const map of Object.values(MAPS)) {
      for (const p of map.props) {
        const pd = spriteDepth(p.x, p.y, p.w, p.h);
        for (let y = p.y + 0.05; y < p.y + p.h; y += 0.1) {
          for (let x = p.x + 0.05; x < p.x + p.w; x += 0.1) {
            if (!isWalkable(map, x, y)) continue;
            checked++;
            const front = actorDepth(x, y, map.props) > pd;
            const faded = fades(map, p) && occludes(occOf(p), x, y);
            if (!front && !faded) bad.push(`${map.key}/${p.name} ${x.toFixed(2)},${y.toFixed(2)}`);
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(100); // Eckfelder des Brunnens
    expect(bad).toEqual([]);
  });

  it('Nordseite: hinter dem Brunnen, der ausblendet', () => {
    const pd = spriteDepth(fountain.x, fountain.y, fountain.w, fountain.h);
    for (const [x, y] of [[14.5, 6.4], [16.5, 6.6], [12.5, 6.5], [11.5, 9.5]] as const) {
      expect(actorDepth(x, y, [fountain]), `${x},${y}`).toBeLessThan(pd);
      expect(occludes(occOf(fountain), x, y), `${x},${y}`).toBe(true);
      expect(inFrontOf(fountain, x, y)).toBe(false);
    }
  });

  it('Südseite: vor dem Brunnen, keine Ausblendung', () => {
    const pd = spriteDepth(fountain.x, fountain.y, fountain.w, fountain.h);
    for (const [x, y] of [[14.5, 12.5], [13.5, 12.6], [17.5, 9.5]] as const) {
      expect(actorDepth(x, y, [fountain]), `${x},${y}`).toBeGreaterThan(pd);
      expect(occludes(occOf(fountain), x, y)).toBe(false);
    }
  });

  it('Anhebung nur knapp über das eigene Prop: Blöcke südlich und östlich der Figur bleiben davor', () => {
    const pd = spriteDepth(fountain.x, fountain.y, fountain.w, fountain.h);
    // (17,2|6,0) liegt östlich des Fußabdrucks, x+y < Prop-Tiefe → genau auf Prop-Tiefe + 0,02.
    const d = actorDepth(17.2, 6.0, [fountain]);
    expect(d).toBeCloseTo(pd + 0.02, 5);
    // Kachel direkt südlich (17,7) und direkt östlich (18,6) haben Blocktiefe x+y+1 = 25 und bleiben über der Figur.
    expect(d).toBeLessThan(17 + 7 + 1);
    expect(d).toBeLessThan(18 + 6 + 1);
    // Weit weg: keine Anhebung.
    expect(actorDepth(3.5, 3.5, [fountain])).toBeCloseTo(7.02, 5);
  });

  it('Props liegen über gleich tiefen Blockkacheln (Mauer (11,0) hinter dem Podest der Portalhalle)', () => {
    const hall = MAPS['arcantis.portal_hall']!;
    const dais = hall.props.find((p) => p.name === 'portal_dais')!;
    expect(hall.blocks[0]![11]).toBe('wall');
    const wallDepth = 11 + 0 + 1; // Blockkachel: x+y+1
    expect(spriteDepth(dais.x, dais.y, dais.w, dais.h)).toBeGreaterThan(wallDepth);
  });

  it('Schilder an Barrieren: über dem Sprite, Figuren im Durchgang davor verdecken sie', () => {
    let checked = 0;
    for (const map of Object.values(MAPS)) {
      for (const p of map.portals.filter((q) => q.barrier)) {
        const wall = map.props.find((q) => q.y + q.h === p.y && q.x <= p.x && q.x + q.w >= p.x + p.w)!;
        expect(wall, `${map.key}/${p.name}`).toBeDefined();
        const sd = signDepth(wall);
        expect(sd).toBeGreaterThan(spriteDepth(wall.x, wall.y, wall.w, wall.h));
        for (let y = p.y + 0.05; y < p.y + 2; y += 0.1) {
          for (let x = p.x + 0.05; x < p.x + p.w; x += 0.1) {
            if (!isWalkable(map, x, y)) continue;
            checked++;
            expect(actorDepth(x, y, map.props), `${map.key}/${p.name} ${x.toFixed(2)},${y.toFixed(2)}`).toBeGreaterThan(sd);
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(50);
  });
});
