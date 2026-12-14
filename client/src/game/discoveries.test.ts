import { describe, expect, it } from 'vitest';
import { DISCOVERIES, MAPS, NPCS, discoveriesForMap, foundDiscoveries, type DiscoveryKind } from './content';
import { isWalkable, portalAt, type MapData, type Portal } from './map';
import { findPath } from './pathfinding';
import { DISCOVERY_RANGE_MARGIN, NPC_TALK_RANGE, PORTAL_RANGE, discoveryInReach } from './reach';

const KINDS: DiscoveryKind[] = ['book', 'inscription', 'crystal', 'viewpoint', 'secret'];
const OPEN_MAPS = Object.keys(MAPS);

/** Abstand eines Punktes zu einem Rechteck (0 = innerhalb). */
function rectDistance(r: { x: number; y: number; w: number; h: number }, x: number, y: number): number {
  return Math.hypot(Math.max(r.x - x, 0, x - (r.x + r.w)), Math.max(r.y - y, 0, y - (r.y + r.h)));
}
/** Abstand zur Gesprächsfläche einer Person: ganzer Wanderbereich bzw. Heimatpunkt (wie WorldService::npcDistance). */
function npcDistance(n: (typeof NPCS)[number], x: number, y: number): number {
  return n.wander ? rectDistance(n.wander, x, y) : Math.hypot(n.x - x, n.y - y);
}

/** Von einem Startpunkt der Karte erreichbare Kacheln (Breitensuche über begehbare Felder). */
function reachable(map: MapData): boolean[][] {
  const seen = map.walkable.map((row) => row.map(() => false));
  const start = Object.values(map.spawns)[0]!;
  const queue: [number, number][] = [[Math.floor(start.x), Math.floor(start.y)]];
  seen[queue[0]![1]]![queue[0]![0]] = true;
  while (queue.length) {
    const [x, y] = queue.shift()!;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height || seen[ny]![nx] || !map.walkable[ny]![nx]) continue;
      seen[ny]![nx] = true;
      queue.push([nx, ny]);
    }
  }
  return seen;
}

/**
 * Standplätze einer Entdeckung: Kachelmitten in Reichweite (mit derselben Sicherheitsmarge wie der Interaktionsknopf),
 * erreichbar vom Startpunkt, auf keinem Portal, außerhalb der Reichweite jedes Durchgangs und jeder Person.
 */
function standSpots(map: MapData, d: { x: number; y: number; range: number }): { x: number; y: number }[] {
  const reach = reachable(map);
  const npcs = NPCS.filter((n) => n.map === map.key);
  const out: { x: number; y: number }[] = [];
  for (let ty = 0; ty < map.height; ty++) {
    for (let tx = 0; tx < map.width; tx++) {
      const x = tx + 0.5, y = ty + 0.5;
      if (!reach[ty]![tx] || !discoveryInReach(d, x, y)) continue;
      if (portalAt(map, x, y)) continue;
      if (map.portals.some((p: Portal) => rectDistance(p, x, y) <= PORTAL_RANGE)) continue;
      if (npcs.some((n) => npcDistance(n, x, y) <= NPC_TALK_RANGE)) continue;
      out.push({ x, y });
    }
  }
  return out;
}

