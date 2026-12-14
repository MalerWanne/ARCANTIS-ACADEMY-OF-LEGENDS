import { useEffect, useRef } from 'react';
import { bus } from '../../game/bus';
import type { MapData } from '../../game/map';
import type { NpcDef } from '../../game/content';
import { minimapBounds, minimapImage, minimapLayout } from './minimap';

interface Props {
  map: MapData;
  npcs: NpcDef[];
  /** Questziel bzw. nächster Durchgang dorthin (Kacheln); null = kein Ziel auf dieser Karte. */
  target: { x: number; y: number } | null;
  /** Ist das Ziel ein NPC dieser Karte, folgt die Zielraute seiner aktuellen Position. */
  targetNpc?: string | null;
  /** Startposition (danach folgt die Minimap dem Bus-Ereignis playerMoved, gedrosselt). */
  start: { x: number; y: number };
  /** Breite der Raute in CSS-Pixeln. */
  width: number;
  /** Noch nicht entdeckte versteckte Durchgänge: erscheinen als Boden, ohne Zeichen. */
  hidden?: readonly string[];
}

/** Wie oft der Spielerpunkt höchstens neu gezeichnet wird (kein React-Rendern pro Bild). */
const REDRAW_MS = 150;
const TAU = Math.PI * 2;

/**
 * Minimap: Kartenbild einmal je Karte (minimapImage), Punkte für Figur, NPCs und Ziel in geringer Frequenz.
 * NPC-Punkte folgen den aktuellen (kosmetischen) Positionen aus dem Bus-Ereignis npcsMoved.
 * Reine Anzeige – Antippen bewirkt nichts (keine Knopf-Rolle, kein Zeiger-Cursor).
 */
const NONE: readonly string[] = [];

export function Minimap({ map, npcs, target, targetNpc = null, start, width, hidden = NONE }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const posRef = useRef(start);
  const targetRef = useRef(target);
  const targetNpcRef = useRef(targetNpc);
  /** Aktuelle NPC-Positionen (Schlüssel → Kacheln); fehlt ein Eintrag, gilt der Heimatpunkt. */
  const npcPosRef = useRef(new Map<string, { x: number; y: number }>());
  const drawRef = useRef<() => void>(() => undefined);
  const mapRef = useRef<string | null>(null);

  // Maßstab nach den nicht leeren Kacheln: leere Kartenränder verschenken keinen Platz.
  const bounds = minimapBounds(map);
  const k = width / (bounds.width + bounds.height);
  const layout = minimapLayout(bounds, k);

  // Kartenbild und Zeichenroutine je Karte/Größe neu.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(layout.w * dpr);
    canvas.height = Math.round(layout.h * dpr);
    const scale = 2;
    const hiddenSet = new Set(hidden);
    const img = minimapImage(map, scale, hiddenSet);
    const base = document.createElement('canvas');
    base.width = img.width;
    base.height = img.height;
    base.getContext('2d')?.putImageData(img, 0, 0);
    // Startposition nur beim Kartenwechsel übernehmen (Größenänderung behält die zuletzt gemeldete Position).
    if (mapRef.current !== map.key) { mapRef.current = map.key; posRef.current = start; npcPosRef.current.clear(); }

    // Punktgröße wächst mit der Minimap (gleich gut erkennbar auf Telefon und Monitor).
    const u = Math.max(1, width / 156);
    const draw = () => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingEnabled = false;
      const [a, b, c, d, e, f] = layout.matrix(scale);
      ctx.setTransform(a * dpr, b * dpr, c * dpr, d * dpr, e * dpr, f * dpr);
      ctx.drawImage(base, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const dot = (x: number, y: number, r: number, fill: string, stroke = '#0b1020') => {
        const p = layout.toPx(x, y);
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, TAU);
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = stroke;
        ctx.stroke();
      };
      // Durchgänge zusätzlich als Zeichen (mind. 3 px): offen = goldener Ring, versperrt = karmesinroter Riegel.
      for (const p of map.portals) {
        if (hiddenSet.has(p.name)) continue;
        const c = layout.toPx(p.x + p.w / 2, p.y + p.h / 2);
        const r = Math.max(3, 3.2 * u);
        ctx.lineWidth = 1.5;
        if (p.barrier) {
          ctx.fillStyle = '#c4566e';
          ctx.strokeStyle = '#2a0c14';
          ctx.fillRect(c.x - r, c.y - r * 0.55, r * 2, r * 1.1);
          ctx.strokeRect(c.x - r, c.y - r * 0.55, r * 2, r * 1.1);
        } else {
          ctx.beginPath();
          ctx.arc(c.x, c.y, r, 0, TAU);
          ctx.strokeStyle = '#2a1d0a';
          ctx.lineWidth = 3;
          ctx.stroke();
          ctx.strokeStyle = '#f3d891';
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
      }
      for (const n of npcs) {
        const p = npcPosRef.current.get(n.key) ?? n;
        dot(p.x, p.y, 2.6 * u, '#b79cf0');
      }
      const live = targetNpcRef.current ? npcPosRef.current.get(targetNpcRef.current) : undefined;
      const t = live ?? targetRef.current;
      if (t) {
        const p = layout.toPx(t.x, t.y);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - 5 * u); ctx.lineTo(p.x + 4 * u, p.y); ctx.lineTo(p.x, p.y + 5 * u); ctx.lineTo(p.x - 4 * u, p.y); ctx.closePath();
        ctx.fillStyle = '#f3d891';
        ctx.fill();
        ctx.strokeStyle = '#6b4a1c';
        ctx.stroke();
      }
      const me = posRef.current;
      dot(me.x, me.y, 4.2 * u, 'rgba(243, 216, 145, 0.25)', 'rgba(243, 216, 145, 0.6)');
      dot(me.x, me.y, 2.8 * u, '#fff1cf', '#0b1020');
    };
    drawRef.current = draw;
    draw();

    let last = 0;
    let timer = 0;
    const schedule = () => {
      const now = performance.now();
      if (now - last >= REDRAW_MS) { last = now; draw(); return; }
      if (!timer) timer = window.setTimeout(() => { timer = 0; last = performance.now(); draw(); }, REDRAW_MS - (now - last));
    };
    const keys = new Set(npcs.map((n) => n.key));
    const offs = [
      bus.on('playerMoved', (p) => { posRef.current = { x: p.x, y: p.y }; schedule(); }),
      bus.on('npcsMoved', (list) => {
        for (const n of list) if (keys.has(n.key)) npcPosRef.current.set(n.key, { x: n.x, y: n.y });
        schedule();
      }),
    ];
    return () => { offs.forEach((off) => off()); window.clearTimeout(timer); };
    // start nur beim Kartenwechsel übernehmen; danach zählt playerMoved.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, npcs, width, hidden]);

  useEffect(() => {
    targetRef.current = target;
    targetNpcRef.current = targetNpc;
    drawRef.current();
  }, [target, targetNpc]);

  return (
    <figure className="hud-minimap">
      <canvas ref={canvasRef} role="img" aria-label={`Übersichtskarte ${map.name} mit deiner Position`} style={{ width: layout.w, height: layout.h }} />
      <figcaption className="hud-minimap-name" aria-hidden="true">{map.name}</figcaption>
    </figure>
  );
}
