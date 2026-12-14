import { useEffect, useState } from 'react';
import { LOADING_TIPS } from '../content';

const ART = ['/art/loading-library-1600.webp', '/art/loading-forbidden-garden-1600.webp'];

/** Ladebildschirm mit realem Fortschritt, Tipps und wechselnder Illustration. */
export function LoadingScreen({ progress, label }: { progress: number; label: string }) {
  const [art] = useState(() => ART[Math.floor(Math.random() * ART.length)]!);
  const [tip, setTip] = useState(() => Math.floor(Math.random() * LOADING_TIPS.length));
  useEffect(() => {
    const t = window.setInterval(() => setTip((i) => (i + 1) % LOADING_TIPS.length), 6000);
    return () => window.clearInterval(t);
  }, []);
  const pct = Math.round(progress * 100);
  return (
    <div className="loading" style={{ backgroundImage: `url(${art})` }}>
      <div className="loading-veil" />
      <div className="loading-panel">
        <p className="loading-logo">ARCANTIS</p>
        <div className="loading-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Ladefortschritt">
          <div className="loading-fill" style={{ width: `${pct}%` }} />
          <span className="loading-rune" style={{ left: `${pct}%` }} aria-hidden="true" />
        </div>
        <p className="loading-label">{label} · {pct} %</p>
        <p className="loading-tip" key={tip}>{LOADING_TIPS[tip]}</p>
      </div>
    </div>
  );
}
