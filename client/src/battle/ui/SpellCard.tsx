// Zauberkarte der Kampfhand (Direktive 05): Illustrationsfläche, Schulsymbol, Seltenheitsrahmen, Name, Essenz- und
// Manakosten, Wert, Trefferchance, Zielart (als Wort nur bei höchstens zwei Effekten, sonst nur Symbol), Effektsymbole;
// Detailtext in CardDetail. Rahmen als SVG im Stil „Arkane Buchmalerei“ mit Seltenheitsgravur (Signatur schimmert ab
// Profil „Hoch“). Alle Zahlen stammen aus CardDef.
import { useState, type CSSProperties, type ReactElement } from 'react';
import { schoolByKey, type SchoolKey } from '@shared/data';
import { SCHOOL_GLYPHS } from '../../ui/glyphs';
import { effectIcon, RARITY_LABELS, schoolLabel, targetLabel, valueText } from '../labels';
import type { CardDef, CardEffect } from '../types';
import { cardArtUrl } from './cardArt';
import { GENERIC_ICON, STATUS_ICON_URLS, statusIcon } from '../icons';

const ICONS: Record<string, ReactElement> = {
  damage: <path d="M4 20 L15 9 M13 5 L19 11 M15 3 L21 9 L19 11 L13 5 Z M4 20 L3 21 M6 14 L10 18" />,
  heal: <path d="M12 20 C5 15 3 11.5 3 8.5 A4.5 4.5 0 0 1 12 6.5 A4.5 4.5 0 0 1 21 8.5 C21 11.5 19 15 12 20 Z M12 9.5 V15 M9.3 12.2 H14.7" />,
  shield: <path d="M12 3 L19.5 6 V11.5 C19.5 16 16.5 19.4 12 21 C7.5 19.4 4.5 16 4.5 11.5 V6 Z" />,
  status: <path d="M12 3 L14.2 9.3 L21 9.5 L15.6 13.6 L17.5 20 L12 16.2 L6.5 20 L8.4 13.6 L3 9.5 L9.8 9.3 Z" />,
  control: <path d="M12 3 A9 9 0 1 0 12 21 A9 9 0 1 0 12 3 M12 7 V12 L15.5 14.5" />,
  cleanse: <path d="M12 3 C15 8 18 10.5 18 14.5 A6 6 0 0 1 6 14.5 C6 10.5 9 8 12 3 Z M9.5 15 A2.5 2.5 0 0 0 12 17.5" />,
  draw: <path d="M7 4 H15 V18 H7 Z M10 7 H18 V21 H10" />,
  essence: <path d="M12 2.5 L18 10 L12 21.5 L6 10 Z M6 10 H18 M12 2.5 V21.5" />,
  time: <path d="M7 3 H17 M7 21 H17 M8 3 C8 9 16 9 16 12 C16 15 8 15 8 21 M16 3 C16 9 8 9 8 12 C8 15 16 15 16 21" />,
  other: <path d="M12 4 V20 M4 12 H20" />,
  enemy: <path d="M12 3 A9 9 0 1 0 12 21 A9 9 0 1 0 12 3 M12 8 A4 4 0 1 0 12 16 A4 4 0 1 0 12 8 M12 1 V6 M12 18 V23 M1 12 H6 M18 12 H23" />,
  all_enemies: <path d="M7 6 A5 5 0 1 0 7 16 A5 5 0 1 0 7 6 M17 8 A5 5 0 1 0 17 18 A5 5 0 1 0 17 8" />,
  self: <path d="M12 3.5 A4 4 0 1 0 12 11.5 A4 4 0 1 0 12 3.5 M4.5 21 C5.5 15.5 8.5 13.5 12 13.5 C15.5 13.5 18.5 15.5 19.5 21" />,
  ally: <path d="M9 4 A3.5 3.5 0 1 0 9 11 A3.5 3.5 0 1 0 9 4 M2.5 20 C3.3 15.5 5.8 13.5 9 13.5 C12.2 13.5 14.7 15.5 15.5 20 M17 8 V14 M14 11 H20" />,
  // Flucht: Torbogen, aus dem ein Pfeil hinausführt (Zufallsziel: gekreuzte Pfeile, unten).
  flee: <path d="M4 21 V9 A5 5 0 0 1 14 9 V21 M2.5 21 H15.5 M9 14 H21 M18 11 L21 14 L18 17" />,
  random_enemy: <path d="M4 7 H8 L16 17 H20 M4 17 H8 L10.5 14 M13.5 10 L16 7 H20 M18 5 L20 7 L18 9 M18 15 L20 17 L18 19" />,
};

