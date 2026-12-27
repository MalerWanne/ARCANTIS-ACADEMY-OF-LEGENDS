import { describe, expect, it } from 'vitest';
import { ApiError } from '../../net/api';
import { exitOutcomeOf } from './EmergencyExit';

describe('Notausgang: Serverantwort auf POST combat/abandon (E2)', () => {
  it('409 not_abandonable mit gesundem Zustand → zurück in den Kampf', () => {
    const state = { inCombat: true, combatRef: 'r', status: 'active' };
    expect(exitOutcomeOf(new ApiError(409, 'not_abandonable', 'x', { state }))).toEqual({ kind: 'resume', view: state });
  });
  it('409 not_in_combat → schon beendet', () => {
    expect(exitOutcomeOf(new ApiError(409, 'not_in_combat', 'x'))).toEqual({ kind: 'ended' });
  });
  it('Netzfehler → Meldung, Dialog bleibt', () => {
    expect(exitOutcomeOf(new ApiError(0, 'network', 'x'))).toMatch(/Keine Verbindung/);
  });
  it('andere Ablehnung → Servertext', () => {
    expect(exitOutcomeOf(new ApiError(429, 'rate_limited', 'Zu viele Anfragen.'))).toBe('Zu viele Anfragen.');
  });
});
