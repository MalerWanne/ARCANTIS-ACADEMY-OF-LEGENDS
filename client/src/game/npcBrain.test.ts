import { describe, expect, it } from 'vitest';
import { FACE_RANGE, initialNpcState, npcStep, wanderDistance, type NpcState } from './npcBrain';
import { MAPS, NPCS, TUTORIAL, questMarker } from './content';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isWalkable, parseTiled, portalAt, type MapData } from './map';
import { dirFromDelta } from './iso';

/** Fester Zufall (mulberry32): gleiche Folge bei jedem Lauf. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 12×10-Karte, alles begehbar außer einer Wand mitten im Wanderbereich und dem Rand. */
function testMap(): MapData {
  const W = 12, H = 10;
  const data: number[] = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const edge = x === 0 || y === 0 || x === W - 1 || y === H - 1;
    const wall = x === 5 && y >= 3 && y <= 5;
    data.push(edge || wall ? 2 : 1);
  }
  return parseTiled({
    width: W, height: H, tileheight: 32, orientation: 'isometric',
    properties: [{ name: 'key', value: 'test.map' }],
    tilesets: [{ firstgid: 1, tiles: [
      { id: 0, properties: [{ name: 'name', value: 'floor' }, { name: 'walkable', value: true }] },
      { id: 1, properties: [{ name: 'name', value: 'wall' }, { name: 'walkable', value: false }] },
    ] }],
    layers: [
      { name: 'ground', type: 'tilelayer', data },
      { name: 'objects', type: 'objectgroup', objects: [
        // Durchgang am Rand des Wanderbereichs: NPCs betreten ihn nie.
        { name: 'door', type: 'portal', x: 8 * 32, y: 6 * 32, width: 32, height: 32, properties: [{ name: 'target', value: 'x' }] },
      ] },
    ],
  });
}

const FAR = { x: 100, y: 100 };

