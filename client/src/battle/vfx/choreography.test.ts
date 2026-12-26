import { describe, expect, it } from 'vitest';
import fallbackJson from './_fallback.json';
import schema from './schema.json';
import { buildChoreographyMap, ChoreographyError, DURATION_CAPS, loadChoreographies, parseChoreography, STEP_KINDS } from './choreography';

const step = (o: Record<string, unknown> = {}) => ({ kind: 'flash', at: 0, dur: 100, params: {}, ...o });
const doc = (o: Record<string, unknown> = {}) => ({ key: 'x.y', full: [step()], short: [step()], ...o });

describe('parseChoreography', () => {
  it('liest _fallback.json', () => {
    const c = parseChoreography(fallbackJson);
    expect(c.key).toBe('_fallback');
    expect(c.signature).toBe(false);
    expect(c.full.length).toBeGreaterThan(0);
    expect(c.short.length).toBeGreaterThan(0);
  });

  it('lehnt unbekannte Schrittart mit Pfad ab', () => {
    expect(() => parseChoreography(doc({ full: [step(), step({ kind: 'eval' })] }))).toThrowError(ChoreographyError);
    try {
      parseChoreography(doc({ full: [step(), step({ kind: 'eval' })] }));
    } catch (e) {
      expect((e as ChoreographyError).path).toBe('full[1].kind');
    }
  });

  it('lehnt Dauer über 6000 ms ab, auch bei Signaturzaubern', () => {
    expect(() => parseChoreography(doc({ signature: true, full: [step({ dur: 6001 })] }))).toThrowError(/6000/);
  });

  it('erzwingt die Obergrenzen je Zauberklasse', () => {
    expect(() => parseChoreography(doc({ full: [step({ at: 1500, dur: 600 })] }))).toThrowError(ChoreographyError);
    expect(() => parseChoreography(doc({ short: [step({ at: 900, dur: 200 })] }))).toThrowError(ChoreographyError);
    expect(() => parseChoreography(doc({ full: [step({ at: 0, dur: DURATION_CAPS.normal.full })] }))).not.toThrow();
    expect(() => parseChoreography(doc({ signature: true, full: [step({ at: 3000, dur: 3000 })], short: [step({ at: 0, dur: 2500 })] }))).not.toThrow();
    expect(() => parseChoreography(doc({ signature: true, short: [step({ dur: 2501 })] }))).toThrowError(ChoreographyError);
  });

  it.each([
    ['kein Objekt', 'x'],
    ['Schlüssel fehlt', doc({ key: '' })],
    ['full keine Liste', doc({ full: {} })],
    ['at negativ', doc({ full: [step({ at: -1 })] })],
    ['dur NaN-Text', doc({ full: [step({ dur: '5' })] })],
    ['params Liste', doc({ full: [step({ params: [] })] })],
    ['minProfile ungültig', doc({ full: [step({ minProfile: 'extreme' })] })],
    ['signature kein Boolean', doc({ signature: 'ja' })],
  ])('lehnt ab: %s', (_n, json) => {
    expect(() => parseChoreography(json)).toThrowError(ChoreographyError);
  });

  it('schema.json nennt genau die Schrittarten des Parsers', () => {
    expect([...schema.$defs.step.properties.kind.enum].sort()).toEqual([...STEP_KINDS].sort());
  });
});

describe('Laden', () => {
  it('lädt die mitgelieferten Dateien samt _fallback', () => {
    const errors: string[] = [];
    const map = loadChoreographies((f) => errors.push(f));
    expect(errors).toEqual([]);
    expect(map.has('_fallback')).toBe(true);
  });

  it('überspringt fehlerhafte Dateien und meldet sie', () => {
    const errors: string[] = [];
    const map = buildChoreographyMap({ './_fallback.json': fallbackJson, './ok.json': doc(), './kaputt.json': { key: 'a' }, './schema.json': { foo: 1 } }, (f) => errors.push(f));
    expect([...map.keys()].sort()).toEqual(['_fallback', 'x.y']);
    expect(errors).toEqual(['./kaputt.json']);
  });

  it('meldet doppelte Schlüssel statt still zu überschreiben; die erste Datei gilt', () => {
    const errors: { file: string; message: string }[] = [];
    const first = doc({ full: [step({ kind: 'beam' })] });
    const second = doc({ full: [step({ kind: 'flash' })] });
    const map = buildChoreographyMap({ './_fallback.json': fallbackJson, './b.json': second, './a.json': first }, (file, e) => errors.push({ file, message: e.message }));
    expect(map.get('x.y')?.full[0]?.kind).toBe('beam');
    expect(errors).toHaveLength(1);
    expect(errors[0]?.file).toBe('./b.json');
    expect(errors[0]?.message).toMatch(/doppelter Schlüssel „x\.y“ \(schon in \.\/a\.json\)/);
  });

  it('verlangt _fallback (fehlend oder ungültig → Fehler)', () => {
    expect(() => buildChoreographyMap({ './ok.json': doc() })).toThrowError(/_fallback/);
    expect(() => buildChoreographyMap({ './_fallback.json': { key: '_fallback', full: 'x', short: [] } })).toThrowError(ChoreographyError);
  });

  it('Prototyp-Schlüssel sind keine gültigen Werte (minProfile „constructor“, „toString“)', () => {
    for (const minProfile of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      expect(() => parseChoreography(doc({ full: [step({ minProfile })] })), minProfile).toThrowError(ChoreographyError);
    }
  });
});
