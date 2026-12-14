import type { ReactNode } from 'react';
import type { DiscoverResult } from '../../net/api';
import { BookWindow } from '../../ui/BookWindow';

type Kind = DiscoverResult['discovery']['kind'];

/** Art der Entdeckung als Überschrift im Lesefenster. */
export const DISCOVERY_LABELS: Record<Kind, string> = {
  book: 'Buch',
  inscription: 'Inschrift',
  crystal: 'Kristall',
  viewpoint: 'Aussichtspunkt',
  secret: 'Geheimnis',
};

const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

/** Schlichte Linienzeichen je Art (eigene Zeichnungen, keine fremden Symbole). */
const ICONS: Record<Kind, ReactNode> = {
  book: <svg viewBox="0 0 48 48"><path {...stroke} d="M24 12 C18 8 10 8 6 10 V38 C10 36 18 36 24 40 C30 36 38 36 42 38 V10 C38 8 30 8 24 12 Z M24 12 V40" /><path {...stroke} strokeWidth={1.4} d="M11 17 H19 M11 22 H19 M29 17 H37 M29 22 H37 M29 27 H35" /></svg>,
  inscription: <svg viewBox="0 0 48 48"><path {...stroke} d="M10 42 V14 Q10 6 24 6 Q38 6 38 14 V42 Z M6 42 H42" /><path {...stroke} strokeWidth={1.4} d="M16 16 H32 M16 22 H32 M16 28 H28 M16 34 H30" /></svg>,
  crystal: <svg viewBox="0 0 48 48"><path {...stroke} d="M24 4 L36 18 L24 44 L12 18 Z M12 18 H36 M24 4 L20 18 L24 44 L28 18 Z" /></svg>,
  viewpoint: <svg viewBox="0 0 48 48"><path {...stroke} d="M4 24 Q24 6 44 24 Q24 42 4 24 Z" /><circle {...stroke} cx="24" cy="24" r="7" /><circle cx="24" cy="24" r="2.5" fill="currentColor" /></svg>,
  secret: <svg viewBox="0 0 48 48"><circle {...stroke} cx="24" cy="18" r="9" /><path {...stroke} d="M20 26 L17 42 H31 L28 26" /><path {...stroke} strokeWidth={1.4} d="M8 8 L12 12 M40 8 L36 12 M6 26 H10 M42 26 H38" /></svg>,
};

/** Lesefenster einer Entdeckung: Titel, Text und Kind kommen aus der Serverantwort; Zähler aus dem Weltzustand. */
export function DiscoveryReader({ reading, total, onClose, returnFocus }: {
  reading: DiscoverResult; total: number; onClose: () => void; returnFocus?: () => HTMLElement | null;
}) {
  const { discovery, firstTime, count } = reading;
  return (
    <BookWindow
      eyebrow={DISCOVERY_LABELS[discovery.kind]}
      title={discovery.title}
      icon={ICONS[discovery.kind]}
      text={discovery.text}
      onClose={onClose}
      returnFocus={returnFocus}
      meta={
        <>
          <span className="discovery-status" data-first={firstTime}>{firstTime ? <strong>Neu entdeckt</strong> : 'Bereits entdeckt'}</span>
          <span className="discovery-count">Entdeckungen: {count} von {total}</span>
        </>
      }
    />
  );
}