describe('npcBrain', () => {
  it('verlässt nie das Wanderrechteck und betritt keine unbegehbare Kachel (1000 Schritte, fester Seed)', () => {
    const map = testMap();
    const wander = { x: 2, y: 2, w: 7, h: 6 };
    const npc = { home: { x: 3.5, y: 4.5, dir: 's' as const }, wander };
    const rng = seeded(42);
    let s: NpcState = initialNpcState(npc.home, 0);
    let walked = 0;
    const visited = new Set<string>();
    for (let i = 0; i < 1000; i++) {
      const now = i * 100;
      const next = npcStep(s, { now, player: FAR, map, rng, npc });
      walked += Math.hypot(next.x - s.x, next.y - s.y);
      s = next;
      expect(s.x).toBeGreaterThanOrEqual(wander.x);
      expect(s.x).toBeLessThanOrEqual(wander.x + wander.w);
      expect(s.y).toBeGreaterThanOrEqual(wander.y);
      expect(s.y).toBeLessThanOrEqual(wander.y + wander.h);
      expect(isWalkable(map, s.x, s.y), `begehbar bei ${s.x}/${s.y}`).toBe(true);
      expect(portalAt(map, s.x, s.y), 'nie im Durchgang').toBeNull();
      visited.add(`${Math.floor(s.x)},${Math.floor(s.y)}`);
    }
    // Er wandert wirklich (100 s Spielzeit), mit Pausen, nicht nur auf der Stelle.
    expect(walked).toBeGreaterThan(10);
    expect(visited.size).toBeGreaterThan(5);
  });

  it('wandert auf allen Wanderbereichen der echten Karten nur über begehbare Kacheln', () => {
    for (const def of NPCS.filter((n) => n.wander)) {
      const map = MAPS[def.map]!;
      const npc = { home: { x: def.x, y: def.y, dir: 's' as const }, wander: def.wander! };
      const rng = seeded(7);
      let s = initialNpcState(npc.home, 0);
      for (let i = 0; i < 1000; i++) {
        s = npcStep(s, { now: i * 100, player: FAR, map, rng, npc });
        expect(isWalkable(map, s.x, s.y), `${def.key} bei ${s.x}/${s.y}`).toBe(true);
        expect(wanderDistance(def.wander!, s.x, s.y)).toBe(0);
        expect(portalAt(map, s.x, s.y)).toBeNull();
      }
    }
  });

  it('Spieler näher als 3 Kacheln → mode face mit Blickrichtung zum Spieler', () => {
    const map = testMap();
    const npc = { home: { x: 3.5, y: 4.5, dir: 's' as const }, wander: { x: 2, y: 2, w: 7, h: 6 } };
    const player = { x: 3.5, y: 2.5 }; // 2 Kacheln nördlich in Kachelrichtung −y
    const s = npcStep(initialNpcState(npc.home, 0), { now: 50, player, map, rng: seeded(1), npc });
    expect(FACE_RANGE).toBe(3);
    expect(s.mode).toBe('face');
    expect(s.dir).toBe(dirFromDelta(player.x - 3.5, player.y - 4.5));
    expect(s.dir).toBe('ne');
  });

  it('bleibt beim Ansprechen mitten im Laufen stehen und kehrt danach zur Heimatrichtung zurück', () => {
    const map = testMap();
    const npc = { home: { x: 3.5, y: 4.5, dir: 's' as const } };
    let s = initialNpcState(npc.home, 0);
    s = npcStep(s, { now: 10, player: { x: 5.5, y: 4.5 }, map, rng: seeded(3), npc });
    expect(s.mode).toBe('face');
    expect(s.dir).toBe('se');
    // Spieler geht weg: kurz noch nachschauen, dann wieder in die Heimatrichtung.
    s = npcStep(s, { now: 200, player: FAR, map, rng: seeded(3), npc });
    for (let t = 400; t < 6000; t += 200) s = npcStep(s, { now: t, player: FAR, map, rng: seeded(3), npc });
    expect(s.mode).toBe('idle');
    expect(s.dir).toBe('s');
    // Ohne Wanderbereich bleibt er am Heimatpunkt.
    expect({ x: s.x, y: s.y }).toEqual({ x: 3.5, y: 4.5 });
  });

  it('ohne anwesende Spielfigur (player null, z. B. vor dem Erscheinen in der Ankunft) kein Hinschauen', () => {
    const map = testMap();
    const npc = { home: { x: 3.5, y: 4.5, dir: 'e' as const } };
    let s = initialNpcState(npc.home, 0);
    for (let t = 0; t < 5000; t += 100) {
      s = npcStep(s, { now: t, player: null, map, rng: seeded(5), npc });
      expect(s.mode).not.toBe('face');
      expect(s.dir).toBe('e');
    }
    // Erscheint die Figur daneben, schaut er hin.
    s = npcStep(s, { now: 5100, player: { x: 3.5, y: 2.5 }, map, rng: seeded(5), npc });
    expect(s.mode).toBe('face');
  });

  it('hält beim Näherkommen des Spielers mitten auf dem Weg an', () => {
    const map = testMap();
    const npc = { home: { x: 3.5, y: 4.5, dir: 's' as const }, wander: { x: 2, y: 2, w: 7, h: 6 } };
    const rng = seeded(11);
    let s = initialNpcState(npc.home, 0);
    let t = 0;
    while (s.mode !== 'walk' && t < 60_000) { t += 100; s = npcStep(s, { now: t, player: FAR, map, rng, npc }); }
    expect(s.mode).toBe('walk');
    t += 300;
    const moving = npcStep(s, { now: t, player: FAR, map, rng, npc });
    const stopped = npcStep(moving, { now: t + 100, player: { x: moving.x + 1, y: moving.y }, map, rng, npc });
    expect(stopped.mode).toBe('face');
    expect(stopped.target).toBeUndefined();
    const later = npcStep(stopped, { now: t + 900, player: { x: moving.x + 1, y: moving.y }, map, rng, npc });
    expect({ x: later.x, y: later.y }).toEqual({ x: stopped.x, y: stopped.y });
  });

  it('Abstand zum Wanderbereich: 0 innen, sonst bis zum nächsten Randpunkt', () => {
    const r = { x: 19, y: 4, w: 5, h: 5 };
    expect(wanderDistance(r, 21, 6)).toBe(0);
    expect(wanderDistance(r, 25.5, 6.5)).toBeCloseTo(1.5);
    expect(wanderDistance(r, 27, 13)).toBeCloseTo(5);
  });
});

describe('Wanderbereiche (content/npcs.json)', () => {
  const wanderers = NPCS.filter((n) => n.wander);
  it('einige NPCs wandern; Vaelorian (Ankunft) und die Lehrkräfte stehen fest', () => {
    expect(wanderers.map((n) => n.key).sort()).toEqual(['cassian', 'liora', 'mirela', 'wenna']);
    expect(NPCS.find((n) => n.key === 'vaelorian')!.wander).toBeUndefined();
    for (const n of NPCS.filter((d) => d.map === 'arcantis.school_hall')) expect(n.wander, n.key).toBeUndefined();
  });
  it('Heimatpunkt liegt im Bereich; Bereich überdeckt keinen Durchgang und keine Barriere', () => {
    for (const n of wanderers) {
      const r = n.wander!;
      const map = MAPS[n.map]!;
      expect(wanderDistance(r, n.x, n.y), n.key).toBe(0);
      for (const p of map.portals) {
        const overlap = p.x < r.x + r.w && r.x < p.x + p.w && p.y < r.y + r.h && r.y < p.y + p.h;
        expect(overlap, `${n.key} überdeckt ${p.name}`).toBe(false);
      }
      // Mindestens die Hälfte der Kacheln ist begehbar (sonst steht er nur herum).
      let free = 0;
      for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (isWalkable(map, x + 0.5, y + 0.5)) free++;
      expect(free, n.key).toBeGreaterThanOrEqual((r.w * r.h) / 2);
    }
  });
});

