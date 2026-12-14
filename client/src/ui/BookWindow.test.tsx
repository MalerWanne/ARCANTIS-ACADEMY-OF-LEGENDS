import { afterEach, describe, expect, it, vi } from 'vitest';
import { useRef, useState } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { BookWindow } from './BookWindow';

afterEach(cleanup);

describe('Lesefenster (BookWindow)', () => {
  const text = 'Erster Absatz mit <b>Markup</b>.\n\nZweite Zeile\nim Vers.';

  it('setzt Titel, Art und Absätze als reinen Text und fokussiert „Schließen“', () => {
    render(<BookWindow eyebrow="Inschrift" title="Sockel der Gründerstatue" text={text} onClose={() => undefined} />);
    const dialog = screen.getByRole('dialog', { name: 'Sockel der Gründerstatue' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(screen.getByText('Inschrift')).toBeTruthy();
    const paragraphs = dialog.querySelectorAll('.book-text p');
    expect(paragraphs).toHaveLength(2);
    expect(paragraphs[0]!.textContent).toBe('Erster Absatz mit <b>Markup</b>.');
    expect(dialog.querySelector('b')).toBeNull();
    expect(document.activeElement?.textContent).toBe('Schließen');
  });

  it('schließt per Knopf und per Escape; Escape erreicht die Spieltasten dahinter nicht', () => {
    const onClose = vi.fn();
    const behind = vi.fn();
    window.addEventListener('keydown', behind);
    render(<BookWindow eyebrow="Buch" title="Wennas Ausleihbuch" text="Text" onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Schließen' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    act(() => { fireEvent.keyDown(window, { key: 'Escape' }); });
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(behind).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Lesefenster schließen' }));
    expect(onClose).toHaveBeenCalledTimes(3);
    window.removeEventListener('keydown', behind);
  });

  it('gibt den Fokus beim Schließen an den neu eingehängten Interaktionsknopf zurück', () => {
    // Wie im Spiel: Der Knopf ist während des Lesens ausgehängt; beim Schließen entsteht ein neues Element.
    function Harness() {
      const [open, setOpen] = useState(false);
      const btn = useRef<HTMLButtonElement>(null);
      return (
        <>
          {!open && <button ref={btn} className="hud-interact" onClick={() => setOpen(true)}>Lesen</button>}
          {open && <BookWindow eyebrow="Buch" title="Wennas Ausleihbuch" text="Text" onClose={() => setOpen(false)} returnFocus={() => btn.current} />}
        </>
      );
    }
    render(<Harness />);
    const first = screen.getByRole('button', { name: 'Lesen' });
    first.focus();
    fireEvent.click(first);
    expect(document.activeElement?.textContent).toBe('Schließen');
    act(() => { fireEvent.keyDown(window, { key: 'Escape' }); });
    const again = screen.getByRole('button', { name: 'Lesen' });
    expect(again).not.toBe(first);
    expect(document.activeElement).toBe(again);
  });

  it('ohne Ersatz geht der Fokus an das vorher fokussierte Element, wenn es noch da ist', () => {
    const outside = document.createElement('button');
    document.body.append(outside);
    outside.focus();
    const { unmount } = render(<BookWindow eyebrow="Buch" title="T" text="Text" onClose={() => undefined} />);
    expect(document.activeElement).not.toBe(outside);
    unmount();
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });
});
