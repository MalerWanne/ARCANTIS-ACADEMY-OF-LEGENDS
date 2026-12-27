// Notausgang (Entscheidung E2, M3-C Task 26): erscheint NUR, wenn der Server den laufenden Kampf selbst als nicht
// ladbar gemeldet hat (GET combat/state `invalid: true`). „Kampf beenden“ fragt POST combat/abandon – der Server prüft
// erneut: beschädigt → beendet (aborted, combat_invalid, keine Belohnung, kein Verlust); fehlerfrei → 409
// not_abandonable mit dem aktuellen Zustand, dann geht es zurück in den Kampf; schon beendet → 409 not_in_combat.
// Ein gesunder Kampf lässt sich hier nie beenden (dafür gibt es die Flucht).
import { useState } from 'react';
import { ApiError } from '../../net/api';
import { combatApi } from '../combatApi';
import type { CombatView } from '../types';
import './battle.css';

export type ExitOutcome = { kind: 'abandoned' } | { kind: 'resume'; view: CombatView } | { kind: 'ended' };

export interface EmergencyExitProps {
  combatRef: string;
  onDone: (outcome: ExitOutcome) => void;
  onReload: () => void;
}

/** Antwort auf POST combat/abandon in ein Ergebnis übersetzen (null = Fehler mit Meldung, Dialog bleibt). */
export function exitOutcomeOf(e: unknown): ExitOutcome | string {
  if (!(e instanceof ApiError)) return 'Etwas ist schiefgelaufen. Bitte versuche es erneut.';
  if (e.code === 'not_abandonable') {
    const state = e.details.state;
    if (state && typeof state === 'object' && (state as CombatView).inCombat) return { kind: 'resume', view: state as CombatView };
  }
  if (e.code === 'not_in_combat') return { kind: 'ended' };
  if (e.isNetwork) return 'Keine Verbindung zum Spielserver. Bitte versuche es gleich noch einmal.';
  return e.message;
}

export function EmergencyExit({ combatRef, onDone, onReload }: EmergencyExitProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abandon = async () => {
    setBusy(true);
    setError(null);
    try {
      await combatApi.abandon(combatRef);
      onDone({ kind: 'abandoned' });
    } catch (e) {
      const out = exitOutcomeOf(e);
      if (typeof out === 'string') setError(out);
      else onDone(out);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="bt-end-backdrop bt-exit-backdrop">
      <section className="bt-end bt-exit" role="alertdialog" aria-modal="true" aria-labelledby="bt-exit-title" aria-describedby="bt-exit-text">
        <h2 id="bt-exit-title" className="bt-end-title">Kampf kann nicht fortgesetzt werden</h2>
        <p id="bt-exit-text" className="bt-end-line">
          Der Server kann diesen Kampf nicht mehr laden – sein gespeicherter Zustand ist beschädigt. Du kannst ihn hier
          beenden: ohne Belohnung und ohne Verlust (Erfahrung, Gold und Zauber bleiben, wie sie sind).
        </p>
        <p className="bt-end-line bt-exit-note">Der Server prüft vorher noch einmal. Läuft der Kampf doch fehlerfrei, kehrst du in ihn zurück.</p>
        {error && <p className="bt-exit-error" role="alert">{error}</p>}
        <div className="bt-ask-row">
          <button type="button" className="bt-seal bt-seal--wide" onClick={onReload} disabled={busy}><span className="bt-seal-label">Neu laden</span></button>
          <button type="button" className="bt-seal bt-seal--wide bt-seal--danger" onClick={() => { void abandon(); }} disabled={busy} autoFocus>
            <span className="bt-seal-label">{busy ? 'Server prüft …' : 'Kampf beenden'}</span>
          </button>
        </div>
      </section>
    </div>
  );
}
