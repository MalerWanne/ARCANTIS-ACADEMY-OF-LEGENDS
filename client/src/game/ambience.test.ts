import { describe, expect, it } from 'vitest';
import { PARTICLE_KINDS, creatureKinds, creatureSchedule, flightDurationMs, particleCount, samplePath, shadowFor, type ShadowOut } from './ambience';
import type { Light } from './map';

const outside = (p: readonly [number, number]) => p[0] < 0 || p[0] > 1 || p[1] < 0 || p[1] > 1;

describe('creatureSchedule', () => {
  it('liefert in einer Minute mindestens zwei Flüge, die außerhalb der Kartenfläche beginnen und enden', () => {
    const flights = creatureSchedule(42, 60000);
    expect(flights.length).toBeGreaterThanOrEqual(2);
    for (const f of flights) {
      expect(['owl', 'wisp', 'moth']).toContain(f.kind);
      expect(f.path.length).toBeGreaterThanOrEqual(3);
      expect(outside(f.path[0]!), `Start ${JSON.stringify(f.path[0])}`).toBe(true);
      expect(outside(f.path[f.path.length - 1]!), `Ende ${JSON.stringify(f.path.at(-1))}`).toBe(true);
      expect(f.atMs).toBeGreaterThanOrEqual(0);
      expect(f.atMs).toBeLessThan(60000);
    }
  });

  it('ist deterministisch und hängt vom Seed ab', () => {
    expect(creatureSchedule(42, 60000)).toEqual(creatureSchedule(42, 60000));
    expect(creatureSchedule(7, 60000)).not.toEqual(creatureSchedule(42, 60000));
  });

  it('Flüge überschneiden sich nie (eine Kreatur zur Zeit genügt)', () => {
    for (const seed of [1, 2, 3, 42, 99, 1234]) {
      const flights = creatureSchedule(seed, 600000);
      for (let i = 1; i < flights.length; i++) {
        expect(flights[i]!.atMs, `Seed ${seed}, Flug ${i}`).toBeGreaterThanOrEqual(flights[i - 1]!.atMs + flightDurationMs(flights[i - 1]!));
      }
    }
  });

  it('samplePath läuft vom ersten zum letzten Punkt', () => {
    const path: [number, number][] = [[-0.2, 0.5], [0.3, 0.4], [0.7, 0.6], [1.2, 0.5]];
    const out = { x: 0, y: 0 };
    samplePath(path, 0, out);
    expect(out).toEqual({ x: -0.2, y: 0.5 });
    samplePath(path, 1, out);
    expect(out.x).toBeCloseTo(1.2);
    expect(out.y).toBeCloseTo(0.5);
    samplePath(path, 0.5, out);
    expect(out.x).toBeGreaterThan(0.3);
    expect(out.x).toBeLessThan(0.7);
  });
});

describe('creatureKinds (Profil)', () => {
  it('Niedrig keine, Hoch zwei Arten, Ultra alle', () => {
    expect(creatureKinds(0)).toEqual([]);
    expect(creatureKinds(2)).toHaveLength(2);
    expect(creatureKinds(Infinity)).toEqual(['owl', 'wisp', 'moth']);
  });

  it('der Flugplan nutzt nur die erlaubten Arten', () => {
    const kinds = creatureKinds(2);
    const flights = creatureSchedule(42, 600000, kinds);
    expect(flights.length).toBeGreaterThan(0);
    for (const f of flights) expect(kinds).toContain(f.kind);
    expect(creatureSchedule(42, 600000, [])).toEqual([]);
  });
});

describe('particleCount', () => {
  it("quality 'low' halbiert jede Partikelart", () => {
    for (const kind of PARTICLE_KINDS) {
      const high = particleCount(kind, 'high');
      expect(high, kind).toBeGreaterThan(0);
      expect(particleCount(kind, 'low'), kind).toBe(high / 2);
    }
  });
});

describe('shadowFor', () => {
  const lamp: Light = { name: 'lamp', kind: 'point', x: 5, y: 5, color: '#FFD27A', radius: 3 };
  const out: ShadowOut = { dx: 0, dy: 0, alpha: 0 };

  it('zeigt von der nächsten Lichtquelle weg und wird mit Abstand länger und blasser', () => {
    shadowFor(6, 5, [lamp], out);
    expect(out.dx).toBeGreaterThan(0);
    expect(Math.abs(out.dy)).toBeLessThan(1e-9);
    const near = { len: Math.hypot(out.dx, out.dy), alpha: out.alpha };
    shadowFor(5, 8, [lamp], out);
    expect(out.dy).toBeGreaterThan(0);
    expect(Math.abs(out.dx)).toBeLessThan(1e-9);
    expect(Math.hypot(out.dx, out.dy)).toBeGreaterThan(near.len);
    expect(out.alpha).toBeLessThan(near.alpha);
  });

  it('wählt die nächste Lichtquelle', () => {
    const other: Light = { ...lamp, name: 'b', x: 10, y: 5 };
    shadowFor(9, 5, [lamp, other], out);
    expect(out.dx).toBeLessThan(0);
  });

  it('fällt fern aller Lichter auf einen schwachen Mondschatten nach vorn zurück', () => {
    shadowFor(30, 30, [lamp], out);
    expect(out.dx).toBeGreaterThan(0);
    expect(out.dy).toBeGreaterThan(0);
    expect(out.alpha).toBeGreaterThan(0);
    expect(out.alpha).toBeLessThan(0.3);
    shadowFor(1, 1, [], out);
    expect(out.alpha).toBeGreaterThan(0);
  });

  it('erzeugt kein neues Objekt (schreibt in out)', () => {
    const ret = shadowFor(6, 5, [lamp], out);
    expect(ret).toBe(out);
  });
});
