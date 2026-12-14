import { useEffect, useId, useRef, type ReactNode } from 'react';

/**
 * Lesefenster im Buchstil (Arkane Buchmalerei): aufgeschlagenes Buch auf Pergament. Breit = Doppelseite (links Titel
 * und Angaben, rechts der Text), schmal/niedrig = eine Seite mit eigenem Bildlauf.
 * Schließen per Knopf, ×, Escape oder Antippen außerhalb; Escape wird abgefangen, damit dahinter kein Menü aufgeht.
 * Der Text wird als reiner Text gesetzt (kein HTML), Absätze über Leerzeilen, Zeilenumbrüche bleiben erhalten.
 */
export function BookWindow({ eyebrow, title, icon, meta, text, onClose, returnFocus }: {
  /** Art der Entdeckung, z. B. „Buch“, „Inschrift“. */
  eyebrow: string;
  title: string;
  icon?: ReactNode;
  /** Kleine Angaben unter dem Titel (z. B. Fundstatus, Fortschritt). */
  meta?: ReactNode;
  text: string;
  onClose: () => void;
  /**
   * Fokusziel nach dem Schließen, falls das vorher fokussierte Element nicht mehr im Dokument hängt (der
   * Interaktionsknopf wird während des Lesens ausgehängt und beim Schließen neu erzeugt).
   */
  returnFocus?: () => HTMLElement | null;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  // Fokus beim Öffnen auf „Schließen“, beim Schließen zurück: an das vorherige Element, sonst an returnFocus().
  // Läuft beim Aushängen nach den DOM-Änderungen desselben Commits, der neue Knopf ist dann schon eingehängt.
  const returnRef = useRef(returnFocus);
  useEffect(() => { returnRef.current = returnFocus; }, [returnFocus]);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => {
      const target = prev && prev !== document.body && prev.isConnected ? prev : returnRef.current?.() ?? null;
      target?.focus?.();
    };
  }, []);

  useEffect(() => {
    // Erfassungsphase: vor den Tastaturkürzeln der Welt (Escape → Menü, E → Interaktion).
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
        return;
      }
      if (e.key === 'Tab' && ref.current) {
        const items = [...ref.current.querySelectorAll<HTMLElement>('button:not([tabindex="-1"]), [tabindex="0"]')];
        if (items.length === 0) return;
        const first = items[0]!, last = items[items.length - 1]!;
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        return;
      }
      // Innerhalb des Buchs keine Spieltasten (E, Leertaste außerhalb eines Knopfs, WASD …).
      if (e.target instanceof HTMLElement && ref.current?.contains(e.target)) e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const paragraphs = text.split(/\n{2,}/);
  return (
    <div className="book-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="book" ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <button className="book-x" onClick={onClose} aria-label="Lesefenster schließen" tabIndex={-1}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6 L18 18 M18 6 L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
        </button>
        <div className="book-page book-page--left">
          {icon && <div className="book-icon" aria-hidden="true">{icon}</div>}
          <p className="book-eyebrow">{eyebrow}</p>
          <h2 className="book-title" id={titleId}>{title}</h2>
          <div className="book-rule" aria-hidden="true" />
          {meta && <div className="book-meta">{meta}</div>}
        </div>
        <div className="book-spine" aria-hidden="true" />
        <div className="book-page book-page--right">
          <div className="book-text" tabIndex={0} aria-label={`Text: ${title}`}>
            {paragraphs.map((p, i) => <p key={i}>{p}</p>)}
          </div>
          <button className="book-close" ref={closeRef} onClick={onClose}>Schließen</button>
        </div>
      </div>
    </div>
  );
}
