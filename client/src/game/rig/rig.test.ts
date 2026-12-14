import { describe, expect, it } from 'vitest';
import { CHARACTER_OPTIONS, optionColor, type Appearance } from '@shared/data';
import { DIRS } from '../iso';
import { LAYERS, RIG_PARTS, VIEWS, rigTextureKey, viewForDir } from './views';
import { rigPart, rigSvg } from './rigSvg';

const BASE: Appearance = {
  body: 'average', skin: 's2', face: 'soft', eyes: 'bright', eyeColor: 'amber',
  hair: 'short', hairColor: 'chestnut', outfit: 'novice', robeColor: 'midnight',
};
const HAIRS = CHARACTER_OPTIONS.hair.map((o) => o.key);

describe('viewForDir', () => {
  it('spiegelt die westlichen Richtungen', () => {
    expect(viewForDir('w')).toEqual({ view: 'e', flip: true });
    expect(viewForDir('sw')).toEqual({ view: 'se', flip: true });
    expect(viewForDir('nw')).toEqual({ view: 'ne', flip: true });
    expect(viewForDir('e')).toEqual({ view: 'e', flip: false });
    expect(viewForDir('n')).toEqual({ view: 'n', flip: false });
    expect(viewForDir('s')).toEqual({ view: 's', flip: false });
  });

  it('hat für jede der acht Richtungen eine gezeichnete Ansicht', () => {
    for (const d of DIRS) expect(VIEWS).toContain(viewForDir(d).view);
  });
});

describe('rigSvg', () => {
  it('jede Frisur zeigt in jeder Ansicht die Haarfarbe und unterscheidet sich von jeder anderen', () => {
    for (const view of VIEWS) {
      const seen = new Map<string, string>();
      for (const hair of HAIRS) {
        for (const hc of CHARACTER_OPTIONS.hairColor) {
          const svg = rigSvg({ ...BASE, hair, hairColor: hc.key }, 'tempest', view, 'hair');
          expect(svg.toLowerCase(), `${hair}/${hc.key}/${view}`).toContain(hc.color!.toLowerCase());
        }
        const svg = rigSvg({ ...BASE, hair }, 'tempest', view, 'hair');
        for (const [other, otherSvg] of seen) expect(svg, `${hair} = ${other} in ${view}`).not.toBe(otherSvg);
        seen.set(hair, svg);
      }
    }
  });

  it('die Robe enthält in jeder Ansicht und jedem Gewand die gewählte Robenfarbe', () => {
    for (const view of VIEWS) {
      for (const outfit of CHARACTER_OPTIONS.outfit) {
        for (const rc of CHARACTER_OPTIONS.robeColor) {
          const svg = rigSvg({ ...BASE, outfit: outfit.key, robeColor: rc.key }, 'frost', view, 'robe');
          expect(svg.toLowerCase(), `${outfit.key}/${rc.key}/${view}`).toContain(rc.color!.toLowerCase());
        }
      }
    }
  });

  it('die Rückansicht hat kein Gesicht, die Vorder- und Seitenansichten schon', () => {
    expect(rigSvg(BASE, 'tempest', 'n', 'head')).not.toContain('data-part="face"');
    for (const view of ['s', 'se', 'e'] as const) expect(rigSvg(BASE, 'tempest', view, 'head')).toContain('data-part="face"');
  });

  it('Augen- und Hautfarbe stehen im Kopf, die Schulfarbe als Saum in der Robe', () => {
    const head = rigSvg({ ...BASE, eyeColor: 'violet', skin: 's6' }, 'tempest', 's', 'head').toLowerCase();
    expect(head).toContain(optionColor('eyeColor', 'violet').toLowerCase());
    expect(head).toContain(optionColor('skin', 's6').toLowerCase());
    expect(rigSvg(BASE, 'inferno', 's', 'robe').toLowerCase()).toContain('#f2762e');
  });

  it('Körperbau, Gesichtsform, Augenform und Gewand verändern das Bild', () => {
    const differs = (field: keyof Appearance, part: (typeof RIG_PARTS)[number]) => {
      const opts = CHARACTER_OPTIONS[field].map((o) => o.key);
      const svgs = new Set(opts.map((k) => rigSvg({ ...BASE, [field]: k }, 'tempest', 'se', part)));
      expect(svgs.size, field).toBe(opts.length);
    };
    differs('body', 'robe');
    differs('face', 'head');
    differs('eyes', 'head');
    differs('outfit', 'robe');
  });

  it('jedes Teil ist ein eigenständiges SVG mit Drehpunkt im Ausschnitt', () => {
    for (const view of VIEWS) {
      for (const part of RIG_PARTS) {
        const p = rigPart(BASE, 'tempest', view, part, { beard: 'long', staff: true, glasses: true });
        expect(p.svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'), `${view}/${part}`).toBe(true);
        expect(p.svg).not.toMatch(/var\(--|NaN|undefined/);
        expect(p.layout.w).toBeGreaterThan(0);
        expect(p.layout.px).toBeGreaterThanOrEqual(p.layout.x);
        expect(p.layout.px).toBeLessThanOrEqual(p.layout.x + p.layout.w);
        expect(p.layout.py).toBeGreaterThanOrEqual(p.layout.y);
        expect(p.layout.py).toBeLessThanOrEqual(p.layout.y + p.layout.h);
      }
    }
  });

  it('Extras: Bart nur, wenn das Gesicht sichtbar ist; ohne Extras ist das Teil leer', () => {
    expect(rigSvg(BASE, 'tempest', 's', 'extras', { beard: 'long' })).toContain('data-extra="beard"');
    expect(rigSvg(BASE, 'tempest', 'n', 'extras', { beard: 'long' })).not.toContain('data-extra="beard"');
    expect(rigPart(BASE, 'tempest', 's', 'extras').empty).toBe(true);
  });

  it('Ebenen und Texturschlüssel', () => {
    for (const view of VIEWS) expect([...LAYERS[view]].sort()).toEqual([...RIG_PARTS].sort());
    expect(rigTextureKey('player', 'ne', 'armL')).toBe('rig:player:ne:armL');
  });
});