/** Namen der Kampfsymbole (Tests: jedes Symbol hat eine eigene Form). */
export const GLYPH_NAMES: readonly string[] = Object.keys(ICONS);

export function Glyph({ name, className = '' }: { name: string; className?: string }) {
  return (
    <svg className={`bt-glyph ${className}`} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {ICONS[name] ?? ICONS.other}
    </svg>
  );
}

/**
 * Symbol eines Karteneffekts: Statuseffekte zeigen das Symbol ihres Status (dieselben Zeichnungen wie die Statusleiste
 * im Kampf, als Maske in der Effektfarbe), alle anderen das Kampfsymbol ihrer Art. Gebaut nur aus CardEffect.
 */
export function EffectGlyph({ effect }: { effect: CardEffect }) {
  const kind = effectIcon(effect);
  const icon = effect.kind === 'status' ? statusIcon(effect.status).icon : GENERIC_ICON;
  const url = icon !== GENERIC_ICON ? STATUS_ICON_URLS[icon] : undefined;
  return (
    <span className={`sc-effect sc-effect--${kind}`} data-effect={effect.kind === 'status' ? `status:${effect.status ?? ''}` : effect.kind}>
      {url
        ? <span className="bt-glyph sc-status-glyph" style={{ '--icon': `url("${url}")` } as CSSProperties} />
        : <Glyph name={kind} />}
    </span>
  );
}

export function EffectIcons({ effects, max }: { effects: CardEffect[]; max: number }) {
  const shown = effects.slice(0, max);
  return (
    <span className="sc-effects" aria-hidden="true">
      {shown.map((e, i) => <EffectGlyph key={i} effect={e} />)}
      {effects.length > max && <span className="sc-effect sc-effect--more">+{effects.length - max}</span>}
    </span>
  );
}

