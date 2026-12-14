import { describe, expect, it } from 'vitest';
import { DISCOVERIES, ENEMY_NAMES, MAPS, NPCS } from './content';
import { isWalkable, parseTiled, portalAt, type TiledMap } from './map';
import { findPath } from './pathfinding';
import { ENEMY_RANGE, NPC_TALK_RANGE, PORTAL_RANGE, discoveryInReach, enemyInReach } from './reach';
import { COMBAT_PENDING_TEXT, INTERACT_VERBS, interactionFor, interactionLabel } from '../app/hud/interact';

function rectDistance(r: { x: number; y: number; w: number; h: number }, x: number, y: number): number {
  return Math.hypot(Math.max(r.x - x, 0, x - (r.x + r.w)), Math.max(r.y - y, 0, y - (r.y + r.h)));
}

describe('Kampfzonen und Gegner-Startpunkte (MapData)', () => {
  it('parseTiled liest combat_zone (Rechteck) und enemy_spawn (Punkt) wie MapGrid.php', () => {
    const prop = (name: string, value: unknown) => ({ name, value });
    const json: TiledMap = {
      width: 4, height: 4, tileheight: 32, orientation: 'isometric',
      properties: [prop('key', 'test.map'), prop('name', 'Test')],
      tilesets: [{ firstgid: 1, tiles: [{ id: 0, properties: [prop('walkable', true)] }] }],
      layers: [
        { name: 'ground', type: 'tilelayer', data: Array(16).fill(1) },
        {
          name: 'objects', type: 'objectgroup', objects: [
            { name: 'zone', type: 'combat_zone', x: 32, y: 64, width: 64, height: 32, properties: [prop('zoneKey', 'test.zone'), prop('minLevel', 3), prop('enemyGroup', 'wisps')] },
            { name: 'wisp_1', type: 'enemy_spawn', x: 48, y: 80, width: 0, height: 0, properties: [prop('enemyKey', 'wisp'), prop('zoneKey', 'test.zone')] },
          ],
        },
      ],
    };
    const map = parseTiled(json);
    expect(map.combatZones).toEqual([{ key: 'test.zone', x: 1, y: 2, w: 2, h: 1, minLevel: 3, enemyGroup: 'wisps' }]);
    expect(map.enemySpawns).toEqual([{ name: 'wisp_1', x: 1.5, y: 2.5, enemyKey: 'wisp', zoneKey: 'test.zone' }]);
  });

  it('Karten ohne Kampfobjekte haben leere Listen', () => {
    expect(MAPS['arcantis.library']!.combatZones).toEqual([]);
    expect(MAPS['arcantis.library']!.enemySpawns).toEqual([]);
  });

  it('Trainingsarena: Zone arena.training mit mindestens drei Übungspuppen darin', () => {
    const arena = MAPS['arcantis.arena']!;
    const zone = arena.combatZones.find((z) => z.key === 'arena.training');
    expect(zone).toBeDefined();
    expect(zone!.minLevel).toBe(1);
    expect(zone!.enemyGroup).toBe('training_dummies');
    const dummies = arena.enemySpawns.filter((s) => s.zoneKey === 'arena.training');
    expect(dummies.length).toBeGreaterThanOrEqual(3);
    for (const s of dummies) {
      expect(s.enemyKey).toBe('training_dummy');
      expect(rectDistance(zone!, s.x, s.y), s.name).toBe(0);
      expect(ENEMY_NAMES[s.enemyKey], s.enemyKey).toBeTruthy();
    }
  });
});

