import { useEffect, useState } from 'react';
import { Api, ApiError } from '../../net/api';
import { useSession } from '../../state/session';
import { useSettings } from '../../state/settings';
import { Button, Frame } from '../../ui/components';
import { LETTER } from '../content';

/**
 * Prolog nach der Charakterwahl: der versiegelte Brief des Erzmagisters. „Zur Akademie reisen“ setzt „prolog_seen“
 * und führt in die Welt, wo die Ankunftssequenz mit Vaelorians Begrüßung folgt (WorldScreen).
 * Wer den Prolog schon gesehen hat, betritt direkt die Akademie.
 */
export function EnterScreen() {
  const { characters, selectedId, go } = useSession();
  const reduced = useSettings((s) => s.reducedMotion);
  const [phase, setPhase] = useState<'check' | 'sealed' | 'letter' | 'travel'>('check');
  const [error, setError] = useState<string | null>(null);
  const c = characters.find((x) => x.id === selectedId);
  useEffect(() => { if (!c) go('characters'); }, [c, go]);
  useEffect(() => {
    let cancelled = false;
    Api.worldState()
      .then((s) => { if (!cancelled) { if (s.flags.includes('prolog_seen')) go('world'); else setPhase('sealed'); } })
      .catch((e: unknown) => {
        if (cancelled) return;
        if (e instanceof ApiError && e.code === 'no_character') go('characters');
        else setError(e instanceof Error ? e.message : 'Unbekannter Fehler.');
      });
    return () => { cancelled = true; };
  }, [go]);
  const enterWorld = () => {
    setPhase('travel');
    Api.prologComplete().then(() => go('world')).catch((e: unknown) => { setPhase('letter'); setError(e instanceof Error ? e.message : 'Unbekannter Fehler.'); });
  };
  if (!c) return null;
  return (
    <div className="enter">
      <div className="enter-bg" aria-hidden="true" />
      {error && (
        <Frame title="Verbindung" className="enter-next">
          <p role="alert">{error}</p>
          <div className="row-end"><Button variant="secondary" onClick={() => go('characters')}>Zur Charakterauswahl</Button></div>
        </Frame>
      )}
      {phase === 'sealed' && !error && (
        <button className="envelope" onClick={() => setPhase('letter')} aria-label="Brief öffnen">
          <span className="envelope-body" />
          <span className="wax-seal" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3 L14 9 L20 9 L15 13 L17 20 L12 16 L7 20 L9 13 L4 9 L10 9 Z" fill="#f4d9a0" opacity="0.85" /></svg></span>
          <span className="envelope-hint">An {c.name}, zu Händen · Tippen zum Öffnen</span>
        </button>
      )}
      {phase === 'letter' && (
        <Frame variant="parchment" className={`letter ${reduced ? '' : 'is-unfolding'}`}>
          <p className="letter-salutation">{LETTER.salutation}</p>
          {LETTER.body.map((p) => <p key={p}>{p}</p>)}
          <p className="letter-signature">{LETTER.signature}</p>
          <div className="row-end"><Button onClick={enterWorld}>Zur Akademie reisen</Button></div>
        </Frame>
      )}
          </div>
  );
}