describe('Questmarker (nur aus Serverzustand: aktueller Schritt + Flags)', () => {
  it('„!“ beim Ziel des aktuellen Schritts auf dessen Karte, sonst nichts', () => {
    expect(questMarker('greet_vaelorian', [], 'frost', 'arcantis.plaza')).toEqual({ npc: 'vaelorian', kind: '!' });
    expect(questMarker('greet_vaelorian', [], 'frost', 'arcantis.entrance_hall')).toBeNull();
    expect(questMarker('meet_liora', ['met_vaelorian', 'has_letter'], 'frost', 'arcantis.entrance_hall')).toEqual({ npc: 'liora', kind: '!' });
    // Eigene Lehrkraft je Schule.
    expect(questMarker('meet_teacher', ['has_letter'], 'frost', 'arcantis.school_hall')).toEqual({ npc: 'cryon', kind: '!' });
    expect(questMarker('meet_teacher', ['has_letter'], 'inferno', 'arcantis.school_hall')).toEqual({ npc: 'emberlyn', kind: '!' });
    expect(questMarker(null, ['riddle_solved'], 'frost', 'arcantis.library')).toBeNull();
    expect(questMarker('unbekannt', [], 'frost', 'arcantis.library')).toBeNull();
  });
  it('„?“ wenn ein Abschluss-Dialog wartet: Wenna mit Siegelbrief, danach das Rätsel', () => {
    expect(questMarker('deliver_letter', ['has_letter', 'met_teacher'], 'frost', 'arcantis.library')).toEqual({ npc: 'wenna', kind: '?' });
    // Ohne Brief (Altstand) gibt es bei Wenna nichts abzugeben.
    expect(questMarker('deliver_letter', ['met_teacher'], 'frost', 'arcantis.library')).toEqual({ npc: 'wenna', kind: '!' });
    expect(questMarker('riddle', ['has_letter', 'letter_delivered'], 'frost', 'arcantis.library')).toEqual({ npc: 'wenna', kind: '?' });
  });
  /**
   * „?“ ist ehrlich: Mit turnInFlag (und allen früheren Schritten erledigt) beginnt das Gespräch des Ziel-NPCs an einem
   * Knoten, von dem aus der Schritt abgeschlossen werden kann (doneFlag erreichbar); ohne turnInFlag nicht.
   * Beim Rätsel ist turnInFlag (letter_delivered) zugleich Voraussetzung des Schritts: Wenna stellt das Rätsel im selben
   * Gespräch, in dem sie den Brief annimmt – ist der Schritt aktuell, wartet immer die Antwort („?“).
   */
  it('„?“ nur, wenn beim Ziel wirklich ein Abschluss-Dialog wartet', () => {
    type Cond = { flag?: string; notFlag?: string; school?: string; all?: Cond[] } | undefined;
    type Dlg = { entries: { if?: Cond; node: string }[]; nodes: Record<string, { choices?: { next?: string | null; effects?: { setFlag?: string }[] }[] }> };
    const met = (c: Cond, flags: Set<string>): boolean => !c || (c.flag ? flags.has(c.flag) : c.notFlag ? !flags.has(c.notFlag) : c.all ? c.all.every((x) => met(x, flags)) : !c.school);
    const completes = (step: (typeof TUTORIAL.steps)[number], flags: Set<string>): boolean => {
      const dlg = JSON.parse(readFileSync(resolve(__dirname, `../../../content/dialogues/${step.target.npc}.json`), 'utf8')) as Dlg;
      const start = dlg.entries.find((e) => met(e.if, flags))!.node;
      const seen = new Set<string>(), queue = [start];
      while (queue.length) {
        const k = queue.shift()!;
        if (seen.has(k)) continue;
        seen.add(k);
        for (const c of dlg.nodes[k]?.choices ?? []) {
          if (c.effects?.some((e) => e.setFlag === step.doneFlag)) return true;
          if (c.next) queue.push(c.next);
        }
      }
      return false;
    };
    const withTurnIn = TUTORIAL.steps.filter((st) => st.turnInFlag);
    expect(withTurnIn.map((st) => st.key)).toEqual(['deliver_letter', 'riddle']);
    for (const step of withTurnIn) {
      const before = TUTORIAL.steps.slice(0, TUTORIAL.steps.indexOf(step)).map((st) => st.doneFlag);
      // Frühere Schritte erledigt, ihre Abgabe-Flags (z. B. has_letter) liegen vor.
      const earlier = TUTORIAL.steps.slice(0, TUTORIAL.steps.indexOf(step)).flatMap((st) => (st.turnInFlag ? [st.turnInFlag] : []));
      const flags = new Set(['arrival_seen', ...before, ...earlier, step.turnInFlag!]);
      expect(completes(step, flags), `${step.key} mit ${step.turnInFlag}`).toBe(true);
      expect(questMarker(step.key, [...flags], 'frost', step.target.map)?.kind).toBe('?');
      const without = new Set([...flags].filter((f) => f !== step.turnInFlag));
      if (step.key === 'deliver_letter') expect(completes(step, without), 'ohne Brief nichts abzugeben').toBe(false);
      else expect(before, 'Rätsel: turnInFlag ist der Abschluss des Vorschritts').toContain(step.turnInFlag);
    }
  });
});
