import { describe, it, expect } from 'vitest';
import { ARENAS, ARENA_KEYS, arenaForEnemy, type ArenaKey } from '../arenas';
import { castShadows, coverToCanvas, DEFAULT_SHADOW, shareBudget, type Glyph, type ThemeOptions } from './common';
import { LIBRARY_GLYPHS, LIBRARY_THEME, libraryThemePlan } from './library';
import { COURTYARD_GLYPHS, COURTYARD_THEME, courtyardThemePlan } from './courtyard';
import { ARCHIVE_GLYPHS, ARCHIVE_THEME, archiveThemePlan } from './archive';
import { battleAssetKeys } from '../assets';
import { slotPosition, fitFigure, ACTOR_BOX } from '../layout';
import type { GraphicsProfile } from '../../state/graphicsProfile';
import manifest from '../../../public/battle/manifest.json';

const PROFILES: GraphicsProfile[] = ['low', 'high', 'ultra'];
const BUDGET = { low: 15, high: 60, ultra: 120 } as const;
const opts = (profile: GraphicsProfile, motion = true): ThemeOptions => ({
  profile, motion, backgroundAnimation: motion && profile !== 'low', particles: motion ? BUDGET[profile] : 0,
});
/** Arenen aus Teil D (Task 18) – je mit eigenem Thema, Kreis und gemalten Ebenen. */
const SERIES: ArenaKey[] = ['library', 'courtyard', 'archive'];

describe('Arenathemen: Profilverhalten (alle Arenen mit Thema)', () => {
  const themed = ARENA_KEYS.filter((k) => ARENAS[k].theme);

  it('Training und die Serienarenen haben ein eigenes Thema', () => {
    expect(themed).toEqual(expect.arrayContaining(['training', ...SERIES]));
  });

  it.each(themed)('%s: Niedrig still (kein Puls, keine Lichtbahnen, Kristalle, Runenlichter), Kreis dreht', (key) => {
    const p = ARENAS[key].theme!.plan(opts('low'));
    expect(p).toMatchObject({ circleSpin: true, circlePulse: false, runePulse: false, shaftSway: false, crystalFloat: false, shafts: 0, runeLights: 0, crystals: [] });
    expect(p.particles).toBeLessThanOrEqual(BUDGET.low);
  });

  it.each(themed)('%s: Hoch ≤ Ultra, alles bewegt sich, Partikel nie über dem Budget', (key) => {
    const high = ARENAS[key].theme!.plan(opts('high'));
    const ultra = ARENAS[key].theme!.plan(opts('ultra'));
    expect(ultra.runeLights).toBeGreaterThan(high.runeLights);
    expect(ultra.shafts).toBeGreaterThanOrEqual(high.shafts);
    expect(ultra.crystals.length).toBeGreaterThanOrEqual(high.crystals.length);
    expect(ultra.particles).toBeGreaterThanOrEqual(high.particles);
    for (const [p, b] of [[high, BUDGET.high], [ultra, BUDGET.ultra]] as const) {
      expect(p.particles).toBeLessThanOrEqual(b);
      expect(p.circlePulse && p.runePulse && p.shaftSway && p.crystalFloat).toBe(true);
    }
    // Knappes Budget (z. B. Energiesparmodus) deckelt hart.
    expect(ARENAS[key].theme!.plan({ ...opts('ultra'), particles: 7 }).particles).toBeLessThanOrEqual(7);
  });

  it.each(themed)('%s: reduzierte Bewegung – alles steht, keine Partikel', (key) => {
    for (const profile of PROFILES) {
      const p = ARENAS[key].theme!.plan(opts(profile, false));
      expect(p).toMatchObject({ circleSpin: false, circlePulse: false, runePulse: false, shaftSway: false, crystalFloat: false, particles: 0 });
    }
  });

  it.each(themed)('%s: Kristalle wenige, im Bild, oberhalb der Kartenhand', (key) => {
    const p = ARENAS[key].theme!.plan(opts('ultra'));
    expect(p.crystals.length).toBeLessThanOrEqual(3);
    for (const [u, v, k] of p.crystals) {
      expect(u).toBeGreaterThan(0.1); expect(u).toBeLessThan(0.9); expect(v).toBeGreaterThan(0.05); expect(v).toBeLessThan(0.6); expect(k).toBeLessThanOrEqual(1);
    }
  });
});

