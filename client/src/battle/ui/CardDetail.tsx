// Detailansicht einer Karte (Langdruck, Rechtsklick, Taste „i“): große Karte und alle Angaben in Worten, gebaut aus
// den strukturierten Daten (Wert, Effekte samt Bedingungen); der Kartentext erscheint, sobald der Content ihn liefert.
import { useEffect, useRef } from 'react';
import { cardDetailItems, RARITY_LABELS, schoolLabel, speedLabel, targetLabel } from '../labels';
import { EffectGlyph, Glyph, SpellCardFace } from './SpellCard';
import type { CardDef } from '../types';

export function CardDetail({ card, blocked, shimmer, onClose }: { card: CardDef; blocked: string | null; shimmer: boolean; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', onKey, true);
    return () => { window.removeEventListener('keydown', onKey, true); back?.focus?.(); };
  }, [onClose]);
  const items = cardDetailItems(card);
  return (
    <div className="bt-detail-backdrop" onClick={onClose}>
      <section className="bt-detail" role="dialog" aria-modal="true" aria-labelledby="bt-detail-name" onClick={(e) => e.stopPropagation()}>
        <div className="bt-detail-card"><SpellCardFace card={card} blocked={blocked} shimmer={shimmer} /></div>
        <div className="bt-detail-text">
          <h2 id="bt-detail-name" className="bt-detail-name">{card.name}</h2>
          <p className="bt-detail-sub">{schoolLabel(card.school)} · {RARITY_LABELS[card.rarity]}</p>
          <dl className="bt-detail-facts">
            <div><dt>Essenz</dt><dd>{card.essence}</dd></div>
            <div><dt>Mana</dt><dd>{card.mana}</dd></div>
            <div><dt>Treffer</dt><dd>{card.accuracy} %</dd></div>
            <div><dt>Ziel</dt><dd>{targetLabel(card.target)}</dd></div>
            <div><dt>Tempo</dt><dd>{speedLabel(card.speed)}</dd></div>
          </dl>
          <CardDetailLines card={card} items={items} />
          {card.text !== '' && <p className="bt-detail-flavor">{card.text}</p>}
          {blocked && <p className="bt-detail-block" role="note">Gerade nicht wirkbar: {blocked}</p>}
          <button ref={closeRef} type="button" className="bt-seal bt-seal--small bt-detail-close" onClick={onClose}>
            <span className="bt-seal-label">Schließen</span>
          </button>
        </div>
      </section>
    </div>
  );
}

/** Wirkungszeilen mit dem Symbol, das die Karte für denselben Effekt zeigt (Symbol und Text gehören sichtbar zusammen). */
export function CardDetailLines({ card, items }: { card: CardDef; items: ReturnType<typeof cardDetailItems> }) {
  if (items.length === 0) return <ul className="bt-detail-lines"><li>Keine weitere Wirkung</li></ul>;
  return (
    <ul className="bt-detail-lines bt-detail-lines--icons">
      {items.map((it, i) => (
        <li key={i}>
          <span aria-hidden="true" className="bt-detail-icon">
            {it.effect
              ? <EffectGlyph effect={it.effect} />
              : <span className={`sc-effect sc-effect--${card.value.kind}`}><Glyph name={card.value.kind} /></span>}
          </span>
          <span>{it.text}</span>
        </li>
      ))}
    </ul>
  );
}