describe('Platzierung der Übungspuppen', () => {
  const all = Object.values(MAPS).flatMap((m) => m.enemySpawns.map((s) => ({ map: m, s })));

  it('jeder Spawn gehört zu einer Zone seiner Karte; Puppen stehen auf einem eigenen Block', () => {
    expect(all.length).toBeGreaterThan(0);
    for (const { map, s } of all) {
      expect(map.combatZones.some((z) => z.key === s.zoneKey), `${map.key}/${s.name}`).toBe(true);
      expect(isWalkable(map, s.x, s.y), `${s.name} blockiert`).toBe(false);
      expect(map.blocks[Math.floor(s.y)]![Math.floor(s.x)], s.name).toBe('dummy');
    }
  });

  it('nicht auf/an einem Portal, nicht im Wanderbereich einer Person, nicht an einer Entdeckung', () => {
    for (const { map, s } of all) {
      expect(portalAt(map, s.x, s.y), `${s.name} auf einem Portal`).toBeNull();
      for (const p of map.portals) expect(rectDistance(p, s.x, s.y), `${s.name} zu nah an ${p.name}`).toBeGreaterThan(PORTAL_RANGE + ENEMY_RANGE);
      for (const n of NPCS.filter((q) => q.map === map.key)) {
        const d = n.wander ? rectDistance(n.wander, s.x, s.y) : Math.hypot(n.x - s.x, n.y - s.y);
        expect(d, `${s.name} zu nah an ${n.key}`).toBeGreaterThan(NPC_TALK_RANGE + ENEMY_RANGE);
      }
      for (const d of DISCOVERIES.filter((q) => q.map === map.key)) {
        expect(Math.hypot(d.x - s.x, d.y - s.y), `${s.name} zu nah an ${d.key}`).toBeGreaterThan(d.range + ENEMY_RANGE);
      }
    }
  });

  it('jede Puppe hat einen erreichbaren Standplatz in Reichweite, an dem nichts anderes konkurriert', () => {
    for (const { map, s } of all) {
      const start = Object.values(map.spawns)[0]!;
      const spots: { x: number; y: number }[] = [];
      for (let ty = 0; ty < map.height; ty++) for (let tx = 0; tx < map.width; tx++) {
        const x = tx + 0.5, y = ty + 0.5;
        if (!isWalkable(map, x, y) || !enemyInReach(s, x, y)) continue;
        if (DISCOVERIES.some((d) => d.map === map.key && discoveryInReach(d, x, y))) continue;
        spots.push({ x, y });
      }
      expect(spots.length, `${s.name}: kein Standplatz`).toBeGreaterThan(0);
      expect(spots.some((p) => findPath(map, start.x, start.y, p.x, p.y) !== null), `${s.name}: kein Weg`).toBe(true);
    }
  });
});

describe('Interaktion mit einer Übungspuppe', () => {
  const dummy = { name: 'dummy_1', enemyKey: 'training_dummy', label: 'Übungspuppe', x: 6.5, y: 6.5 };

  it('heißt „Untersuchen: Übungspuppe“ und hat Vorrang nach Gespräch und Entdeckung, vor Durchgängen', () => {
    const i = interactionFor(null, null, null, dummy);
    expect(i).toMatchObject({ kind: 'examine', verb: INTERACT_VERBS.examine, name: 'Übungspuppe' });
    expect(i && interactionLabel(i)).toBe('Untersuchen: Übungspuppe');
    expect(interactionFor({ key: 'liora', name: 'Liora' }, null, null, dummy)?.kind).toBe('npc');
    const portal = { name: 'to_plaza', label: 'Akademieplatz', barrier: false, x: 12, y: 1.5 };
    expect(interactionFor(null, portal, null, dummy)).toHaveProperty('enemy');
    const disc = { key: 'arena_statue', title: 'Statue', kind: 'inscription' as const, x: 1.5, y: 5.5, found: false };
    expect(interactionFor(null, null, disc, dummy)).toHaveProperty('discovery');
  });

  it('der ehrliche Text nennt M3 und verspricht keine Belohnung', () => {
    expect(COMBAT_PENDING_TEXT).toBe('Übungskämpfe folgen mit M3.');
  });

  it('Reichweite: neben der Puppe ja, zwei Felder weiter nein', () => {
    expect(enemyInReach(dummy, 7.5, 6.5)).toBe(true);
    expect(enemyInReach(dummy, 8.5, 7.5)).toBe(false);
  });
});
