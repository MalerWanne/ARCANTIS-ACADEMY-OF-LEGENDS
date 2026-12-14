import { useEffect, useState } from 'react';
import { Api, type NewsItem, type ServerStatus } from '../../net/api';
import { useSession } from '../../state/session';
import { audio } from '../../audio/engine';
import { RankBadge } from '../../ui/components';
import { TitleBackdrop } from './TitleBackdrop';
import { AuthDialog } from './AuthDialog';
import { CreditsPanel, HelpPanel, NewsPanel, SettingsPanel, StatusPanel } from './MenuPanels';

type Panel = 'news' | 'status' | 'settings' | 'credits' | 'help' | null;

function maskEmail(email: string): string {
  const [user = '', domain = ''] = email.split('@');
  return `${user.slice(0, 2)}${'•'.repeat(Math.max(1, user.length - 2))}@${domain}`;
}

export function TitleScreen({ status }: { status: ServerStatus | null }) {
  const { account, characters, selectedId, authDialog, openAuth, go, logout, refreshCharacters } = useSession();
  const [panel, setPanel] = useState<Panel>(null);
  const [headline, setHeadline] = useState<NewsItem | null>(null);

  useEffect(() => { Api.news().then((d) => setHeadline(d.items[0] ?? null)).catch(() => setHeadline(null)); }, []);
  useEffect(() => { if (account) refreshCharacters().catch(() => undefined); }, [account, refreshCharacters]);

  const last = characters.find((c) => c.id === selectedId) ?? null;
  const press = (fn: () => void) => () => { void audio.unlock().then(() => { audio.startTitleMusic(); audio.click('soft'); }); fn(); };
  const play = () => (account ? go('characters') : openAuth('login'));

  return (
    <div className="title">
      <TitleBackdrop />
      <div className="title-ui">
        <header className="title-logo">
          <h1 aria-label="ARCANTIS">
            {'ARCANTIS'.split('').map((ch, i) => <span key={i} style={{ animationDelay: `${0.25 + i * 0.09}s` }}>{ch}</span>)}
          </h1>
          <p className="title-sub">Academy of Legends</p>
        </header>

        <nav className="title-menu" aria-label="Hauptmenü">
          {account && last ? (
            <button className="menu-item menu-item--hero" onClick={press(async () => { await Api.selectCharacter(last.id).catch(() => undefined); go('enter'); })}>
              <span>Fortsetzen</span><small>als {last.name} · Stufe {last.level}</small>
            </button>
          ) : null}
          <button className={`menu-item ${account && last ? '' : 'menu-item--hero'}`} onClick={press(play)}>
            <span>Spielen</span>{account && last ? <small>Charakterauswahl</small> : null}
          </button>
          {!account && <button className="menu-item" onClick={press(() => openAuth('register'))}><span>Registrieren</span></button>}
          {!account && <button className="menu-item" onClick={press(() => openAuth('login'))}><span>Anmelden</span></button>}
          <button className="menu-item" onClick={press(() => setPanel('news'))}><span>Neuigkeiten</span></button>
          <button className="menu-item" onClick={press(() => setPanel('status'))}><span>Serverstatus</span></button>
          <button className="menu-item" onClick={press(() => setPanel('settings'))}><span>Einstellungen</span></button>
          <button className="menu-item" onClick={press(() => setPanel('credits'))}><span>Mitwirkende</span></button>
          <button className="menu-item" onClick={press(() => setPanel('help'))}><span>Hilfe</span></button>
        </nav>

        {headline && (
          <button className="title-herald" onClick={press(() => setPanel('news'))}>
            <span className="herald-seal" aria-hidden="true" />
            <span><strong>{headline.title}</strong><small>{headline.body.slice(0, 90)}{headline.body.length > 90 ? ' …' : ''}</small></span>
          </button>
        )}

        <footer className="title-foot">
          {account ? (
            <span className="title-account">
              <RankBadge rank={account.rank.key} size="sm" />
              <span>{maskEmail(account.email)}</span>
              <button className="link" onClick={press(() => void logout())}>Abmelden</button>
            </span>
          ) : <span />}
          <span className={`title-status ${status?.maintenance ? 'is-warn' : status ? 'is-ok' : 'is-off'}`}>
            <span className="dot" aria-hidden="true" />
            {status ? (status.maintenance ? 'Wartung' : `Server online · v${status.version}`) : 'Server nicht erreichbar'}
          </span>
        </footer>
      </div>

      {authDialog && <AuthDialog mode={authDialog} onDone={() => go('characters')} />}
      {panel === 'news' && <NewsPanel onClose={() => setPanel(null)} />}
      {panel === 'status' && <StatusPanel onClose={() => setPanel(null)} />}
      {panel === 'settings' && <SettingsPanel onClose={() => setPanel(null)} />}
      {panel === 'credits' && <CreditsPanel onClose={() => setPanel(null)} />}
      {panel === 'help' && <HelpPanel onClose={() => setPanel(null)} />}
    </div>
  );
}