describe('Schatten je Profil', () => {
  it('Niedrig nur Fußschatten, Hoch ein Schlagschatten, Ultra mit Gegenlicht ein zweiter (falls das Thema einen hat)', () => {
    for (const key of ARENA_KEYS) {
      const style = ARENAS[key].theme?.shadow ?? DEFAULT_SHADOW;
      expect(castShadows(style, 'blob', 0)).toEqual([]);
      expect(castShadows(style, 'soft', 0)).toHaveLength(1);
      expect(castShadows(style, 'dynamic', 0)).toHaveLength(style.secondary ? 2 : 1);
      for (const c of castShadows(style, 'dynamic', 1)) { expect(c.alpha).toBeGreaterThan(0); expect(c.alpha).toBeLessThanOrEqual(0.45); }
    }
  });

  it('Trainingsarena unverändert (Gate): weg von der Mitte, 28 % schwarz', () => {
    expect(castShadows(DEFAULT_SHADOW, 'soft', 0)).toEqual([{ dx: -0.5, w: 1.4, h: 0.24, angle: 8, alpha: 0.28, color: '#000000' }]);
    expect(castShadows(DEFAULT_SHADOW, 'soft', 1)[0]!.dx).toBe(0.5);
  });

  it('Bibliothek: Licht aus dem Fenster in der Mitte – Schatten nach außen, Kerzenlicht wirft den zweiten nach innen', () => {
    const [a, b] = castShadows(LIBRARY_THEME.shadow, 'dynamic', 0);
    expect(a!.dx).toBeLessThan(0);
    expect(b!.dx).toBeGreaterThan(0);
    expect(b!.alpha).toBeLessThan(a!.alpha);
  });
});

describe('Runenzeichen der Kampfkreise', () => {
  const sets: [string, Glyph[]][] = [['library', LIBRARY_GLYPHS], ['courtyard', COURTYARD_GLYPHS], ['archive', ARCHIVE_GLYPHS]];
  it.each(sets)('%s: nur Bögen, Ringe und Punkte (keine Buchstabenstriche), je ≥ 2 Teile mit Punkt, alle verschieden', (_k, glyphs) => {
    expect(glyphs.length).toBeGreaterThanOrEqual(3);
    for (const g of glyphs) {
      expect(g.length).toBeGreaterThanOrEqual(2);
      expect(g.some((p) => p.k === 'dot')).toBe(true);
      for (const p of g) {
        expect(['dot', 'ring', 'arc']).toContain(p.k);
        expect(Math.abs(p.x) + p.r).toBeLessThanOrEqual(1.25);
        expect(Math.abs(p.y) + p.r).toBeLessThanOrEqual(1.25);
      }
    }
    expect(new Set(glyphs.map((g) => JSON.stringify(g))).size).toBe(glyphs.length);
  });
});

describe('Serienarenen: Zuordnung und Assets', () => {
  it('Gegner kämpfen in ihrer Arena (Spec §8.1)', () => {
    expect(arenaForEnemy('book_wyrm')).toBe('library');
    expect(arenaForEnemy('shadow_spirit')).toBe('library');
    expect(arenaForEnemy('frostling')).toBe('courtyard');
    expect(arenaForEnemy('rune_golem')).toBe('archive');
  });

  it.each(SERIES)('%s: gemalter Hinter- und Vordergrund im Manifest', (key) => {
    const files = manifest.files as Record<string, string>;
    expect(files[`arena:${key}:backdrop`]).toBe(`${key}/backdrop.webp`);
    expect(files[`arena:${key}:foreground`]).toBe(`${key}/foreground.webp`);
    expect(battleAssetKeys(key)).toEqual(expect.arrayContaining([`arena:${key}:backdrop`, `arena:${key}:foreground`, `arena:${key}:circle`]));
  });
});

// Kartenhand ≤ 28 % unten; Figuren nach layout.ts. Schwebende Dinge (Bücher, Kristalle) nie auf dem Kopf einer Figur.
const VIEWPORTS = [[667, 375], [844, 390], [1180, 820], [1920, 1080]] as const;
function expectClearOfFigures(points: readonly (readonly number[])[]): void {
  for (const [w, h] of VIEWPORTS) {
    const map = coverToCanvas(w, h);
    const heads = ([0, 1] as const).map((team) => {
      const s = slotPosition(team, 0, 1, w, h);
      const fit = fitFigure(ACTOR_BOX.h, s);
      return { x: s.x, y: fit.headY + 20 * s.scale, r: ACTOR_BOX.w * 0.5 * s.scale };
    });
    for (const [u, v] of points) {
      const q = map(u!, v!);
      expect(q.y, `${w}×${h} ${u}/${v}`).toBeLessThan(h * 0.72);
      for (const hd of heads) expect(Math.hypot(q.x - hd.x, q.y - hd.y), `${w}×${h} ${u}/${v} auf Kopf`).toBeGreaterThan(hd.r);
    }
  }
}
const inPicture = (pts: readonly (readonly number[])[], maxV = 0.62) => {
  for (const [u, v] of pts) { expect(u).toBeGreaterThan(0); expect(u).toBeLessThan(1); expect(v).toBeGreaterThan(0); expect(v).toBeLessThan(maxV); }
};

