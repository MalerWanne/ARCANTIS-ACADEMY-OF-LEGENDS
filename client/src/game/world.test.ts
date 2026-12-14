import { describe, expect, it } from 'vitest';
import { dirFromDelta, screenDirToWorld, toScreen, toWorld } from './iso';
import { isWalkable, portalAt, segmentClear } from './map';
import { findPath, nearestWalkable } from './pathfinding';
import { MAPS, NPCS, TUTORIAL, npcsForMap, routeTarget, stepTarget } from './content';
import { APPEARANCE_FIELDS, CHARACTER_OPTIONS, SCHOOLS } from '@shared/data';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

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
    const map = MAPS[liora.map]!;
    const spot = nearestWalkable(map, liora.x, liora.y)!;
    expect(isWalkable(map, spot.x, spot.y)).toBe(true);
    expect(Math.hypot(spot.x - liora.x, spot.y - liora.y)).toBeLessThan(2.2);
  });
});

describe('Inhalte (Referenzen)', () => {
  it('hat gültige Portale, Startpunkte und NPC-Positionen', () => {
    expect(Object.keys(MAPS).sort()).toEqual(MAP_KEYS);
    for (const map of Object.values(MAPS)) {
      for (const s of Object.values(map.spawns)) {
        expect(isWalkable(map, s.x, s.y), `${map.key} Startpunkt`).toBe(true);
        expect(portalAt(map, s.x, s.y), `${map.key}: Startpunkt liegt in einem Portal`).toBeNull();
      }
      for (const p of map.portals.filter((q) => !q.barrier)) {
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
  it('Tutorial: Vaelorian → Liora (Eingangshalle) → eigene Lehrkraft → Brief → Rätsel', () => {
    expect(TUTORIAL.steps.map((s) => s.key)).toEqual(['greet_vaelorian', 'meet_liora', 'meet_teacher', 'deliver_letter', 'riddle']);
    expect(TUTORIAL.steps.map((s) => s.target.map)).toEqual(['arcantis.plaza', 'arcantis.entrance_hall', 'arcantis.school_hall', 'arcantis.library', 'arcantis.library']);
    expect(NPCS.find((n) => n.key === 'liora')!.map).toBe('arcantis.entrance_hall');
    // Die eigene Lehrkraft hängt von der Schule ab: für jede Schule genau eine Person in der Halle der Schulen.
    const teacherStep = TUTORIAL.steps.find((s) => s.key === 'meet_teacher')!;
    expect(teacherStep.doneFlag).toBe('met_teacher');
    for (const school of SCHOOLS) {
      const t = stepTarget(teacherStep, school.key);
      const npc = NPCS.find((n) => n.key === t.npc)!;
      expect(npc.school, school.key).toBe(school.key);
      expect(npc.name).toBe(school.teacher);
      expect(npc.map).toBe('arcantis.school_hall');
    }
    expect(stepTarget(TUTORIAL.steps[0]!, 'frost')).toEqual({ map: 'arcantis.plaza', npc: 'vaelorian' });
  });
  it('Tutorialziele sind erreichbar', () => {
    for (const step of TUTORIAL.steps) {
      const target = stepTarget(step, 'tempest');
      expect(MAPS[target.map], step.key).toBeDefined();
      if (target.npc) expect(NPCS.find((n) => n.key === target.npc)?.map).toBe(target.map);
      for (const from of Object.keys(MAPS)) {
        if (from !== target.map || target.npc) expect(routeTarget(from, target), `${from} → ${step.key}`).not.toBeNull();
      }
    }
  });
  it('Zielpfeil führt über Portale', () => {
    expect(routeTarget('arcantis.portal_hall', { map: 'arcantis.library' })?.label).toBe('Eingangshalle');
    expect(routeTarget('arcantis.plaza', { map: 'arcantis.library', npc: 'wenna' })?.label).toBe('Eingangshalle');
    expect(routeTarget('arcantis.entrance_hall', { map: 'arcantis.library', npc: 'wenna' })?.label).toBe('Bibliothek');
    expect(routeTarget('arcantis.market', { map: 'arcantis.school_hall' })?.label).toBe('Akademieplatz');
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

// Sieben Karten der zehn Gebiete plus das Stille Archiv (versteckter Raum, Task 12: öffnet sich nach einer Entdeckung).
const MAP_KEYS = ['arcantis.arena', 'arcantis.entrance_hall', 'arcantis.library', 'arcantis.market', 'arcantis.plaza', 'arcantis.portal_hall', 'arcantis.quiet_archive', 'arcantis.school_hall'];
const START = 'arcantis.plaza';
const CHAPTER1_TEXT = 'Dieser Bereich öffnet sich mit Kapitel 1 (Meilenstein M5).';
const WORLDS_TEXT = 'Andere Welten folgen nach Kapitel 1.';

describe('Zehn Gebiete und das Stille Archiv: acht Karten und drei versperrte Bereiche', () => {
  const passages = (key: string) => MAPS[key]!.portals.filter((p) => !p.barrier);

  it('Verbindungen laut Plan, jeweils mit Rückweg', () => {
    const edges = new Set<string>();
    for (const key of Object.keys(MAPS)) for (const p of passages(key)) edges.add([key, p.target].sort().join(' ↔ '));
    expect([...edges].sort()).toEqual([
      'arcantis.arena ↔ arcantis.plaza',
      'arcantis.entrance_hall ↔ arcantis.library',
      'arcantis.entrance_hall ↔ arcantis.plaza',
      'arcantis.entrance_hall ↔ arcantis.portal_hall',
      'arcantis.entrance_hall ↔ arcantis.school_hall',
      'arcantis.library ↔ arcantis.quiet_archive',
      'arcantis.market ↔ arcantis.plaza',
    ]);
    for (const key of Object.keys(MAPS)) {
      for (const p of passages(key)) expect(passages(p.target).some((q) => q.target === key), `${key}/${p.name} ohne Rückweg`).toBe(true);
    }
  });

  it('jede Karte ist über Portale vom Startpunkt erreichbar (Graph)', () => {
    const seen = new Set([START]);
    const queue = [START];
    while (queue.length) {
      for (const p of passages(queue.shift()!)) {
        if (!seen.has(p.target)) { seen.add(p.target); queue.push(p.target); }
      }
    }
    expect([...seen].sort()).toEqual(MAP_KEYS);
    expect(MAPS[START]!.spawns.arrival).toBeDefined();
  });

  it('jedes Portal zielt auf eine existierende Karte mit Zielpunkt; Barrieren auf keine', () => {
    for (const map of Object.values(MAPS)) {
      for (const p of map.portals) {
        if (p.barrier) {
          expect(MAPS[p.target], `${map.key}/${p.name}: Barriere führt in eine begehbare Karte`).toBeUndefined();
          expect(p.requiresFlag, `${map.key}/${p.name}`).toMatch(/^chapter1\./);
          expect(p.lockedText, `${map.key}/${p.name}`).toBeTruthy();
        } else {
          expect(MAPS[p.target]?.spawns[p.targetSpawn], `${map.key}/${p.name} → ${p.target}#${p.targetSpawn}`).toBeDefined();
        }
      }
    }
  });

  it('versperrte Bereiche: Garten (Platz), Wohnviertel (Markt), Katakomben (Bibliothek), Weltportale (Portalhalle)', () => {
    const barriers = Object.values(MAPS).flatMap((m) => m.portals.filter((p) => p.barrier).map((p) => ({ map: m.key, name: p.name, flag: p.requiresFlag, text: p.lockedText })));
    expect(barriers.filter((b) => b.text === CHAPTER1_TEXT).map((b) => `${b.map}/${b.name}/${b.flag}`).sort()).toEqual([
      'arcantis.library/to_catacombs/chapter1.catacombs',
      'arcantis.market/to_residential/chapter1.residential',
      'arcantis.plaza/to_garden/chapter1.garden',
    ]);
    const worlds = barriers.filter((b) => b.text === WORLDS_TEXT);
    expect(worlds.length).toBeGreaterThanOrEqual(1);
    for (const w of worlds) expect(w.map).toBe('arcantis.portal_hall');
    expect(barriers).toHaveLength(3 + worlds.length);
  });

  it('Barrieren sind sichtbar: das Portal liegt direkt vor Barrierekacheln mit Sprite (Runenwand oder verschlossene Tür)', () => {
    for (const map of Object.values(MAPS)) {
      for (const p of map.portals.filter((q) => q.barrier)) {
        // Barriere-Portale liegen in der Rückwand (y = 0) – die Sprites schauen nach Südwest.
        expect(p.y, `${map.key}/${p.name}`).toBe(1);
        for (let x = p.x; x < p.x + p.w; x++) expect(map.blocks[0]![x], `${map.key}/${p.name} ${x}`).toBe('barrier');
        const prop = map.props.find((q) => q.y === 0 && q.x <= p.x && q.x + q.w >= p.x + p.w);
        expect(['barrier_arch', 'locked_door'], `${map.key}/${p.name}`).toContain(prop?.sprite);
      }
    }
  });

  it('jede Karte hat geschlossene Ränder (Ausgänge nur über Portale)', () => {
    for (const map of Object.values(MAPS)) {
      const isVoid = (x: number, y: number) => x < 0 || y < 0 || x >= map.width || y >= map.height || map.ground[y]![x] === '';
      for (let y = 0; y < map.height; y++) {
        for (let x = 0; x < map.width; x++) {
          if (!map.walkable[y]![x]) continue;
          const open = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => isVoid(x + dx!, y + dy!));
          if (open) expect(portalAt(map, x + 0.5, y + 0.5), `${map.key}: offener Rand bei ${x},${y}`).not.toBeNull();
        }
      }
    }
  });

  it('Halle der Schulen: eine Station je Schule (Fahne in Schulfarbe, freier Platz davor)', () => {
    const hall = MAPS['arcantis.school_hall']!;
    for (const school of SCHOOLS) {
      const flag = hall.flags.find((f) => f.color.toLowerCase() === school.colors[0].toLowerCase());
      expect(flag, school.key).toBeDefined();
      // Platz für die Lehrkraft (Task 10): zwei Felder vor der Fahne sind frei begehbar.
      expect(isWalkable(hall, flag!.x + 0.5, flag!.y + 2.5), school.key).toBe(true);
    }
  });
});

describe('npcsForMap', () => {
  it('liefert genau die NPCs der Karte (nur deren Figuren werden geladen)', () => {
    expect(npcsForMap('arcantis.entrance_hall').map((n) => n.key)).toEqual(['liora']);
    expect(npcsForMap('arcantis.portal_hall')).toEqual([]);
    expect(npcsForMap('arcantis.plaza').map((n) => n.key).sort()).toEqual(['cassian', 'mirela', 'vaelorian']);
    expect(npcsForMap('arcantis.library').map((n) => n.key)).toEqual(['wenna']);
    expect(npcsForMap('gibt.es.nicht')).toEqual([]);
    for (const key of Object.keys(MAPS)) for (const n of npcsForMap(key)) expect(n.map).toBe(key);
    expect(Object.keys(MAPS).reduce((sum, k) => sum + npcsForMap(k).length, 0)).toBe(NPCS.length);
  });
});

// Task 10: acht Lehrkräfte in der Halle der Schulen (Namen verbindlich laut Plan).
const TEACHERS: Record<string, { key: string; name: string }> = {
  inferno: { key: 'emberlyn', name: 'Magistra Emberlyn' },
  frost: { key: 'cryon', name: 'Meister Cryon' },
  tempest: { key: 'voltrix', name: 'Professor Voltrix' },
  nature: { key: 'sylvara', name: 'Hüterin Sylvara' },
  umbra: { key: 'nocthar', name: 'Magister Nocthar' },
  celestial: { key: 'aurelia', name: 'Priesterin Aurelia' },
  astral: { key: 'astrion', name: 'Seher Astrion' },
  chronos: { key: 'aevar', name: 'Chronist Aevar' },
};

type Cond = { flag?: string; notFlag?: string; school?: string; all?: Cond[] };
interface TeacherDialogue {
  npc: string;
  entries: { if?: Cond; node: string }[];
  nodes: Record<string, { text: string; choices: { text: string; next: string | null; if?: Cond; effects?: { setFlag?: string }[] }[] }>;
}
const teacherDialogues = import.meta.glob<TeacherDialogue>('../../../content/dialogues/*.json', { eager: true, import: 'default' });
const conds = (d: TeacherDialogue): Cond[] => {
  const out: Cond[] = [];
  const walk = (c: Cond | undefined) => { if (!c) return; out.push(c); for (const sub of c.all ?? []) walk(sub); };
  for (const e of d.entries) walk(e.if);
  for (const n of Object.values(d.nodes)) for (const c of n.choices) walk(c.if);
  return out;
};

describe('Acht Lehrer', () => {
  const hall = MAPS['arcantis.school_hall']!;

  it('schools.json trägt die verbindlichen Lehrernamen', () => {
    for (const school of SCHOOLS) expect(school.teacher, school.key).toBe(TEACHERS[school.key]!.name);
  });

  it('jede Schule hat genau eine Lehrkraft (NPC) mit passendem Namen auf ihrer Station', () => {
    for (const school of SCHOOLS) {
      const teachers = NPCS.filter((n) => n.school === school.key && n.map === 'arcantis.school_hall');
      expect(teachers, school.key).toHaveLength(1);
      const t = teachers[0]!;
      expect(t.key).toBe(TEACHERS[school.key]!.key);
      expect(t.name).toBe(school.teacher);
      const flag = hall.flags.find((f) => f.color.toLowerCase() === school.colors[0].toLowerCase())!;
      expect({ x: t.x, y: t.y }, t.key).toEqual({ x: flag.x + 0.5, y: flag.y + 2.5 });
      expect(isWalkable(hall, t.x, t.y)).toBe(true);
      // Blick in die Halle (Gang liegt in +y vor den Stationen).
      expect(t.dir, t.key).toBe('sw');
    }
    expect(npcsForMap('arcantis.school_hall').map((n) => n.key).sort()).toEqual(Object.values(TEACHERS).map((t) => t.key).sort());
  });

  it('Lehrkräfte haben gültiges, unterscheidbares Aussehen und ein Porträt', () => {
    const looks = new Set<string>();
    for (const { key } of Object.values(TEACHERS)) {
      const npc = NPCS.find((n) => n.key === key)!;
      for (const field of APPEARANCE_FIELDS) {
        expect(CHARACTER_OPTIONS[field].map((o) => o.key), `${key}.${field}`).toContain(npc.appearance[field]);
      }
      looks.add(JSON.stringify([npc.appearance.hair, npc.appearance.hairColor, npc.appearance.robeColor, npc.appearance.outfit]));
      expect(npc.portrait).toBe(`/art/portrait-${key}-512.webp`);
      for (const w of [256, 512]) expect(existsSync(resolve(__dirname, `../../public/art/portrait-${key}-${w}.webp`)), `${key}-${w}`).toBe(true);
    }
    expect(looks.size).toBe(8);
  });

  it('Lehrerdialoge: intro, school, advice; own_student nur für die eigene Schule setzt met_teacher', () => {
    for (const [school, { key }] of Object.entries(TEACHERS)) {
      const d = Object.values(teacherDialogues).find((x) => x.npc === key);
      expect(d, key).toBeDefined();
      for (const node of ['intro', 'school', 'advice', 'own_student']) expect(d!.nodes[node], `${key}/${node}`).toBeDefined();
      // own_student ist nur über eine Schulbedingung erreichbar, und die nennt genau die eigene Schule.
      const schools = conds(d!).filter((c) => c.school !== undefined).map((c) => c.school);
      expect(schools.length, key).toBeGreaterThan(0);
      expect(new Set(schools), key).toEqual(new Set([school]));
      const toOwn = [
        ...d!.entries.filter((e) => e.node === 'own_student').map((e) => e.if),
        ...Object.values(d!.nodes).flatMap((n) => n.choices.filter((c) => c.next === 'own_student').map((c) => c.if)),
      ];
      expect(toOwn.length, key).toBeGreaterThan(0);
      for (const c of toOwn) expect(JSON.stringify(c), key).toContain(`"school":"${school}"`);
      const ownFlags = d!.nodes.own_student!.choices.flatMap((c) => (c.effects ?? []).map((e) => e.setFlag));
      expect(ownFlags, key).toContain('met_teacher');
      // Niemand außer own_student setzt met_teacher.
      for (const [nodeKey, n] of Object.entries(d!.nodes)) {
        if (nodeKey === 'own_student') continue;
        for (const c of n.choices) expect(c.effects ?? [], `${key}/${nodeKey}`).not.toContainEqual({ setFlag: 'met_teacher' });
      }
    }
  });

  it('Dialogbedingungen nutzen nur bekannte Schlüssel und gültige Schulen', () => {
    const schoolKeys = SCHOOLS.map((s) => s.key as string);
    for (const d of Object.values(teacherDialogues)) {
      for (const c of conds(d)) {
        expect(Object.keys(c).length, d.npc).toBe(1);
        expect(['flag', 'notFlag', 'school', 'all'], d.npc).toContain(Object.keys(c)[0]);
        if (c.school !== undefined) expect(schoolKeys, d.npc).toContain(c.school);
      }
    }
  });
});
