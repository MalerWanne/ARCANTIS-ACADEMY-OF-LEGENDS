import { lazy, Suspense, useEffect, useState } from 'react';
import { Api, onConnectionChange, type ServerStatus } from '../net/api';
import { backoffDelay } from '../net/reconnect';
import { useSession } from '../state/session';
import { useActiveGraphics, useSettings } from '../state/settings';
import { audio } from '../audio/engine';
import { BOOT_IMAGES, preloadImage, runTasks } from './preload';
import { LoadingScreen } from './screens/LoadingScreen';
import { TitleScreen } from './screens/TitleScreen';
import { CharacterSelect } from './screens/CharacterSelect';
import { CharacterCreate } from './screens/CharacterCreate';
import { EnterScreen } from './screens/EnterScreen';

// Die Welt (HUD, Karten, Figuren-Rendering und das noch größere Phaser-Paket) wird erst beim Betreten geladen.
const WorldScreen = lazy(() => import('./screens/WorldScreen').then((m) => ({ default: m.WorldScreen })));

function ConnectionBanner() {
  const [offline, setOffline] = useState(false);
  const [retryIn, setRetryIn] = useState(0);
  useEffect(() => onConnectionChange((online) => setOffline(!online)), []);
  useEffect(() => {
    if (!offline) return;
    let attempt = 0, cancelled = false, timer = 0, countdown = 0;
    const schedule = () => {
      const delay = backoffDelay(attempt++);
      let left = Math.ceil(delay / 1000);
      setRetryIn(left);
      countdown = window.setInterval(() => setRetryIn(--left > 0 ? left : 0), 1000);
      timer = window.setTimeout(async () => {
        window.clearInterval(countdown);
        try { await Api.status(); } catch { if (!cancelled) schedule(); }
      }, delay);
    };
    schedule();
    return () => { cancelled = true; window.clearTimeout(timer); window.clearInterval(countdown); };
  }, [offline]);
  if (!offline) return null;
  return <div className="conn-banner" role="status">Verbindung zum Spielserver unterbrochen. Neuer Versuch in {retryIn} s …</div>;
}

function RotateHint() {
  const [dismissed, setDismissed] = useState(() => sessionStorage.getItem('arcantis.rotate') === '1');
  if (dismissed) return null;
  return (
    <div className="rotate-hint" role="note">
      <svg viewBox="0 0 48 48" aria-hidden="true"><rect x="14" y="6" width="20" height="36" rx="3" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M8 30 A16 16 0 0 0 30 42" fill="none" stroke="var(--c-gold)" strokeWidth="2" /><path d="M27 38 L30 42 L25 44" fill="none" stroke="var(--c-gold)" strokeWidth="2" /></svg>
      <p>Drehe dein Gerät ins Querformat – so entfaltet Arcantis seine volle Pracht.</p>
      <button className="link" onClick={() => { sessionStorage.setItem('arcantis.rotate', '1'); setDismissed(true); }}>Trotzdem im Hochformat spielen</button>
    </div>
  );
}

export function App() {
  const { screen, go, setAccount, account, refreshCharacters } = useSession();
  const settings = useSettings();
  const [progress, setProgress] = useState(0);
  const [label, setLabel] = useState('Die Tore öffnen sich');
  const [status, setStatus] = useState<ServerStatus | null>(null);

  useEffect(() => {
    document.documentElement.dataset.reducedMotion = String(settings.reducedMotion);
    document.documentElement.dataset.power = settings.powerSaver ? 'save' : 'normal';
    audio.setVolumes(settings.musicVolume, settings.sfxVolume);
  }, [settings.reducedMotion, settings.powerSaver, settings.musicVolume, settings.sfxVolume]);

  // Hall folgt dem geltenden Grafikprofil (Niedrig: aus, Hoch: leicht, Ultra: voll); Umgebungsschichten: WorldScreen.
  const reverb = useActiveGraphics().params.reverb;
  useEffect(() => { audio.setReverb(reverb); }, [reverb]);

  useEffect(() => {
    let cancelled = false;
    void runTasks([
      () => document.fonts.ready,
      ...BOOT_IMAGES.map((src) => () => preloadImage(src)),
      () => Api.status().then((s) => { if (!cancelled) setStatus(s); }).catch(() => undefined),
      () => Api.me().then((r) => { if (!cancelled) setAccount(r.account); }).catch(() => undefined),
    ], (done, total) => {
      if (cancelled) return;
      setProgress(done / total);
      setLabel(done < total ? 'Runen werden entzündet' : 'Bereit');
      if (done === total) go('title');
    });
    return () => { cancelled = true; };
  }, [go, setAccount]);

  // Wiederverbindung nach App-Wechsel: Sitzung und Status beim Zurückkehren auffrischen.
  useEffect(() => {
    const onVis = () => {
      if (document.hidden) { audio.suspend(); return; }
      void audio.unlock();
      Api.status().then(setStatus).catch(() => setStatus(null));
      if (account) Api.me().then((r) => setAccount(r.account)).catch((e: { status?: number }) => { if (e.status === 401) { setAccount(null); go('title'); } });
      if (account && (screen === 'characters' || screen === 'enter')) refreshCharacters().catch(() => undefined);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [account, screen, go, setAccount, refreshCharacters]);

  return (
    <div className="app" data-screen={screen}>
      {screen === 'loading' && <LoadingScreen progress={progress} label={label} />}
      {screen === 'title' && <TitleScreen status={status} />}
      {screen === 'characters' && <CharacterSelect />}
      {screen === 'create' && <CharacterCreate />}
      {screen === 'enter' && <EnterScreen />}
      {screen === 'world' && (
        <Suspense fallback={<LoadingScreen progress={0.5} label="Die Welt wird geladen …" />}>
          <WorldScreen />
        </Suspense>
      )}
      <ConnectionBanner />
      <RotateHint />
    </div>
  );
}
