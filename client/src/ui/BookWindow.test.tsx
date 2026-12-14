import { afterEach, describe, expect, it, vi } from 'vitest';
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
});
