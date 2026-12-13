import { useEffect, useState } from 'react';
import { schoolByKey, type SchoolKey } from '@shared/data';
import { useSession } from '../../state/session';
import { useSettings } from '../../state/settings';
import { Button, Frame, NpcDialog, SchoolSigil } from '../../ui/components';
import { LETTER } from '../content';

/**
 * Prolog nach der Charakterwahl: der versiegelte Brief des Erzmagisters, danach die erste Begegnung.
 * Die begehbare Akademie folgt mit Meilenstein M2 – dieser Bildschirm sagt das offen.
 */
export function EnterScreen() {
  const { characters, selectedId, go } = useSession();
  const reduced = useSettings((s) => s.reducedMotion);
  const [phase, setPhase] = useState<'sealed' | 'letter' | 'meet' | 'next'>('sealed');
  const c = characters.find((x) => x.id === selectedId);
  useEffect(() => { if (!c) go('characters'); }, [c, go]);
  if (!c) return null;
  const school = schoolByKey(c.school);
  return (
    <div className="enter">
      <div className="enter-bg" aria-hidden="true" />
      {phase === 'sealed' && (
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
          <div className="row-end"><Button onClick={() => setPhase('meet')}>Zur Akademie reisen</Button></div>
        </Frame>
      )}
      {phase === 'meet' && (
        <div className="enter-meet">
          <NpcDialog speaker="Erzmagister Vaelorian" title="Leiter der Akademie" portrait="/art/portrait-vaelorian-512.webp" reducedMotion={reduced}
            text={`${c.name}. Der Brief hat dich also gefunden – das tun sie nicht bei jedem. Und du trägst die Farben von ${school.name}. ${school.teacher} wird sich freuen … oder fürchten. Komm, die Portalhalle wartet nicht gern.`}
            choices={[
              { label: 'Wer hat mir den Brief wirklich geschickt?', onSelect: () => setPhase('next') },
              { label: 'Ich bin bereit.', onSelect: () => setPhase('next') },
            ]} />
        </div>
      )}
      {phase === 'next' && (
        <Frame title="Kapitel I · Das Erwachen" className="enter-next">
          <div className="enter-next-body">
            <SchoolSigil school={c.school as SchoolKey} size={72} active />
            <div>
              <p>Die Portalhalle von Arcantis ist noch versiegelt. Die begehbare Akademie mit Bewegung, NPCs und dem Tutorial wird mit dem nächsten Meilenstein (M2) geöffnet.</p>
              <p className="panel-muted">Dein Magier {c.name} ist gespeichert und wartet am Eingang der Portalhalle.</p>
            </div>
          </div>
          <div className="row-end"><Button variant="secondary" onClick={() => go('characters')}>Zur Charakterauswahl</Button></div>
        </Frame>
      )}
    </div>
  );
}
