// Visueller Abgleich aller 24 Zauberkarten (M3-C Task 19, nur Dev): große Karte, Handgröße (kompakt), Herkunft der
// Illustration und die Wirkungszeilen der Detailansicht mit ihren Effektsymbolen. Die Kartendaten stammen aus
// cardCatalog.json, das tools/content/export-card-catalog.php mit derselben Server-Funktion erzeugt, die
// `CombatView.cards` füllt (CombatView::cardDef; Gleichstand prüft backend/tests/Unit/Combat/CardCatalogTest.php).
import { SCHOOLS } from '@shared/data';
import type { CSSProperties } from 'react';
import { cardDetailItems, RARITY_LABELS, schoolLabel, speedLabel, targetLabel } from '../labels';
import type { CardDef } from '../types';
import { cardArtUrl } from '../ui/cardArt';
import { CardDetailLines } from '../ui/CardDetail';
import { SpellCardFace } from '../ui/SpellCard';
import catalog from './cardCatalog.json';

export const CATALOG: readonly CardDef[] = (catalog as { cards: CardDef[] }).cards;

function CardTile({ card }: { card: CardDef }) {
  const art = cardArtUrl(card.key);
  return (
    <article className="cg-tile" data-spell={card.key}>
      <div className="cg-faces">
        <div className="cg-card cg-card--large"><SpellCardFace card={card} blocked={null} shimmer /></div>
        <div className="cg-card cg-card--hand" title="Handgröße (kompakt)"><SpellCardFace card={card} blocked={null} compact /></div>
      </div>
      <div className="cg-text">
        <h3 className="cg-name">{card.name}</h3>
        <p className="cg-sub">{RARITY_LABELS[card.rarity]} · {card.essence} Essenz · {card.mana} Mana · {card.accuracy} % · {targetLabel(card.target)} · {speedLabel(card.speed)}</p>
        <p className={`cg-art ${art ? 'is-painted' : 'is-fallback'}`}>{art ? 'Illustration (Figma)' : 'Ersatz: Schulsymbol'} · <code>{card.key}</code></p>
        <CardDetailLines card={card} items={cardDetailItems(card)} />
      </div>
    </article>
  );
}

export function CardGallery() {
  const painted = CATALOG.filter((c) => cardArtUrl(c.key) !== null).length;
  return (
    <main className="cg">
      <header className="cg-head">
        <h1>Kartenübersicht <small>nur Entwicklung</small></h1>
        <p>{CATALOG.length} Karten · {painted} mit Illustration · {CATALOG.length - painted} mit Ersatz. Daten wie <code>CombatView.cards</code> (Server), Bilder aus <code>battleArt.json</code>.</p>
      </header>
      {SCHOOLS.map((school) => {
        const cards = CATALOG.filter((c) => c.school === school.key);
        if (cards.length === 0) return null;
        return (
          <section key={school.key} className="cg-school" style={{ '--school-a': school.colors[0] } as CSSProperties}>
            <h2>{schoolLabel(school.key)}</h2>
            <div className="cg-grid">{cards.map((c) => <CardTile key={c.key} card={c} />)}</div>
          </section>
        );
      })}
    </main>
  );
}
