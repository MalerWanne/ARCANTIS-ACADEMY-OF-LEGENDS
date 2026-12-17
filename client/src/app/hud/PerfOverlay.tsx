import { useEffect, useState } from 'react';
import type { SceneHandle } from '../../game/WorldScene';
import { PROFILE_LABELS, type GraphicsProfile, type GraphicsSetting } from '../../state/graphicsProfile';

/** `?perf=1` in der Adresse blendet die Messanzeige ein (auch im Produktions-Build – zum Messen auf eigenen Geräten). */
export function perfOverlayRequested(search: string): boolean {
  return new URLSearchParams(search).get('perf') === '1';
}

interface Reading { fps: number | null; particles: number; objects: number }

/**
 * Messanzeige: gezählte Bildrate (Bilder je Sekunde über das letzte Intervall, gezeichnete Spielschritte), geltendes Profil,
 * Leinwandpixel je CSS-Pixel (und devicePixelRatio des Browsers), lebende Partikel und Objekte der Szene.
 * Reine Anzeige, keine Schnittstelle nach außen.
 */
export function PerfOverlay({ scene, setting, profile, pixelRatio }: {
  scene: () => SceneHandle | null; setting: GraphicsSetting; profile: GraphicsProfile; pixelRatio: number;
}) {
  const [r, setR] = useState<Reading>({ fps: null, particles: 0, objects: 0 });
  useEffect(() => {
    let lastFrame = -1, lastT = 0;
    const id = window.setInterval(() => {
      const s = scene();
      if (!s) { lastFrame = -1; return; }
      const frame = s.frameCount(), t = performance.now();
      const fps = lastFrame >= 0 && t > lastT ? ((frame - lastFrame) * 1000) / (t - lastT) : null;
      lastFrame = frame;
      lastT = t;
      setR({ fps, ...s.liveCounts() });
    }, 1000);
    return () => window.clearInterval(id);
  }, [scene]);
  const browserDpr = window.devicePixelRatio || 1;
  const label = setting === 'auto' ? `${PROFILE_LABELS[profile]} (automatisch)` : PROFILE_LABELS[profile];
  return (
    <dl className="perf-overlay" aria-label="Messanzeige" data-testid="perf-overlay">
      <dt>fps</dt><dd data-perf="fps">{r.fps === null ? '…' : r.fps.toFixed(1)}</dd>
      <dt>Profil</dt><dd data-perf="profile">{label}</dd>
      <dt>DPR</dt><dd data-perf="dpr">{pixelRatio.toFixed(2)} <small>(Gerät {browserDpr.toFixed(2)})</small></dd>
      <dt>Partikel</dt><dd data-perf="particles">{r.particles}</dd>
      <dt>Objekte</dt><dd data-perf="objects">{r.objects}</dd>
    </dl>
  );
}
