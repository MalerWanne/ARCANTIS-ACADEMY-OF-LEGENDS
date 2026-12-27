import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { DefeatScreen, PendingRewardDialog, VictoryScreen } from './BattleResult';
import type { RewardShown } from '../result';
import type { CardDef, CombatSummary } from '../types';

afterEach(() => { cleanup(); vi.useRealTimers(); });

const card: CardDef = {
  key: 'frost.frostnadel', name: 'Frostnadel', school: 'frost', rarity: 'common', essence: 1, mana: 4, accuracy: 95, target: 'enemy', speed: 'fast',
  value: { kind: 'damage', amount: 20 }, effects: [], text: '',
};
const summary: CombatSummary = { rounds: 6, damageDealt: 110, damageTaken: 29, healing: 12, crits: 1, reactions: 1 };
const reward: RewardShown = {
  xp: 25, gold: 7, levelUp: 2, leveled: true, unlocks: ['frost.frostnadel'], unlockedCards: { 'frost.frostnadel': card },
  progress: { before: { level: 1, xp: 90, xpLevelStart: 0, xpNext: 100 }, after: { level: 2, xp: 115, xpLevelStart: 100, xpNext: 250 } },
};
const base = { pending: false, alreadyDone: false, milestones: [], summary, short: false, shimmer: false };

describe('Siegbildschirm', () => {
  it('reduzierte Bewegung: alle Werte sofort sichtbar (Banner, EP, Gold, Zauber, Statistik, Stufe)', () => {
    const { container, getByText } = render(<VictoryScreen {...base} reward={reward} reducedMotion onLeave={() => {}} />);
    expect(getByText('Sieg')).toBeTruthy();
    expect(getByText('+25 EP')).toBeTruthy();
    expect(container.querySelector('.br-gold')!.textContent).toContain('+7 Gold');
    expect(container.querySelector('.br-card-name')!.textContent).toBe('Frostnadel');
    expect(container.querySelector('[data-stat="damageDealt"] dd')!.textContent).toBe('110');
    expect(container.querySelector('[data-stat="rounds"] dd')!.textContent).toBe('6');
    expect(container.querySelector('.br-levelup-num')!.textContent).toBe('2');
    expect(container.querySelector('.br-beam')).toBeNull(); // kein Lichtstrahl ohne Bewegung, Stufe bleibt lesbar
    expect(container.querySelectorAll('.br-step:not(.is-in)').length).toBe(0);
    const meter = container.querySelector('[role="meter"]')!;
    expect(meter.getAttribute('aria-valuenow')).toBe('15');
    expect(meter.getAttribute('aria-valuemax')).toBe('150');
  });

  it('mit Bewegung: nacheinander enthüllt, Stufenaufstieg mit Lichtstrahl', () => {
    vi.useFakeTimers();
    const { container } = render(<VictoryScreen {...base} reward={reward} reducedMotion={false} onLeave={() => {}} />);
    expect(container.querySelector('[data-step="gold"]')!.classList.contains('is-in')).toBe(false);
    act(() => { vi.advanceTimersByTime(800); });
    expect(container.querySelector('[data-step="xp"]')!.classList.contains('is-in')).toBe(true);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(container.querySelector('.br-beam')).not.toBeNull();
    act(() => { vi.advanceTimersByTime(4000); });
    expect(container.querySelectorAll('.br-step:not(.is-in)').length).toBe(0);
    expect(container.querySelector('.br-xp')!.getAttribute('data-stage')).toBe('to');
    expect(container.querySelector('.rbar-text')!.textContent).toContain('Stufe 2');
  });

  it('ausstehende Belohnung und bereits abgeschlossenes Tutorial werden ehrlich benannt', () => {
    const { getByText } = render(<VictoryScreen {...base} reward={null} pending alreadyDone reducedMotion onLeave={() => {}} />);
    expect(getByText(/mit deiner nächsten Aktion gutgeschrieben/)).toBeTruthy();
    expect(getByText(/keine erneute Belohnung/)).toBeTruthy();
  });

  it('Rückweg-Knopf ruft onLeave', () => {
    const onLeave = vi.fn();
    const { getByText } = render(<VictoryScreen {...base} reward={reward} reducedMotion onLeave={onLeave} />);
    fireEvent.click(getByText('Zurück in die Welt'));
    expect(onLeave).toHaveBeenCalledOnce();
  });
});

describe('Niederlage und ausstehende Belohnung', () => {
  it('Niederlage: „ohne Verlust in Sicherheit gebracht“, Statistik, Rückweg', () => {
    const onLeave = vi.fn();
    const { getByText, container } = render(<DefeatScreen summary={summary} reducedMotion={false} onLeave={onLeave} />);
    expect(getByText('Niederlage')).toBeTruthy();
    expect(getByText('Du wirst ohne Verlust in Sicherheit gebracht.')).toBeTruthy();
    expect(container.querySelector('[data-stat="damageTaken"] dd')!.textContent).toBe('29');
    fireEvent.click(getByText('Zurück zur Akademie'));
    expect(onLeave).toHaveBeenCalledOnce();
  });

  it('ausstehende Belohnung zeigt EP, Gold und Zauber aus der Serverantwort', () => {
    const onClose = vi.fn();
    const { getByText, container } = render(<PendingRewardDialog reward={reward} reducedMotion short={false} shimmer={false} onClose={onClose} />);
    expect(getByText('Belohnung gutgeschrieben')).toBeTruthy();
    expect(getByText('+25 EP')).toBeTruthy();
    expect(container.querySelector('.br-gold')!.textContent).toContain('+7 Gold');
    expect(container.querySelector('.br-card-name')!.textContent).toBe('Frostnadel');
    fireEvent.click(getByText('Weiter'));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
