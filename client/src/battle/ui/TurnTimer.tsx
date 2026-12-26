// Entscheidungszeit der Runde: läuft gegen `deadlineAt` (Epoch-ms vom Server). Reine Anzeige – ob eine Frist
// abgelaufen ist, entscheidet der Server (verpasste Runde = Aussetzen).
import { useEffect, useState } from 'react';
import { COMBAT_CONFIG } from '@shared/data';

export function TurnTimer({ deadlineAt, paused, round }: { deadlineAt: number | null | undefined; paused: boolean; round: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!deadlineAt || paused) return;
    const t = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(t);
  }, [deadlineAt, paused]);
  const total = COMBAT_CONFIG.decisionSeconds;
  const left = deadlineAt ? Math.max(0, Math.ceil((deadlineAt - now) / 1000)) : null;
  // Der Kreis zeigt die 30 s Entscheidungszeit; die Abspielzugabe davor steht als volle Anzeige.
  const share = left === null ? 1 : Math.min(1, left / total);
  const r = 15.5, circ = 2 * Math.PI * r;
  const label = paused ? 'Kampf pausiert' : left === null ? `Runde ${round}` : left === 0 ? 'Zeit abgelaufen' : `Noch ${left} Sekunden`;
  return (
    <div className={`bt-timer ${left !== null && left <= 10 ? 'is-low' : ''} ${paused ? 'is-paused' : ''}`} role="timer" aria-label={label}>
      <svg viewBox="0 0 36 36" aria-hidden="true">
        <circle cx="18" cy="18" r={r} className="bt-timer-track" />
        <circle cx="18" cy="18" r={r} className="bt-timer-fill" strokeDasharray={circ} strokeDashoffset={circ * (1 - share)} transform="rotate(-90 18 18)" />
      </svg>
      <span className="bt-timer-round">Runde {round}</span>
      <span className="bt-timer-num">{paused ? 'Pause' : left === null ? '–' : left > total ? total : left}</span>
    </div>
  );
}