describe('Bibliothek: Lagen', () => {
  it('Bücher und Kristalle oberhalb der Kartenhand und nicht auf dem Kopf einer Figur', () => {
    const p = libraryThemePlan(LIBRARY_THEME, opts('ultra'));
    expectClearOfFigures([...p.books, ...p.crystals]);
  });

  it('Lichtquellen des Bildes liegen im gemalten Bild (Bildanteile 0..1)', () => {
    const g = LIBRARY_THEME.glows;
    inPicture([...g.chandeliers, ...g.sconces, g.lamp, LIBRARY_THEME.light.from, ...LIBRARY_THEME.books.at]);
  });
});

describe('Innenhof: Lagen und Stimmung', () => {
  it('Kristalle nicht auf den Köpfen, Nebel hinter den Figuren (oberhalb ihrer Füße), Blätterquellen oben', () => {
    const p = courtyardThemePlan(COURTYARD_THEME, opts('ultra'));
    expectClearOfFigures(p.crystals);
    inPicture(p.mist);
    // Nebel liegt über dem Fußpunkt der Gegner (0,52 der Höhe) bzw. knapp darunter, nie im Bereich der Kartenhand.
    for (const [, v] of p.mist) expect(v).toBeLessThan(0.62);
    for (const [, v] of COURTYARD_THEME.ambient.petalSources) expect(v).toBeLessThan(0.25);
    inPicture([...COURTYARD_THEME.glows.lanterns, COURTYARD_THEME.glows.fountain, COURTYARD_THEME.ambient.glintAt]);
  });

  it('Niedrig: stehender Nebel (keine Partikel), Ultra: mehr Nebel und Blätter als Hoch', () => {
    const low = courtyardThemePlan(COURTYARD_THEME, opts('low'));
    expect(low).toMatchObject({ mistDrift: false, petals: 0, glints: 0, lanterns: 0, fountain: false });
    expect(low.mist.length).toBeGreaterThan(0);
    const high = courtyardThemePlan(COURTYARD_THEME, opts('high'));
    const ultra = courtyardThemePlan(COURTYARD_THEME, opts('ultra'));
    expect(ultra.mist.length).toBeGreaterThan(high.mist.length);
    expect(ultra.petals).toBeGreaterThan(high.petals);
    expect(ultra.lanterns).toBeGreaterThan(high.lanterns);
  });

  it('Mond oben links: Schatten nach rechts, Laternen werfen in Ultra den zweiten nach links', () => {
    for (const team of [0, 1] as const) {
      const [a, b] = castShadows(COURTYARD_THEME.shadow, 'dynamic', team);
      expect(a!.dx).toBeGreaterThan(0);
      expect(b!.dx).toBeLessThan(0);
    }
  });
});

describe('Archiv: Lagen und Stimmung', () => {
  it('Kristalle nicht auf den Köpfen, Siegel, Kerzen und Gitter liegen im gemalten Bild', () => {
    const p = archiveThemePlan(ARCHIVE_THEME, opts('ultra'));
    expectClearOfFigures(p.crystals);
    inPicture([...ARCHIVE_THEME.seals.at, ...ARCHIVE_THEME.glows.candles, ARCHIVE_THEME.light.from]);
  });

  it('Lichtstrahl fällt vom Gitter nach rechts unten und endet über der Kartenhand', () => {
    const t = ARCHIVE_THEME.light;
    expect(t.tilt).toBeGreaterThan(0);
    expect(t.from[1] + t.length * Math.cos(t.tilt)).toBeLessThan(0.72);
  });

  it('Niedrig: keine Siegel, Kerzen, Partikel; Ultra: mehr Siegel und Staub als Hoch', () => {
    expect(archiveThemePlan(ARCHIVE_THEME, opts('low'))).toMatchObject({ seals: [], candles: 0, dust: 0, motes: 0, shafts: 0 });
    const high = archiveThemePlan(ARCHIVE_THEME, opts('high'));
    const ultra = archiveThemePlan(ARCHIVE_THEME, opts('ultra'));
    expect(ultra.seals.length).toBeGreaterThan(high.seals.length);
    expect(ultra.dust).toBeGreaterThan(high.dust);
  });

  it('Licht von oben links: Schatten nach rechts', () => {
    for (const team of [0, 1] as const) expect(castShadows(ARCHIVE_THEME.shadow, 'soft', team)[0]!.dx).toBeGreaterThan(0);
  });
});

describe('shareBudget', () => {
  it('verteilt der Reihe nach und nie über dem Budget', () => {
    expect(shareBudget(10, [4, 8])).toEqual([4, 6]);
    expect(shareBudget(0, [4, 8])).toEqual([0, 0]);
    expect(shareBudget(-3, [1])).toEqual([0]);
    expect(shareBudget(Number.NaN, [1])).toEqual([0]);
  });
});
