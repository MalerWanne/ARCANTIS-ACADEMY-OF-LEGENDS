import { useEffect, useState } from 'react';
import { bus } from '../../game/bus';
import { MAX_ZOOM, MIN_ZOOM, stepZoom } from '../../game/zoom';
import type { SceneHandle } from '../../game/WorldScene';

/** Zwei Zoomknöpfe (+/−), an den Enden gesperrt; Mausrad und Zwei-Finger-Geste melden ihre Stufe über den Bus. */
export function ZoomControls({ scene }: { scene: () => SceneHandle | null }) {
  const [level, setLevel] = useState(() => scene()?.zoomLevel() ?? 1);
  useEffect(() => bus.on('zoomChanged', setLevel), []);
  const go = (dir: 1 | -1) => {
    const s = scene();
    if (!s) return;
    s.setZoom(stepZoom(s.zoomLevel(), dir));
    setLevel(s.zoomLevel());
  };
  return (
    <div className="hud-zoom" role="group" aria-label="Kamerazoom">
      <button type="button" className="hud-zoom-btn" onClick={() => go(1)} disabled={level >= MAX_ZOOM} aria-label="Heranzoomen">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12 H18 M12 6 V18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
      </button>
      <button type="button" className="hud-zoom-btn" onClick={() => go(-1)} disabled={level <= MIN_ZOOM} aria-label="Herauszoomen">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12 H18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
      </button>
    </div>
  );
}
