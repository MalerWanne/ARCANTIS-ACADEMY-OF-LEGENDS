// Alle 24 Karten (M3-C Task 19): jede Karte aus der Serverprojektion (cardCatalog.json = CombatView::cardDef, Gleichstand
// prüft PHPUnit CardCatalogTest) hat Illustration oder Schulsymbol-Ersatz, Effektsymbole und vollständige Detailtexte.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { cardDetailItems, effectIcon } from '../labels';
import { CardDetailLines } from '../ui/CardDetail';
import { SpellCardFace } from '../ui/SpellCard';
import { GENERIC_ICON, statusIcon } from '../icons';
import { CardGallery, CATALOG } from './CardGallery';

afterEach(cleanup);

const ROOT = join(__dirname, '..', '..', '..', '..');
const contentSpells = readdirSync(join(ROOT, 'content', 'spells')).flatMap((f) =>
  (JSON.parse(readFileSync(join(ROOT, 'content', 'spells', f), 'utf8')) as { spells: { key: string; name: string }[] }).spells);

describe('Kartenkatalog (Serverprojektion)', () => {
  it('enthält genau die 24 Zauber aus content/spells mit ihren Namen', () => {
    expect(CATALOG).toHaveLength(24);
    expect(CATALOG.map((c) => c.key).sort()).toEqual(contentSpells.map((s) => s.key).sort());
    for (const c of CATALOG) expect(c.name, c.key).toBe(contentSpells.find((s) => s.key === c.key)!.name);
  });

  it.each(CATALOG.map((c) => [c.key, c] as const))('%s: Bildfläche zeigt Illustration oder Schulsymbol', (_key, card) => {
    const { container } = render(<SpellCardFace card={card} blocked={null} />);
    const art = container.querySelector('.sc-art')!;
    const img = art.querySelector('img');
    const glyph = art.querySelector('.sc-art-glyph');
    expect(img !== null || glyph !== null).toBe(true);
    if (img) expect(img.getAttribute('src')).toBe(`/battle/cards/${card.key}.webp`);
  });

  it.each(CATALOG.map((c) => [c.key, c] as const))('%s: Effektsymbole aus CardDef, Statussymbol je Status', (_key, card) => {
    const { container } = render(<SpellCardFace card={card} blocked={null} />);
    const shown = [...container.querySelectorAll('.sc-effects > .sc-effect:not(.sc-effect--more)')];
    expect(shown.length).toBe(Math.min(4, card.effects.length));
    shown.forEach((el, i) => {
      const e = card.effects[i]!;
      expect(el.classList.contains(`sc-effect--${effectIcon(e)}`)).toBe(true);
      if (e.kind === 'status') {
        // Jeder Status der 24 Karten hat ein eigenes Symbol (kein allgemeines Ersatzsymbol).
        expect(statusIcon(e.status).icon, `${card.key}: ${e.status}`).not.toBe(GENERIC_ICON);
        expect(el.querySelector('.sc-status-glyph')).not.toBeNull();
      } else {
        expect(el.querySelector('svg.bt-glyph')).not.toBeNull();
      }
    });
  });

  it.each(CATALOG.map((c) => [c.key, c] as const))('%s: Detailtexte vollständig, je Zeile ein Symbol', (_key, card) => {
    const items = cardDetailItems(card);
    expect(items.length).toBe(card.effects.length + (card.value.kind === 'none' ? 0 : 1));
    for (const it of items) {
      // Kein Rückfalltext: jede Effektart, jeder Status und jede Bedingung der 24 Karten ist formuliert.
      expect(it.text, card.key).not.toMatch(/Weiterer Effekt|unter Bedingung|\?|^Effekt\b|undefined/);
    }
    const { container } = render(<CardDetailLines card={card} items={items} />);
    const lis = container.querySelectorAll('li');
    expect(lis).toHaveLength(items.length);
    lis.forEach((li) => expect(li.querySelector('.sc-effect')).not.toBeNull());
  });
});

describe('Kartenübersicht (Dev-Seite)', () => {
  it('zeigt alle 24 Karten nach Schulen, mit Zählung', () => {
    const { container } = render(<CardGallery />);
    expect(container.querySelectorAll('.cg-tile')).toHaveLength(24);
    expect(container.querySelectorAll('.cg-school')).toHaveLength(8);
    expect(container.querySelector('.cg-head')!.textContent).toContain('24 Karten · 24 mit Illustration · 0 mit Ersatz');
  });
});
