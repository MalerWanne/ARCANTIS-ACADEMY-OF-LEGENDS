import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DISCOVERIES, ENEMY_NAMES, MAPS, NPCS } from './content';
import { isWalkable, parseTiled, portalAt, type TiledMap } from './map';
import { findPath } from './pathfinding';
import { ENEMY_RANGE, NPC_TALK_RANGE, PORTAL_RANGE, discoveryInReach, enemyInReach } from './reach';
import { INTERACT_VERBS, interactionFor, interactionLabel } from '../app/hud/interact';

function rectDistance(r: { x: number; y: number; w: number; h: number }, x: number, y: number): number {
  return Math.hypot(Math.max(r.x - x, 0, x - (r.x + r.w)), Math.max(r.y - y, 0, y - (r.y + r.h)));
}

describe('Kampfzonen und Gegner-Startpunkte (MapData)', () => {
  it('jeder Gegner aus content/enemies.json hat einen Anzeigenamen (Boss nicht als „Gegner“), Namen wie im Inhalt', () => {
    const file = join(__dirname, '..', '..', '..', 'content', 'enemies.json');
    const enemies = (JSON.parse(readFileSync(file, 'utf8')) as { enemies: { key: string; name: string }[] }).enemies;
    expect(enemies.length).toBeGreaterThan(0);
    for (const e of enemies) {
      expect(ENEMY_NAMES[e.key], e.key).toBeTruthy();
      // Die Puppe heißt in der Welt seit M2 bewusst „Übungspuppe“.
      if (e.key !== 'training_dummy') expect(ENEMY_NAMES[e.key], e.key).toBe(e.name);
    }
  });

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
    for (const key of ['arcantis.portal_hall', 'arcantis.entrance_hall', 'arcantis.school_hall', 'arcantis.market', 'arcantis.quiet_archive']) {
      expect(MAPS[key]!.combatZones, key).toEqual([]);
      expect(MAPS[key]!.enemySpawns, key).toEqual([]);
    }
  });

  it('Trainingsarena: Zone arena.training mit zwei Übungspuppen, Besen und Feuergeist darin', () => {
    const arena = MAPS['arcantis.arena']!;
    const zone = arena.combatZones.find((z) => z.key === 'arena.training');
    expect(zone).toBeDefined();
    expect(zone!.minLevel).toBe(1);
    expect(zone!.enemyGroup).toBe('training_dummies');
    const spawns = arena.enemySpawns.filter((s) => s.zoneKey === 'arena.training');
    expect(spawns.map((s) => s.enemyKey).sort()).toEqual(['enchanted_broom', 'runaway_fire_spirit', 'training_dummy', 'training_dummy']);
    for (const s of spawns) {
      expect(rectDistance(zone!, s.x, s.y), s.name).toBe(0);
      expect(ENEMY_NAMES[s.enemyKey], s.enemyKey).toBeTruthy();
    }
  });

  it('Entscheidung E3: die sieben Standardgegner stehen in Arena, Bibliothek und Akademieplatz – Runengolem und Boss nicht', () => {
    const where = (key: string) => Object.values(MAPS).filter((m) => m.enemySpawns.some((s) => s.enemyKey === key)).map((m) => m.key);
    expect(where('training_dummy')).toEqual(['arcantis.arena']);
    expect(where('enchanted_broom')).toEqual(['arcantis.arena']);
    expect(where('runaway_fire_spirit')).toEqual(['arcantis.arena']);
    expect(where('book_wyrm')).toEqual(['arcantis.library']);
    expect(where('shadow_spirit')).toEqual(['arcantis.library']);
    expect(where('frostling')).toEqual(['arcantis.plaza']);
    expect(where('crystal_warden')).toEqual(['arcantis.plaza']);
    expect(where('rune_golem')).toEqual([]);
    expect(where('forgotten_guardian')).toEqual([]);
    expect(where('arcane_crystal')).toEqual([]);
  });
});

describe('Platzierung der Gegner (Puppen und Standardgegner)', () => {
  const all = Object.values(MAPS).flatMap((m) => m.enemySpawns.map((s) => ({ map: m, s })));

  it('jeder Spawn gehört zu einer Zone seiner Karte; Puppen und Gegner stehen auf einem eigenen Block', () => {
    expect(all.length).toBeGreaterThan(0);
    for (const { map, s } of all) {
      expect(map.combatZones.some((z) => z.key === s.zoneKey), `${map.key}/${s.name}`).toBe(true);
      expect(isWalkable(map, s.x, s.y), `${s.name} blockiert`).toBe(false);
      expect(map.blocks[Math.floor(s.y)]![Math.floor(s.x)], s.name).toBe(s.enemyKey === 'training_dummy' ? 'dummy' : 'enemy_post');
    }
  });

  it('Distanzregel: zwei Gegner einer Karte konkurrieren nie um denselben Standplatz', () => {
    for (const m of Object.values(MAPS)) {
      for (const a of m.enemySpawns) for (const b of m.enemySpawns) {
        if (a === b) continue;
        expect(Math.hypot(a.x - b.x, a.y - b.y), `${m.key}: ${a.name} ↔ ${b.name}`).toBeGreaterThan(2 * ENEMY_RANGE);
      }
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

  it('heißt „Herausfordern: Übungspuppe“ und hat Vorrang nach Gespräch und Entdeckung, vor Durchgängen', () => {
    const i = interactionFor(null, null, null, dummy);
    expect(i).toMatchObject({ kind: 'challenge', verb: INTERACT_VERBS.challenge, name: 'Übungspuppe' });
    expect(INTERACT_VERBS.challenge).toBe('Herausfordern');
    expect(i && interactionLabel(i)).toBe('Herausfordern: Übungspuppe');
    expect(interactionFor({ key: 'liora', name: 'Liora' }, null, null, dummy)?.kind).toBe('npc');
    const portal = { name: 'to_plaza', label: 'Akademieplatz', barrier: false, x: 12, y: 1.5 };
    expect(interactionFor(null, portal, null, dummy)).toHaveProperty('enemy');
    const disc = { key: 'arena_statue', title: 'Statue', kind: 'inscription' as const, x: 1.5, y: 5.5, found: false };
    expect(interactionFor(null, null, disc, dummy)).toHaveProperty('discovery');
  });

  it('Reichweite: neben der Puppe ja, zwei Felder weiter nein', () => {
    expect(enemyInReach(dummy, 7.5, 6.5)).toBe(true);
    expect(enemyInReach(dummy, 8.5, 7.5)).toBe(false);
  });
});
