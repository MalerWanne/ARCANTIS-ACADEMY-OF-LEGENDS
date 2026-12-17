import { useEffect, useRef } from 'react';
import { useActiveGraphics, useSettings } from '../../state/settings';
import { renderPixelRatio } from '../../state/graphicsProfile';

/**
 * Lebendiger Titelhintergrund: Akademie-Gemälde mit langsamer Kamerafahrt,
 * Wolkenschleiern, flackernden Fenstern, pulsierendem Portal, Kristallglanz,
 * vorbeiziehenden Silhouetten und einem Canvas-Partikelfeld (Budget und Pixeldichte nach Grafikprofil).
 */
export function TitleBackdrop() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const powerSaver = useSettings((s) => s.powerSaver);
  const { profile, params } = useActiveGraphics();
  const budget = params.particles;
  const ratio = renderPixelRatio(params, window.devicePixelRatio || 1);
  const glow = profile !== 'low';

  useEffect(() => {
    const el = canvas.current;
    if (!el || budget === 0) return;
    const ctx = el.getContext('2d');
    if (!ctx) return;
    const dpr = ratio;
    let w = 0, h = 0;
    const resize = () => {
      w = el.clientWidth; h = el.clientHeight;
      el.width = Math.round(w * dpr); el.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);
    const colors = ['255,241,207', '221,182,107', '170,140,255', '89,203,232'];
    const motes = Array.from({ length: budget }, () => ({
      x: Math.random(), y: Math.random(), r: 0.6 + Math.random() * 1.8,
      vy: 0.00004 + Math.random() * 0.00012, vx: (Math.random() - 0.5) * 0.00004,
      phase: Math.random() * Math.PI * 2, c: colors[Math.floor(Math.random() * colors.length)]!,
    }));
    let raf = 0, last = performance.now();
    const frameInterval = powerSaver ? 1000 / 30 : 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const dt = now - last;
      if (dt < frameInterval) return;
      last = now;
      ctx.clearRect(0, 0, w, h);
      for (const m of motes) {
        m.y -= m.vy * dt; m.x += m.vx * dt + Math.sin(now / 2400 + m.phase) * 0.00005 * dt;
        if (m.y < -0.02) { m.y = 1.02; m.x = Math.random(); }
        const a = 0.35 + 0.45 * Math.sin(now / 900 + m.phase);
        ctx.beginPath();
        ctx.fillStyle = `rgba(${m.c},${Math.max(0, a)})`;
        ctx.shadowColor = `rgba(${m.c},0.9)`;
        ctx.shadowBlur = glow ? 6 : 0;
        ctx.arc(m.x * w, m.y * h, m.r, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    raf = requestAnimationFrame(draw);
    const onVis = () => { if (document.hidden) cancelAnimationFrame(raf); else { last = performance.now(); raf = requestAnimationFrame(draw); } };
    document.addEventListener('visibilitychange', onVis);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', resize); document.removeEventListener('visibilitychange', onVis); };
  }, [budget, ratio, glow, powerSaver]);

  return (
    <div className="title-bg" aria-hidden="true">
      <div className="title-scene">
        <img className="title-art" src="/art/title-academy-night-1600.webp" srcSet="/art/title-academy-night-960.webp 960w, /art/title-academy-night-1600.webp 1600w" sizes="100vw" alt="" />
        <span className="glow glow-crystal" />
        <span className="glow glow-portal" />
        <span className="glow glow-moon" />
        {[[65, 29], [77.5, 33.5], [51.4, 35], [45, 38], [95.7, 35], [71.6, 38], [62, 44], [80.7, 30]].map(([x, y], i) => (
          <span key={i} className="window-flicker" style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${-i * 1.7}s` }} />
        ))}
        <svg className="creature creature-a" viewBox="0 0 120 40"><path d="M60 22 C50 10 30 4 4 10 C26 14 40 20 52 26 L60 30 L68 26 C80 20 94 14 116 10 C90 4 70 10 60 22 Z" /><path d="M60 22 L64 34 L58 34 Z" /></svg>
        <svg className="creature creature-b" viewBox="0 0 120 40"><path d="M60 20 C52 12 38 8 18 12 C34 15 46 20 54 25 L60 28 L66 25 C74 20 86 15 102 12 C82 8 68 12 60 20 Z" /></svg>
      </div>
      <div className="cloud cloud-a" />
      <div className="cloud cloud-b" />
      <div className="mist" />
      <canvas ref={canvas} className="title-motes" />
      <div className="title-vignette" />
    </div>
  );
}
