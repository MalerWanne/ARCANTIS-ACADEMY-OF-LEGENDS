import { describe, expect, it } from 'vitest';
import { dirFromDelta, screenDirToWorld, toScreen, toWorld } from './iso';
import { isWalkable, portalAt, segmentClear } from './map';
import { findPath, nearestWalkable } from './pathfinding';
import { MAPS, NPCS, TUTORIAL, npcsForMap, routeTarget } from './content';

describe('Iso-Projektion', () => {
  it('ist umkehrbar', () => {
    for (const [x, y] of [[0, 0], [3.5, 7.25], [12, 1]] as const) {
      const s = toScreen(x, y);
      const w = toWorld(s.x, s.y);
      expect(w.x).toBeCloseTo(x);
      expect(w.y).toBeCloseTo(y);
    }
  });
  it('bildet Bildschirmrichtungen auf Kachelrichtungen ab', () => {
    const up = screenDirToWorld(0, -1);
    expect(up.x).toBeCloseTo(-Math.SQRT1_2);
    expect(up.y).toBeCloseTo(-Math.SQRT1_2);
    expect(dirFromDelta(-1, -1)).toBe('n');
    expect(dirFromDelta(1, 1)).toBe('s');
    expect(dirFromDelta(1, -1)).toBe('e');
    expect(dirFromDelta(1, 0)).toBe('se');
  });
});

describe('Wegfindung', () => {
  const hall = MAPS['arcantis.portal_hall']!;
  it('findet Wege, die der Server akzeptiert', () => {
    const path = findPath(hall, 10.5, 4.5, 2.5, 4.5)!;
    expect(path).not.toBeNull();
    let from = { x: 10.5, y: 4.5 };
    for (const p of path) {
      expect(segmentClear(hall, from.x, from.y, p.x, p.y)).toBe(true);
      from = p;
    }
    expect(path.at(-1)).toEqual({ x: 2.5, y: 4.5 });
  });
  it('streift beim Glätten keine Ecken (Brunnen auf dem Platz)', () => {
    const plaza = MAPS['arcantis.plaza']!;
    for (const [sx, sy, tx, ty] of [[13.5, 12.6, 19.5, 2.6], [15.4, 12.5, 18.2, 7.5], [10.5, 7.5, 17.5, 11.8], [7.5, 1.5, 13.5, 12.6]] as const) {
      const path = findPath(plaza, sx, sy, tx, ty)!;
      let from: { x: number; y: number } = { x: sx, y: sy };
      for (const p of path) {
        // Jeder Punkt auf der Linie (fein abgetastet) muss begehbar sein.
        for (let t = 0; t <= 1; t += 0.01) expect(isWalkable(plaza, from.x + (p.x - from.x) * t, from.y + (p.y - from.y) * t)).toBe(true);
        from = p;
      }
    }
  });
  it('verweigert unbegehbare Ziele', () => {
    expect(findPath(hall, 10.5, 4.5, 10.5, 1.5)).toBeNull();
    expect(findPath(hall, 10.5, 4.5, -2, 4)).toBeNull();
  });
  it('findet freie Plätze neben Personen', () => {
    const liora = NPCS.find((n) => n.key === 'liora')!;
    const spot = nearestWalkable(hall, liora.x, liora.y)!;
    expect(isWalkable(hall, spot.x, spot.y)).toBe(true);
    expect(Math.hypot(spot.x - liora.x, spot.y - liora.y)).toBeLessThan(2.2);
  });
});