/** Rahmen mit Seltenheitsgravur: gewöhnlich eine Linie, selten doppelt mit Rauten, Signatur dreifach mit Filigran. */
function CardFrame({ rarity }: { rarity: CardDef['rarity'] }) {
  return (
    <svg className="sc-frame" viewBox="0 0 72 100" preserveAspectRatio="none" aria-hidden="true">
      <rect x="1" y="1" width="70" height="98" rx="3" className="sc-frame-outer" vectorEffect="non-scaling-stroke" />
      {rarity !== 'common' && <rect x="3.5" y="3.5" width="65" height="93" rx="2" className="sc-frame-inner" vectorEffect="non-scaling-stroke" />}
      {rarity === 'signature' && <rect x="5.5" y="5.5" width="61" height="89" rx="1.5" className="sc-frame-third" vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}

function Corners({ rarity }: { rarity: CardDef['rarity'] }) {
  if (rarity === 'common') return null;
  return (
    <>
      {(['tl', 'tr', 'bl', 'br'] as const).map((c) => (
        <svg key={c} className={`sc-corner sc-corner--${c}`} viewBox="0 0 12 12" aria-hidden="true">
          {rarity === 'signature'
            ? <path d="M1 11 V5 Q1 1 5 1 H11 M3.5 11 V6 Q3.5 3.5 6 3.5 H11 M6 6 L7.5 4.5 L9 6 L7.5 7.5 Z" />
            : <path d="M1 11 V4 Q1 1 4 1 H11 M4 4 L5.5 2.5 L7 4 L5.5 5.5 Z" />}
        </svg>
      ))}
    </>
  );
}

export interface SpellCardProps {
  card: CardDef;
  /** Begründung, warum nicht wirkbar (cardRules.cardBlockReason); null = bezahlbar. */
  blocked: string | null;
  selected?: boolean;
  /** Kompakt (kleine Hand): weniger Text, nur Symbole. */
  compact?: boolean;
  /** Schimmer der Signaturkarte (ab Profil „Hoch“, ohne reduzierte Bewegung). */
  shimmer?: boolean;
  className?: string;
  style?: CSSProperties;
}

/** Reine Kartenfläche (Darstellung); Bedienung legt CardHand bzw. CardDetail darum. */
export function SpellCardFace({ card, blocked, selected = false, compact = false, shimmer = false, className = '', style }: SpellCardProps) {
  const school = schoolByKey(card.school);
  const value = valueText(card);
  const glyph = SCHOOL_GLYPHS[card.school as SchoolKey];
  // Gemalte Illustration, falls geliefert; lädt sie nicht, bleibt das Schulsymbol (kein leeres Feld).
  const artUrl = cardArtUrl(card.key);
  const [artFailed, setArtFailed] = useState<string | null>(null);
  const showArt = artUrl !== null && artFailed !== artUrl;
  return (
    <div
      className={`sc sc--${card.rarity} ${compact ? 'sc--compact' : ''} ${selected ? 'is-selected' : ''} ${blocked ? 'is-blocked' : ''} ${shimmer && card.rarity === 'signature' ? 'has-shimmer' : ''} ${className}`}
      style={{ '--school-a': school.colors[0], '--school-b': school.colors[1], ...style } as CSSProperties}
    >
      <div className={`sc-art ${showArt ? 'has-img' : ''}`} aria-hidden="true">
        {showArt
          ? <img className="sc-art-img" src={artUrl} alt="" decoding="async" draggable={false} onError={() => setArtFailed(artUrl)} />
          : glyph && <svg className="sc-art-glyph" viewBox="0 0 24 24" fill="currentColor" color="currentColor">{glyph}</svg>}
      </div>
      <CardFrame rarity={card.rarity} />
      <Corners rarity={card.rarity} />
      <span className="sc-cost sc-cost--essence" title="Essenz"><span>{card.essence}</span></span>
      <span className={`sc-cost sc-cost--mana ${card.mana === 0 ? 'is-zero' : ''}`} title="Mana"><span>{card.mana}</span></span>
      <span className="sc-school" title={schoolLabel(card.school)}>
        {glyph && <svg viewBox="0 0 24 24" fill="currentColor" color="currentColor" aria-hidden="true">{glyph}</svg>}
      </span>
      <span className="sc-name" lang="de" style={{ '--len': Math.max(6, ...card.name.split(/\s+/).map((w) => w.length)) } as CSSProperties}>{card.name}</span>
      <span className="sc-stats">
        <span className={`sc-value sc-value--${card.value.kind}`}>{value ? <><Glyph name={card.value.kind === 'none' ? 'other' : card.value.kind} />{card.value.amount}</> : '—'}</span>
        <span className="sc-acc" title="Trefferchance">{card.accuracy}%</span>
      </span>
      <span className="sc-meta">
        <span className="sc-target" title={targetLabel(card.target)}><Glyph name={card.target} />{!compact && card.effects.length <= 2 && <span>{targetLabel(card.target)}</span>}</span>
        <EffectIcons effects={card.effects} max={compact ? 2 : 4} />
      </span>
      {blocked && <span className="sc-block">{blocked}</span>}
    </div>
  );
}

/** Vorlesbare Zusammenfassung einer Karte (aria-label). */
export function cardAriaLabel(card: CardDef, blocked: string | null): string {
  const parts = [card.name, RARITY_LABELS[card.rarity], `${card.essence} Essenz`, `${card.mana} Mana`, valueText(card) ?? 'kein Hauptwert', `${card.accuracy} % Treffer`, targetLabel(card.target)];
  if (blocked) parts.push(`nicht wirkbar: ${blocked}`);
  return parts.join(', ');
}
