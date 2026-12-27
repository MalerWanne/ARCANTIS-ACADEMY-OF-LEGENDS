import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { BattleHud } from './BattleHud';
import { useCombat } from '../combatStore';
import type { CombatView } from '../types';

afterEach(() => { cleanup(); useCombat.getState().reset(); });

// Kampf endete, bevor je ein voller Zustand mit eigener Figur kam (`shown.you` fehlt): kein Ergebnisbildschirm, nur der
// schlichte Abschluss (BattleEnd). Seine Sieg-/Niederlage-Zeilen sind also erreichbar (Abschlussreview M3-C, Minor 7).
function endWithoutYou(view: Partial<CombatView>) {
  const v = { inCombat: false, combatRef: 'r', participants: [], events: [], ...view } as unknown as CombatView;
  useCombat.setState({ view: v, shown: v, ui: 'result', endedOnServer: false });
  return render(<BattleHud locate={() => null} reducedMotion profile="low" />);
}

describe('BattleEnd ohne eigene Figur in der Sicht', () => {
  it('Sieg: Titel und Belohnungszeile', () => {
    const { getByText } = endWithoutYou({ result: 'victory', rewards: { xp: 2, gold: 0, levelUp: null, unlocks: [], milestones: [] } as never });
    expect(getByText('Sieg')).toBeTruthy();
    expect(getByText('+2 EP · +0 Gold')).toBeTruthy();
  });

  it('Niederlage: Titel und Hinweis ohne Verluste', () => {
    const { getByText } = endWithoutYou({ result: 'defeat' });
    expect(getByText('Niederlage')).toBeTruthy();
    expect(getByText(/Keine Verluste/)).toBeTruthy();
  });
});
