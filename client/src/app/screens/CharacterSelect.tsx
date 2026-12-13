import { useEffect, useState, type FormEvent } from 'react';
import { schoolByKey, type Appearance, type SchoolKey } from '@shared/data';
import { Api, ApiError, type Character } from '../../net/api';
import { useSession } from '../../state/session';
import { audio } from '../../audio/engine';
import { Button, Field, RankBadge, SchoolSigil } from '../../ui/components';
import { Modal } from '../../ui/Modal';
import { Paperdoll } from '../../ui/Paperdoll';

function relative(iso: string | null): string {
  if (!iso) return 'Noch nie gespielt';
  const d = new Date(iso.replace(' ', 'T') + 'Z');
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (days <= 0) return 'Zuletzt heute gespielt';
  if (days === 1) return 'Zuletzt gestern gespielt';
  return `Zuletzt vor ${days} Tagen gespielt`;
}

function DeleteDialog({ character, onClose, onDeleted }: { character: Character; onClose: () => void; onDeleted: () => void }) {
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const matches = confirm.trim().toLowerCase() === character.name.toLowerCase();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await Api.deleteCharacter(character.id, confirm);
      audio.click('confirm');
      onDeleted();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Löschen fehlgeschlagen.');
      setBusy(false);
    }
  };
  return (
    <Modal title="Charakter löschen" onClose={onClose}>
      <form className="delete-form" onSubmit={submit}>
        <p><strong>{character.name}</strong> (Stufe {character.level}, {schoolByKey(character.school).name}) wird gelöscht. Fortschritt, Inventar und Zauber dieses Charakters sind danach für dich nicht mehr erreichbar.</p>
        <p className="panel-note">Der Name wird sofort wieder frei. Eine Wiederherstellung durch das Team ist in dieser Version noch nicht möglich.</p>
        <Field label={`Zur Bestätigung den Namen „${character.name}“ eingeben`} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" error={error ?? undefined} />
        <div className="row-end">
          <Button type="button" variant="ghost" onClick={onClose}>Abbrechen</Button>
          <Button type="submit" variant="danger" disabled={!matches} busy={busy}>Endgültig löschen</Button>
        </div>
      </form>
    </Modal>
  );
}

export function CharacterSelect() {
  const { account, characters, slots, selectedId, select, refreshCharacters, go, logout } = useSession();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Character | null>(null);
  const [entering, setEntering] = useState(false);

  useEffect(() => {
    refreshCharacters().catch((e: ApiError) => (e.status === 401 ? go('title') : setError(e.message))).finally(() => setLoading(false));
  }, [refreshCharacters, go]);

  const selected = characters.find((c) => c.id === selectedId) ?? null;
  const free = Math.max(0, slots - characters.length);

  const enter = async () => {
    if (!selected) return;
    setEntering(true);
    try {
      await Api.selectCharacter(selected.id);
      audio.click('confirm');
      go('enter');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Fehler beim Betreten der Welt.');
      setEntering(false);
    }
  };

  return (
    <div className="charsel">
      <div className="charsel-bg" aria-hidden="true" />
      <header className="screen-head">
        <button className="back" onClick={() => go('title')} aria-label="Zurück zum Hauptmenü">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5 L8 12 L15 19" stroke="currentColor" strokeWidth="2" fill="none" /></svg>
        </button>
        <h1>Wähle deinen Magier</h1>
        {account && <span className="screen-head-meta"><RankBadge rank={account.rank.key} size="sm" /><button className="link" onClick={() => void logout()}>Abmelden</button></span>}
      </header>

      <div className="charsel-body">
        <section className="charsel-stage" aria-live="polite">
          {selected ? (
            <>
              <div className="stage-doll"><Paperdoll appearance={selected.appearance as unknown as Appearance} school={selected.school as SchoolKey} label={`Vorschau von ${selected.name}`} /></div>
              <div className="stage-info">
                <h2>{selected.name}</h2>
                <p className="stage-school"><SchoolSigil school={selected.school as SchoolKey} size={28} /> {schoolByKey(selected.school).name} · Stufe {selected.level}</p>
                <p className="stage-meta">{relative(selected.lastPlayedAt)}</p>
              </div>
            </>
          ) : (
            <div className="stage-empty">
              {loading ? <p>Deine Magier werden gerufen …</p> : <><h2>Noch kein Magier</h2><p>Erschaffe deinen ersten Charakter und betritt die Akademie.</p></>}
            </div>
          )}
        </section>

        <aside className="charsel-list">
          <ul aria-label="Deine Charaktere">
            {characters.map((c) => (
              <li key={c.id}>
                <button className={`char-plaque ${c.id === selectedId ? 'is-selected' : ''}`} onClick={() => { audio.click('soft'); select(c.id); }} aria-pressed={c.id === selectedId}>
                  <SchoolSigil school={c.school as SchoolKey} size={40} active={c.id === selectedId} />
                  <span><strong>{c.name}</strong><small>Stufe {c.level} · {schoolByKey(c.school).name}</small></span>
                </button>
              </li>
            ))}
            {Array.from({ length: free }, (_, i) => (
              <li key={`free-${i}`}>
                <button className="char-plaque char-plaque--free" onClick={() => { audio.click('soft'); go('create'); }}>
                  <span className="plus" aria-hidden="true">+</span><span><strong>Freier Platz</strong><small>Neuen Magier erschaffen</small></span>
                </button>
              </li>
            ))}
          </ul>
          <p className="slots-note">{characters.length} von {slots} Charakterplätzen belegt</p>
          {error && <p className="panel-error" role="alert">{error}</p>}
          <div className="charsel-actions">
            <Button size="lg" onClick={enter} disabled={!selected} busy={entering}>Spielen</Button>
            {selected && <Button variant="secondary" size="sm" onClick={() => setDeleting(selected)}>Löschen</Button>}
          </div>
        </aside>
      </div>

      {deleting && (
        <DeleteDialog character={deleting} onClose={() => setDeleting(null)} onDeleted={() => { setDeleting(null); select(null); void refreshCharacters(); }} />
      )}
    </div>
  );
}