describe('Entdeckungen (content/discoveries.json)', () => {
  it('haben eindeutige Schlüssel, gültige Felder und kurze Flag-Namen', () => {
    const keys = DISCOVERIES.map((d) => d.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const d of DISCOVERIES) {
      // Flag discovered:<key> muss zu WorldService::FLAG_PATTERN passen (≤ 64 Zeichen, a-z0-9_.:).
      expect(`discovered:${d.key}`, d.key).toMatch(/^[a-z0-9_.:]{1,64}$/);
      expect(KINDS, d.key).toContain(d.kind);
      expect(MAPS[d.map], `${d.key} → ${d.map}`).toBeDefined();
      expect(d.range, d.key).toBeGreaterThanOrEqual(1.2);
      expect(d.range, d.key).toBeLessThanOrEqual(2.5);
      expect(d.title.trim().length, d.key).toBeGreaterThan(3);
      expect(d.text.trim().length, d.key).toBeGreaterThan(80);
      // Typografie laut Story-Bibel: deutsche Anführungszeichen, keine geraden.
      expect(d.text, d.key).not.toMatch(/"/);
    }
  });

  it('mindestens zwei je Art, verteilt auf alle begehbaren Karten', () => {
    for (const kind of KINDS) expect(DISCOVERIES.filter((d) => d.kind === kind).length, kind).toBeGreaterThanOrEqual(2);
    for (const key of OPEN_MAPS) expect(discoveriesForMap(key).length, key).toBeGreaterThanOrEqual(1);
  });

  it('liegen nicht auf einem Portal und nicht im Wanderbereich oder an der Stelle einer Person', () => {
    for (const d of DISCOVERIES) {
      const map = MAPS[d.map]!;
      expect(portalAt(map, d.x, d.y), `${d.key} auf einem Portal`).toBeNull();
      for (const n of NPCS.filter((q) => q.map === d.map)) {
        expect(npcDistance(n, d.x, d.y), `${d.key} zu nah an ${n.key}`).toBeGreaterThan(2);
      }
    }
  });

  it('haben erreichbare Standplätze in Reichweite, an denen weder „Sprechen“ noch ein Durchgang konkurriert', () => {
    for (const d of DISCOVERIES) {
      const map = MAPS[d.map]!;
      // Unbegehbarer Ort (Pult, Statue, Kristall) ist erlaubt – solange man nah genug herankommt.
      const spots = standSpots(map, d);
      expect(spots.length, `${d.key}: kein freier Standplatz in Reichweite`).toBeGreaterThan(0);
      const start = Object.values(map.spawns)[0]!;
      expect(findPath(map, start.x, start.y, spots[0]!.x, spots[0]!.y), `${d.key}: Weg zum Standplatz`).not.toBeNull();
      if (isWalkable(map, d.x, d.y)) expect(discoveryInReach(d, d.x, d.y)).toBe(true);
    }
  });

  it('Reichweite im Client ist etwas kleiner als auf dem Server (Wegpunkte runden, kein 409 am Rand)', () => {
    expect(DISCOVERY_RANGE_MARGIN).toBeGreaterThan(0);
    const d = { x: 0, y: 0, range: 1.6 };
    expect(discoveryInReach(d, 1.6, 0)).toBe(false);
    expect(discoveryInReach(d, 1.6 - DISCOVERY_RANGE_MARGIN, 0)).toBe(true);
  });

  it('versteckter Raum: Durchgang in eine echte Karte, gesperrt bis zur Entdeckung, ehrlicher Sperrtext', () => {
    const secrets = Object.values(MAPS).flatMap((m) => m.portals.filter((p) => p.requiresFlag?.startsWith('discovered:')).map((p) => ({ map: m.key, p })));
    expect(secrets.length).toBeGreaterThanOrEqual(1);
    for (const { map, p } of secrets) {
      const key = p.requiresFlag!.slice('discovered:'.length);
      const d = DISCOVERIES.find((q) => q.key === key);
      expect(d, `${map}/${p.name} → ${key}`).toBeDefined();
      expect(d!.map).toBe(map);
      expect(p.barrier).toBe(false);
      expect(MAPS[p.target]?.spawns[p.targetSpawn], `${p.name} → ${p.target}`).toBeDefined();
      expect(p.lockedText).toMatch(/hohl/);
      // Der Durchgang ist begehbar (sonst könnte man ihn nach dem Fund nicht betreten).
      expect(isWalkable(MAPS[map]!, p.x + p.w / 2, p.y + p.h / 2)).toBe(true);
    }
    expect(DISCOVERIES.find((d) => d.key === 'library_hollow_shelf')?.kind).toBe('secret');
  });

  it('gefundene Entdeckungen stammen nur aus den Serverflags', () => {
    expect(foundDiscoveries(['arrival_seen', 'discovered:plaza_fountain', 'visited:arcantis.plaza'])).toEqual(['plaza_fountain']);
    expect(foundDiscoveries([])).toEqual([]);
  });
});
