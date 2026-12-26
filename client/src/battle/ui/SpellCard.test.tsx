import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { SpellCardFace } from './SpellCard';
import type { CardDef } from '../types';

afterEach(cleanup);

const card = (key: string, school = 'inferno'): CardDef => ({
  key, name: 'Glutfunke', school, rarity: 'common', essence: 1, mana: 4, accuracy: 95, target: 'enemy', speed: 'fast',
  value: { kind: 'damage', amount: 30 }, effects: [], text: '',
});

describe('Kartenillustration', () => {
  it('gelieferte Illustration ersetzt das Schulsymbol in der Bildfläche', () => {
    const { container } = render(<SpellCardFace card={card('inferno.glutfunke')} blocked={null} />);
    const art = container.querySelector('.sc-art')!;
    expect(art.classList.contains('has-img')).toBe(true);
    expect(art.querySelector('img')!.getAttribute('src')).toBe('/battle/cards/inferno.glutfunke.webp');
    expect(art.querySelector('.sc-art-glyph')).toBeNull();
  });

  it('ohne geliefertes Bild bleibt das Schulsymbol (keine Anfrage ins Leere)', () => {
    const { container } = render(<SpellCardFace card={card('inferno.flammensturm')} blocked={null} />);
    const art = container.querySelector('.sc-art')!;
    expect(art.querySelector('img')).toBeNull();
    expect(art.querySelector('.sc-art-glyph')).not.toBeNull();
  });

  it('Bild lädt nicht (404/kaputt) → zurück zum Schulsymbol', () => {
    const { container } = render(<SpellCardFace card={card('frost.kristallschild', 'frost')} blocked={null} />);
    fireEvent.error(container.querySelector('.sc-art img')!);
    const art = container.querySelector('.sc-art')!;
    expect(art.querySelector('img')).toBeNull();
    expect(art.classList.contains('has-img')).toBe(false);
    expect(art.querySelector('.sc-art-glyph')).not.toBeNull();
  });
});