describe('Inhalte (Referenzen)', () => {
  it('hat gültige Portale, Startpunkte und NPC-Positionen', () => {
    expect(Object.keys(MAPS).sort()).toEqual(['arcantis.library', 'arcantis.plaza', 'arcantis.portal_hall']);
    for (const map of Object.values(MAPS)) {
      for (const s of Object.values(map.spawns)) {
        expect(isWalkable(map, s.x, s.y), `${map.key} Startpunkt`).toBe(true);
        expect(portalAt(map, s.x, s.y), `${map.key}: Startpunkt liegt in einem Portal`).toBeNull();
      }
      for (const p of map.portals) {
        const target = MAPS[p.target];
        expect(target, `${map.key}/${p.name} Ziel`).toBeDefined();
        expect(target!.spawns[p.targetSpawn], `${map.key}/${p.name} Zielpunkt`).toBeDefined();
      }
    }
    for (const npc of NPCS) {
      const map = MAPS[npc.map]!;
      expect(map, npc.key).toBeDefined();
      expect(nearestWalkable(map, npc.x, npc.y, 2.0), `${npc.key} erreichbar`).not.toBeNull();
    }
  });
  it('Props liegen auf Blockkacheln und innerhalb der Karte', () => {
    expect(MAPS['arcantis.plaza']!.props).toContainEqual({ name: 'fountain', sprite: 'fountain', x: 12, y: 7, w: 5, h: 5 });
    for (const map of Object.values(MAPS)) {
      for (const p of map.props) {
        expect(p.x + p.w <= map.width && p.y + p.h <= map.height, `${map.key}/${p.name}`).toBe(true);
        // Props ändern die Kollision nicht, sie überdecken Blöcke: die Mittelkachel ist ein Block.
        expect(map.blocks[p.y + Math.floor(p.h / 2)]![p.x + Math.floor(p.w / 2)], `${map.key}/${p.name}`).not.toBe('');
      }
    }
  });
  it('Schwebende Kristalle: Lichttyp crystal steht mittig auf einer Kristallkachel, jede Kristallkachel hat ihr Licht', () => {
    let crystals = 0;
    for (const map of Object.values(MAPS)) {
      const lights = map.lights.filter((l) => l.kind === 'crystal');
      crystals += lights.length;
      for (const l of lights) {
        expect(l.x % 1, `${map.key}/${l.name}`).toBeCloseTo(0.5);
        expect(l.y % 1, `${map.key}/${l.name}`).toBeCloseTo(0.5);
        expect(map.blocks[Math.floor(l.y)]![Math.floor(l.x)], `${map.key}/${l.name}`).toBe('crystal');
      }
      for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) {
        if (map.blocks[y]![x] === 'crystal') expect(lights.some((l) => Math.floor(l.x) === x && Math.floor(l.y) === y), `${map.key} ${x},${y}`).toBe(true);
      }
    }
    expect(crystals).toBeGreaterThanOrEqual(2);
  });
  it('Fahnen hängen an Mauern, mit der Schauseite zu begehbarem Boden', () => {
    let flags = 0;
    for (const map of Object.values(MAPS)) {
      for (const f of map.flags) {
        flags++;
        expect(map.blocks[f.y]![f.x], `${map.key}/${f.name}`).toBe('wall');
        const [fx, fy] = f.face === 'sw' ? [f.x, f.y + 1] : [f.x + 1, f.y];
        expect(map.blocks[fy]![fx], `${map.key}/${f.name} vor der Fahne`).not.toBe('wall');
        expect(f.color).toMatch(/^#[0-9A-Fa-f]{6}$/);
      }
    }
    expect(flags).toBeGreaterThanOrEqual(2);
  });
  it('Kreaturen fliegen nur über Außenkarten', () => {
    for (const map of Object.values(MAPS)) {
      if (map.ambient === 'outdoor') expect(map.creatureArea, map.key).not.toBeNull();
      else expect(map.creatureArea, map.key).toBeNull();
    }
    expect(MAPS['arcantis.plaza']!.creatureArea).toEqual({ x: 0, y: 0, w: 29, h: 20 });
  });
  it('Tutorialziele sind erreichbar', () => {
    for (const step of TUTORIAL.steps) {
      expect(MAPS[step.target.map], step.key).toBeDefined();
      if (step.target.npc) expect(NPCS.find((n) => n.key === step.target.npc)?.map).toBe(step.target.map);
      for (const from of Object.keys(MAPS)) {
        if (from !== step.target.map || step.target.npc) expect(routeTarget(from, step.target), `${from} → ${step.key}`).not.toBeNull();
      }
    }
  });
  it('Zielpfeil führt über Portale', () => {
    expect(routeTarget('arcantis.portal_hall', { map: 'arcantis.library' })?.label).toBe('Akademieplatz');
    expect(routeTarget('arcantis.plaza', { map: 'arcantis.library', npc: 'wenna' })?.label).toBe('Bibliothek');
    expect(routeTarget('arcantis.plaza', { map: 'arcantis.plaza', npc: 'vaelorian' })?.label).toBe('Erzmagister Vaelorian');
  });

  const dialogues = import.meta.glob<{ npc: string; entries: { node: string }[]; nodes: Record<string, { text: string; choices: { text: string; next: string | null; effects?: { setFlag?: string }[] }[] }> }>(
    '../../../content/dialogues/*.json', { eager: true, import: 'default' });
  it('Dialoge verweisen nur auf vorhandene Knoten und Personen', () => {
    expect(Object.keys(dialogues)).toHaveLength(NPCS.length);
    const flags = new Set<string>();
    for (const d of Object.values(dialogues)) {
      expect(NPCS.some((n) => n.key === d.npc)).toBe(true);
      for (const e of d.entries) expect(d.nodes[e.node], `${d.npc}: ${e.node}`).toBeDefined();
      for (const [key, node] of Object.entries(d.nodes)) {
        expect(node.choices.length, `${d.npc}/${key}`).toBeGreaterThan(0);
        for (const c of node.choices) {
          if (c.next !== null) expect(d.nodes[c.next], `${d.npc}/${key} → ${c.next}`).toBeDefined();
          for (const ef of c.effects ?? []) {
            expect(ef.setFlag).toMatch(/^[a-z0-9_.:]{1,64}$/);
            flags.add(ef.setFlag!);
          }
        }
      }
    }
    // Jeder Tutorialschritt muss durch einen Dialog oder einen Kartenbesuch erreichbar sein.
    for (const step of TUTORIAL.steps) {
      expect(flags.has(step.doneFlag) || step.doneFlag.startsWith('visited:'), step.doneFlag).toBe(true);
    }
  });
});

describe('npcsForMap', () => {
  it('liefert genau die NPCs der Karte (nur deren Figuren werden geladen)', () => {
    expect(npcsForMap('arcantis.portal_hall').map((n) => n.key)).toEqual(['liora']);
    expect(npcsForMap('arcantis.plaza').map((n) => n.key).sort()).toEqual(['cassian', 'mirela', 'vaelorian']);
    expect(npcsForMap('arcantis.library').map((n) => n.key)).toEqual(['wenna']);
    expect(npcsForMap('gibt.es.nicht')).toEqual([]);
    for (const key of Object.keys(MAPS)) for (const n of npcsForMap(key)) expect(n.map).toBe(key);
    expect(Object.keys(MAPS).reduce((sum, k) => sum + npcsForMap(k).length, 0)).toBe(NPCS.length);
  });
});
