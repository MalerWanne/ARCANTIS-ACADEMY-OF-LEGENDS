import { useEffect, useState } from 'react';
import { Api, ApiError, type NewsItem, type ServerStatus } from '../../net/api';
import { speedChoice, speedPatch, useActiveGraphics, useSettings, type BattleSpeedChoice } from '../../state/settings';
import { PROFILE_HINTS, PROFILE_LABELS, SETTINGS_OPTIONS, type GraphicsSetting } from '../../state/graphicsProfile';
import { Modal } from '../../ui/Modal';
import { Button } from '../../ui/components';
import { CREDITS } from '../content';

const KIND_LABEL: Record<NewsItem['kind'], string> = { news: 'Neuigkeit', event: 'Event', maintenance: 'Wartung', patch: 'Update' };

function formatDate(iso: string): string {
  const d = new Date(iso.replace(' ', 'T') + (iso.endsWith('Z') ? '' : 'Z'));
  return d.toLocaleDateString('de-DE', { day: '2-digit', month: 'long', year: 'numeric' });
}

export function NewsPanel({ onClose }: { onClose: () => void }) {
  const [items, setItems] = useState<NewsItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { Api.news().then((d) => setItems(d.items)).catch((e: ApiError) => setError(e.message)); }, []);
  return (
    <Modal title="Neuigkeiten" onClose={onClose} wide>
      {error && <p className="panel-error" role="alert">{error}</p>}
      {!error && items === null && <p className="panel-muted">Neuigkeiten werden geladen …</p>}
      {items?.length === 0 && <p className="panel-muted">Noch keine Neuigkeiten veröffentlicht. Sobald das Team etwas ankündigt, erscheint es hier.</p>}
      <ul className="news-list">
        {items?.map((n) => (
          <li key={n.id} className={`news news--${n.kind}`}>
            <p className="news-meta"><span className="news-kind">{KIND_LABEL[n.kind]}</span> <time dateTime={n.publishedAt}>{formatDate(n.publishedAt)}</time></p>
            <h3>{n.title}</h3>
            <p className="news-body">{n.body}</p>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

export function StatusPanel({ onClose }: { onClose: () => void }) {
  const [status, setStatus] = useState<ServerStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [latency, setLatency] = useState<number | null>(null);
  const fetchStatus = () => {
    const t = performance.now();
    Api.status()
      .then((s) => { setError(null); setStatus(s); setLatency(Math.round(performance.now() - t)); })
      .catch((e: ApiError) => { setStatus(null); setError(e.message); });
  };
  const load = () => { setError(null); setStatus(null); fetchStatus(); };
  useEffect(fetchStatus, []);
  const state = error ? 'offline' : status?.maintenance ? 'maintenance' : status ? 'online' : 'checking';
  const label = { offline: 'Nicht erreichbar', maintenance: 'Wartungsarbeiten', online: 'Online', checking: 'Wird geprüft …' }[state];
  return (
    <Modal title="Serverstatus" onClose={onClose}>
      <div className={`status-orb status-orb--${state}`}><span />{label}</div>
      {error && <p className="panel-error" role="alert">{error}</p>}
      {status?.maintenanceMessage && <p className="panel-note">{status.maintenanceMessage}</p>}
      {status && (
        <dl className="status-grid">
          <dt>Angemeldete Magier (5 Min.)</dt><dd>{status.onlineAccounts.toLocaleString('de-DE')}</dd>
          <dt>Antwortzeit</dt><dd>{latency} ms</dd>
          <dt>Registrierung</dt><dd>{status.registrationOpen ? 'Geöffnet' : 'Geschlossen'}</dd>
          <dt>Spielversion</dt><dd>{status.version}</dd>
          <dt>Serverzeit (UTC)</dt><dd>{new Date(status.serverTime).toLocaleTimeString('de-DE', { timeZone: 'UTC' })}</dd>
        </dl>
      )}
      <Button variant="secondary" size="sm" onClick={load}>Erneut prüfen</Button>
    </Modal>
  );
}

function Segmented<K extends string>({ label, value, options, onChange }: { label: string; value: K; options: [K, string][]; onChange: (v: K) => void }) {
  return (
    <fieldset className="segmented">
      <legend>{label}</legend>
      <div>
        {options.map(([k, text]) => (
          <label key={k} className={value === k ? 'is-on' : ''}>
            <input type="radio" name={label} value={k} checked={value === k} onChange={() => onChange(k)} />{text}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Toggle({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="toggle">
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="toggle-track" aria-hidden="true" />
      <span><strong>{label}</strong><small>{hint}</small></span>
    </label>
  );
}

const SPEED_HINTS: Record<BattleSpeedChoice, string> = {
  '1': 'Volle Zauberanimationen in normaler Geschwindigkeit.',
  '2': 'Volle Zauberanimationen, doppelt so schnell.',
  short: 'Gekürzte Zauberanimationen – der Kampf läuft am schnellsten ab.',
};

export function SettingsPanel({ onClose }: { onClose: () => void }) {
  const s = useSettings();
  const active = useActiveGraphics();
  const profiles: [GraphicsSetting, string][] = SETTINGS_OPTIONS.map((k) => [k, PROFILE_LABELS[k]]);
  // Ehrlicher Zustand: was gerade gilt (Energiesparen erzwingt Niedrig, Automatik nennt die ermittelte Stufe).
  const status = s.powerSaver
    ? 'Energiesparmodus aktiv: erzwingt „Niedrig“.'
    : s.graphicsProfile === 'auto' ? `Aktuell: „${PROFILE_LABELS[active.profile]}“.` : null;
  const canFullscreen = typeof document !== 'undefined' && !!document.documentElement.requestFullscreen;
  return (
    <Modal title="Einstellungen" onClose={onClose} wide>
      <div className="settings">
        <section>
          <h3>Klang</h3>
          <label className="slider">Musik <input type="range" min={0} max={100} value={s.musicVolume} onChange={(e) => s.update({ musicVolume: Number(e.target.value) })} /><output>{s.musicVolume}</output></label>
          <label className="slider">Effekte <input type="range" min={0} max={100} value={s.sfxVolume} onChange={(e) => s.update({ sfxVolume: Number(e.target.value) })} /><output>{s.sfxVolume}</output></label>
        </section>
        <section>
          <h3>Grafik</h3>
          <Segmented label="Grafikprofil" value={s.graphicsProfile} options={profiles} onChange={(v) => s.update({ graphicsProfile: v })} />
          <p className="settings-hint" id="graphics-hint">{PROFILE_HINTS[s.graphicsProfile]}</p>
          {status && <p className="settings-hint settings-status" role="status">{status}</p>}
        </section>
        <section>
          <h3>Komfort</h3>
          <Toggle label="Reduzierte Bewegung" hint="Schaltet Partikel, Kamerafahrten und intensive Effekte ab." checked={s.reducedMotion} onChange={(v) => s.update({ reducedMotion: v })} />
          <Toggle label="Energiesparmodus" hint="Erzwingt Niedrig und begrenzt die Welt auf 30 Bilder/s – schont den Akku." checked={s.powerSaver} onChange={(v) => s.update({ powerSaver: v })} />
          {canFullscreen && <Button variant="secondary" size="sm" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => undefined)}>Vollbild umschalten</Button>}
        </section>
        <section>
          <h3>Kampf</h3>
          {/* 1×/2× spielen die vollen Choreografien in normaler bzw. doppelter Geschwindigkeit, „Kurz“ die gekürzten
              Fassungen (≤ 1 s, Signaturzauber ≤ 2,5 s). Wirkt ab dem nächsten Zug, auch mitten im Kampf. Zahlen, Symbole
              und Texte jedes Ereignisses bleiben in jeder Stufe erhalten. */}
          <Segmented<BattleSpeedChoice>
            label="Kampfgeschwindigkeit" value={speedChoice(s)} onChange={(v) => s.update(speedPatch(v))}
            options={[['1', '1×'], ['2', '2×'], ['short', 'Kurz']]}
          />
          <p className="settings-hint">{SPEED_HINTS[speedChoice(s)]}</p>
          <Toggle label="Kurze Animationen" hint="Gekürzte Zauber, kurzer Übergang in die Arena und schnellere Ergebnis-Enthüllung (entspricht „Kurz“)." checked={s.shortAnimations} onChange={(v) => s.update({ shortAnimations: v })} />
        </section>
      </div>
      <Button variant="ghost" size="sm" onClick={s.reset}>Auf Standard zurücksetzen</Button>
    </Modal>
  );
}

export function CreditsPanel({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Mitwirkende" onClose={onClose}>
      <dl className="credits">
        {CREDITS.map((c) => (
          <div key={c.role}><dt>{c.role}</dt>{c.names.map((n) => <dd key={n}>{n}</dd>)}</div>
        ))}
      </dl>
    </Modal>
  );
}

export function HelpPanel({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Hilfe" onClose={onClose} wide>
      <div className="help">
        <section>
          <h3>Erste Schritte</h3>
          <p>Lege einen Account an, erschaffe deinen Magier und wähle eine der acht Magieschulen. Unsicher? Das Schulquiz im Charaktereditor gibt dir eine Empfehlung.</p>
        </section>
        <section>
          <h3>Steuerung</h3>
          <ul>
            <li><strong>Smartphone & Tablet:</strong> Querformat empfohlen. Virtueller Joystick links, Aktionen rechts, Tippen zum Bewegen.</li>
            <li><strong>Maus & Tastatur:</strong> WASD oder Pfeiltasten zum Laufen, E zum Interagieren, Mausrad zum Zoomen.</li>
          </ul>
        </section>
        <section>
          <h3>Sicherheit</h3>
          <p>Das Team fragt dich niemals nach deinem Passwort. Teammitglieder erkennst du an ihren Rangabzeichen: Game Master, Game Assistent und Helper.</p>
        </section>
        <section>
          <h3>Probleme melden</h3>
          <p>Das Support-Center mit Tickets folgt mit Meilenstein M7. Bis dahin erreichst du das Team über die offiziellen Kanäle, die in den Neuigkeiten veröffentlicht werden.</p>
        </section>
      </div>
    </Modal>
  );
}
