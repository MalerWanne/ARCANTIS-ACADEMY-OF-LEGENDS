import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { LoadError } from './LoadError';

afterEach(cleanup);

describe('Fehlerseite (LoadError)', () => {
  it('zeigt Überschrift, Grund, beide Knöpfe und aufklappbare technische Details', () => {
    const onReload = vi.fn(), onMenu = vi.fn();
    render(<LoadError failure={{ label: 'phaser', kind: 'timeout', attempts: 2 }} onReload={onReload} onMenu={onMenu} />);
    const dialog = screen.getByRole('alertdialog', { name: 'Die Welt konnte nicht geladen werden' });
    expect(dialog.textContent).toContain('zu lange gebraucht');
    expect(document.activeElement?.textContent).toBe('Erneut laden');

    fireEvent.click(screen.getByRole('button', { name: 'Erneut laden' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zum Hauptmenü' }));
    expect(onReload).toHaveBeenCalledOnce();
    expect(onMenu).toHaveBeenCalledOnce();

    const details = dialog.querySelector('details')!;
    expect(details.open).toBe(false);
    expect(details.querySelector('summary')!.textContent).toBe('Technische Details');
    const values = [...details.querySelectorAll('dd')].map((d) => d.textContent);
    expect(values).toEqual(['phaser', 'Zeitüberschreitung (timeout)', '2', expect.any(String)]);
    expect(values[3]).not.toBe('');
  });

  it('nennt je Fehlerart einen verständlichen Grund', () => {
    render(<LoadError failure={{ label: 'world/state', kind: 'http', attempts: 2 }} onReload={() => undefined} onMenu={() => undefined} />);
    expect(screen.getByText(/Internetverbindung/)).toBeTruthy();
    cleanup();
    render(<LoadError failure={{ label: 'figur', kind: 'decode', attempts: 1 }} onReload={() => undefined} onMenu={() => undefined} />);
    expect(screen.getByText(/beschädigt/)).toBeTruthy();
    cleanup();
    render(<LoadError failure={{ label: 'scene', kind: 'scene', attempts: 1 }} onReload={() => undefined} onMenu={() => undefined} />);
    expect(screen.getByText(/Spielgrafik konnte auf diesem Gerät nicht gestartet werden/)).toBeTruthy();
    expect(screen.getByText('Darstellung fehlgeschlagen (scene)')).toBeTruthy();
  });
});
