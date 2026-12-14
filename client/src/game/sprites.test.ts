import { describe, expect, it } from 'vitest';
import { characterSvg } from './sprites';
import { NPCS } from './content';

describe('Figuren-SVG', () => {
  it('ist eigenständig (keine CSS-Variablen) und enthält Extras', () => {
    const v = NPCS.find((n) => n.key === 'vaelorian')!;
    const svg = characterSvg(v.appearance, v.school, v.extras);
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svg).not.toMatch(/var\(--/);
    expect(svg).toContain('#e8e4dc'); // Bart
    expect(svg.endsWith('</svg>')).toBe(true);
  });
});
