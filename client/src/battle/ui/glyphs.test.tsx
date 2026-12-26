import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Glyph, GLYPH_NAMES } from './SpellCard';

describe('Kampfsymbole', () => {
  it('Flucht und Zufallsziel haben verschiedene Symbole', () => {
    expect(renderToStaticMarkup(<Glyph name="flee" />)).not.toBe(renderToStaticMarkup(<Glyph name="random_enemy" />));
  });

  it('jedes Symbol hat eine eigene Form', () => {
    const shapes = GLYPH_NAMES.map((n) => renderToStaticMarkup(<Glyph name={n} />));
    expect(new Set(shapes).size).toBe(shapes.length);
  });
});
