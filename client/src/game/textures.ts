// Prozedurale Kachel- und Objektgrafiken (eigene Kunst, im Browser gezeichnet).
// Alles wird in doppelter Auflösung gezeichnet und mit Maßstab 0,5 angezeigt.

export const RES = 2;
const W = 64 * RES; // Rautenbreite
const H = 32 * RES; // Rautenhöhe

/** Höhe (in 1×-Pixeln) der Aufbauten über dem Boden – bestimmt Bildgröße und Verdeckung. */
export const BLOCK_HEIGHT: Record<string, number> = {
  wall: 78, bookshelf: 58, hedge: 24, pillar: 86, tree: 96, lamp: 58, railing: 16, fountain: 16, statue: 74,
  desk: 20, dais: 8, crates: 26, orrery: 52, gate: 92, flowerbed: 12, crystal: 60, barrier: 92, dummy: 70, enemy_post: 1,
};
/** Hohe Aufbauten werden durchscheinend, wenn die Figur dahinter steht. */
export const OCCLUDES = new Set(['wall', 'bookshelf', 'pillar', 'tree', 'statue', 'gate', 'orrery', 'lamp', 'barrier']);

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function diamond(ctx: CanvasRenderingContext2D, cx: number, top: number, w = W, h = H): void {
  ctx.beginPath();
  ctx.moveTo(cx, top);
  ctx.lineTo(cx + w / 2, top + h / 2);
  ctx.lineTo(cx, top + h);
  ctx.lineTo(cx - w / 2, top + h / 2);
  ctx.closePath();
}

function mix(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(amount < 0 ? c * (1 + amount) : c + (255 - c) * amount)));
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

/* ------------------------------------------------------------------ Boden */

const GROUND: Record<string, (ctx: CanvasRenderingContext2D, r: () => number) => void> = {
  marble(ctx, r) {
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#4a4366'); g.addColorStop(1, '#383252');
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = 'rgba(220,210,255,0.10)'; ctx.lineWidth = 1.5;
    for (let i = 0; i < 2; i++) {
      ctx.beginPath();
      let x = r() * W, y = r() * H;
      ctx.moveTo(x, y);
      for (let k = 0; k < 4; k++) { x += (r() - 0.3) * 40; y += (r() - 0.5) * 18; ctx.lineTo(x, y); }
      ctx.stroke();
    }
  },
  stone(ctx, r) {
    ctx.fillStyle = '#4a4a5c'; ctx.fill();
    ctx.save(); ctx.clip();
    for (let i = 0; i < 4; i++) {
      const cx = W * (0.25 + (i % 2) * 0.5), top = H * (i < 2 ? 0.06 : 0.5) - (i % 2) * 2;
      diamond(ctx, cx + (i > 1 ? (i === 2 ? 16 : -16) : 0), top, W * 0.48, H * 0.44);
      ctx.fillStyle = mix('#555569', (r() - 0.5) * 0.25); ctx.fill();
    }
    ctx.restore();
  },
  grass(ctx, r) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#2f5d3d'); g.addColorStop(1, '#264d33');
    ctx.fillStyle = g; ctx.fill();
    ctx.save(); ctx.clip();
    for (let i = 0; i < 40; i++) {
      const x = r() * W, y = r() * H;
      ctx.strokeStyle = r() > 0.5 ? 'rgba(120,190,110,0.35)' : 'rgba(20,50,30,0.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (r() - 0.5) * 3, y - 4 - r() * 4); ctx.stroke();
    }
    ctx.restore();
  },
  path(ctx, r) {
    ctx.fillStyle = '#6c5c46'; ctx.fill();
    ctx.save(); ctx.clip();
    for (let i = 0; i < 18; i++) {
      ctx.fillStyle = `rgba(${150 + r() * 40},${130 + r() * 30},${100 + r() * 20},0.35)`;
      ctx.beginPath(); ctx.ellipse(r() * W, r() * H, 3 + r() * 5, 2 + r() * 3, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  },
  carpet(ctx) {
    ctx.fillStyle = '#6a1f36'; ctx.fill();
    ctx.save(); ctx.clip();
    diamond(ctx, W / 2, H * 0.14, W * 0.72, H * 0.72);
    ctx.strokeStyle = 'rgba(221,182,107,0.65)'; ctx.lineWidth = 2; ctx.stroke();
    diamond(ctx, W / 2, H * 0.36, W * 0.28, H * 0.28);
    ctx.fillStyle = 'rgba(221,182,107,0.35)'; ctx.fill();
    ctx.restore();
  },
  water(ctx, r) {
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#1f5d86'); g.addColorStop(1, '#173f62');
    ctx.fillStyle = g; ctx.fill();
    ctx.save(); ctx.clip();
    ctx.strokeStyle = 'rgba(160,230,255,0.35)'; ctx.lineWidth = 1.5;
    for (let i = 0; i < 5; i++) {
      const x = r() * W, y = r() * H;
      ctx.beginPath(); ctx.moveTo(x - 8, y); ctx.quadraticCurveTo(x, y - 3, x + 8, y); ctx.stroke();
    }
    ctx.restore();
  },
  wood(ctx, r) {
    ctx.fillStyle = '#5b3c27'; ctx.fill();
    ctx.save(); ctx.clip();
    for (let i = -4; i < 8; i++) {
      ctx.strokeStyle = 'rgba(25,12,5,0.45)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(i * 18, 0); ctx.lineTo(i * 18 + 64, H); ctx.stroke();
      ctx.fillStyle = `rgba(255,220,170,${0.03 + r() * 0.05})`;
      ctx.beginPath(); ctx.moveTo(i * 18 + 2, 0); ctx.lineTo(i * 18 + 16, 0); ctx.lineTo(i * 18 + 80, H); ctx.lineTo(i * 18 + 66, H); ctx.fill();
    }
    ctx.restore();
  },
  rune(ctx, r) {
    GROUND.marble!(ctx, r);
    ctx.save(); ctx.clip();
    ctx.strokeStyle = 'rgba(178,140,255,0.85)'; ctx.lineWidth = 2;
    ctx.shadowColor = '#9a6ce0'; ctx.shadowBlur = 8;
    ctx.beginPath(); ctx.ellipse(W / 2, H / 2, W * 0.3, H * 0.3, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(W / 2, H * 0.24); ctx.lineTo(W * 0.62, H * 0.5); ctx.lineTo(W / 2, H * 0.76); ctx.lineTo(W * 0.38, H * 0.5); ctx.closePath(); ctx.stroke();
    ctx.restore();
  },
};

export function groundCanvas(name: string, variant: number): HTMLCanvasElement {
  const [c, ctx] = canvas(W, H + 2);
  diamond(ctx, W / 2, 0);
  (GROUND[name] ?? GROUND.marble!)(ctx, rng(variant * 7919 + name.length * 31));
  diamond(ctx, W / 2, 0);
  ctx.strokeStyle = 'rgba(0,0,0,0.22)'; ctx.lineWidth = 1; ctx.stroke();
  return c;
}

/* ------------------------------------------------------------------ Aufbauten */

interface BoxColors { top: string; left: string; right: string }

/** Quader über der Grundraute; inset verkleinert die Grundfläche (0 = ganze Kachel). */
function box(ctx: CanvasRenderingContext2D, baseY: number, height: number, c: BoxColors, inset = 0): { topY: number } {
  const w = W * (1 - inset), h = H * (1 - inset);
  const cx = W / 2, by = baseY - (H - h) / 2; // Unterkante der Raute
  const hh = height * RES;
  const L = [cx - w / 2, by - h / 2], R = [cx + w / 2, by - h / 2], B = [cx, by], T = [cx, by - h];
  // linke Seite
  ctx.beginPath(); ctx.moveTo(L[0]!, L[1]!); ctx.lineTo(B[0]!, B[1]!); ctx.lineTo(B[0]!, B[1]! - hh); ctx.lineTo(L[0]!, L[1]! - hh); ctx.closePath();
  ctx.fillStyle = c.left; ctx.fill();
  // rechte Seite
  ctx.beginPath(); ctx.moveTo(B[0]!, B[1]!); ctx.lineTo(R[0]!, R[1]!); ctx.lineTo(R[0]!, R[1]! - hh); ctx.lineTo(B[0]!, B[1]! - hh); ctx.closePath();
  ctx.fillStyle = c.right; ctx.fill();
  // Deckfläche
  ctx.beginPath(); ctx.moveTo(T[0]!, T[1]! - hh); ctx.lineTo(R[0]!, R[1]! - hh); ctx.lineTo(B[0]!, B[1]! - hh); ctx.lineTo(L[0]!, L[1]! - hh); ctx.closePath();
  ctx.fillStyle = c.top; ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1; ctx.stroke();
  return { topY: by - h - hh };
}

function glow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
}

type Pt = [number, number];

/** Punkt auf einer senkrechten Seitenfläche: t entlang der Grundkante a→b (0..1), z = Höhe in Bildpixeln. */
function onFace(a: Pt, b: Pt, t: number, z: number): Pt {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - z];
}

/** Mauerwerk auf einer Seitenfläche: Steinlagen mit versetzten Fugen, leicht variierende Steinfarbe. */
function masonry(ctx: CanvasRenderingContext2D, a: Pt, b: Pt, z0: number, z1: number, base: string, r: () => number, course = 11 * RES): void {
  const rows = Math.max(1, Math.round((z1 - z0) / course));
  const rh = (z1 - z0) / rows;
  for (let row = 0; row < rows; row++) {
    const za = z0 + row * rh, zb = za + rh;
    const n = 3 + (row % 2);
    const off = row % 2 ? 0.5 / n : 0;
    for (let k = -1; k < n; k++) {
      const t0 = Math.max(0, k / n + off), t1 = Math.min(1, (k + 1) / n + off);
      if (t1 <= t0) continue;
      const p = [onFace(a, b, t0, za), onFace(a, b, t1, za), onFace(a, b, t1, zb), onFace(a, b, t0, zb)];
      ctx.beginPath(); ctx.moveTo(p[0]![0], p[0]![1]); for (const q of p.slice(1)) ctx.lineTo(q[0], q[1]); ctx.closePath();
      ctx.fillStyle = mix(base, (r() - 0.5) * 0.22); ctx.fill();
      // Fuge (dunkel) unten und links, Lichtkante (hell) oben
      ctx.strokeStyle = 'rgba(8,6,18,0.55)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(p[0]![0], p[0]![1]); ctx.lineTo(p[1]![0], p[1]![1]); ctx.moveTo(p[0]![0], p[0]![1]); ctx.lineTo(p[3]![0], p[3]![1]); ctx.stroke();
      ctx.strokeStyle = 'rgba(200,190,240,0.10)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(p[3]![0], p[3]![1] + 1); ctx.lineTo(p[2]![0], p[2]![1] + 1); ctx.stroke();
    }
  }
}

/** Waagrechtes Band auf einer Seitenfläche (Sockel, Gesims). */
function band(ctx: CanvasRenderingContext2D, a: Pt, b: Pt, z0: number, z1: number, fill: string): void {
  const p = [onFace(a, b, 0, z0), onFace(a, b, 1, z0), onFace(a, b, 1, z1), onFace(a, b, 0, z1)];
  ctx.beginPath(); ctx.moveTo(p[0]![0], p[0]![1]); for (const q of p.slice(1)) ctx.lineTo(q[0], q[1]); ctx.closePath();
  ctx.fillStyle = fill; ctx.fill();
}

/** Spitzbogenfenster mit warmem Licht, flach auf eine Seitenfläche projiziert. */
function faceWindow(ctx: CanvasRenderingContext2D, a: Pt, b: Pt, t: number, z: number, hw: number, hgt: number): void {
  const pts: Pt[] = [];
  const steps = 10;
  pts.push(onFace(a, b, t - hw, z), onFace(a, b, t - hw, z + hgt * 0.7));
  for (let i = 0; i <= steps; i++) {
    const ang = Math.PI - (i / steps) * Math.PI;
    pts.push(onFace(a, b, t + Math.cos(ang) * hw, z + hgt * 0.7 + Math.sin(ang) * hgt * 0.3));
  }
  pts.push(onFace(a, b, t + hw, z));
  const path = () => { ctx.beginPath(); ctx.moveTo(pts[0]![0], pts[0]![1]); for (const q of pts.slice(1)) ctx.lineTo(q[0], q[1]); ctx.closePath(); };
  path();
  const c = onFace(a, b, t, z + hgt * 0.5);
  const g = ctx.createRadialGradient(c[0], c[1], 1, c[0], c[1], hgt * 0.7);
  g.addColorStop(0, 'rgba(255,226,150,0.95)'); g.addColorStop(1, 'rgba(214,140,60,0.75)');
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = 'rgba(221,182,107,0.85)'; ctx.lineWidth = 2; ctx.stroke();
  // Sprosse
  ctx.strokeStyle = 'rgba(60,40,30,0.7)'; ctx.lineWidth = 1.5;
  const m0 = onFace(a, b, t, z), m1 = onFace(a, b, t, z + hgt * 0.95);
  ctx.beginPath(); ctx.moveTo(m0[0], m0[1]); ctx.lineTo(m1[0], m1[1]); ctx.stroke();
}

const BLOCKS: Record<string, (ctx: CanvasRenderingContext2D, baseY: number, r: () => number) => void> = {
  wall(ctx, by, r) {
    // Steinmauer: Sockel, Quaderlagen, Fenster mit Kerzenlicht, Gesims mit Goldkante, Deckplatte.
    const hh = BLOCK_HEIGHT.wall! * RES, cx = W / 2;
    const L: Pt = [0, by - H / 2], B: Pt = [cx, by], R: Pt = [W, by - H / 2], T: Pt = [cx, by - H];
    box(ctx, by, BLOCK_HEIGHT.wall!, { top: '#4b4566', left: '#2e2a42', right: '#24213a' });
    masonry(ctx, L, B, 10, hh - 14, '#353050', r);
    masonry(ctx, B, R, 10, hh - 14, '#29253e', r);
    band(ctx, L, B, 0, 10, '#1f1b30'); band(ctx, B, R, 0, 10, '#191628');
    faceWindow(ctx, L, B, 0.5, hh * 0.3, 0.13, hh * 0.38);
    faceWindow(ctx, B, R, 0.5, hh * 0.3, 0.13, hh * 0.38);
    // Gesims (überstehend) und Deckplatte
    band(ctx, L, B, hh - 14, hh - 4, '#4a4466'); band(ctx, B, R, hh - 14, hh - 4, '#3a3554');
    ctx.strokeStyle = 'rgba(221,182,107,0.75)'; ctx.lineWidth = 2;
    const g0 = onFace(L, B, 0, hh - 14), g1 = onFace(L, B, 1, hh - 14), g2 = onFace(B, R, 1, hh - 14);
    ctx.beginPath(); ctx.moveTo(g0[0], g0[1]); ctx.lineTo(g1[0], g1[1]); ctx.lineTo(g2[0], g2[1]); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(T[0], T[1] - hh); ctx.lineTo(R[0], R[1] - hh); ctx.lineTo(B[0], B[1] - hh); ctx.lineTo(L[0], L[1] - hh); ctx.closePath();
    const tg = ctx.createLinearGradient(0, T[1] - hh, 0, B[1] - hh);
    tg.addColorStop(0, '#5d5680'); tg.addColorStop(1, '#4a4468');
    ctx.fillStyle = tg; ctx.fill();
    ctx.strokeStyle = 'rgba(221,182,107,0.55)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(L[0], L[1] - hh); ctx.lineTo(B[0], B[1] - hh); ctx.lineTo(R[0], R[1] - hh); ctx.stroke();
  },
  bookshelf(ctx, by, r) {
    box(ctx, by, BLOCK_HEIGHT.bookshelf!, { top: '#6b4a2f', left: '#4a2f1c', right: '#3c2616' }, 0.08);
    const hh = BLOCK_HEIGHT.bookshelf! * RES;
    const colors = ['#8c2f3a', '#2f5b8c', '#3f7a4a', '#b08a3a', '#5e3c8c', '#7a5a3a'];
    for (let shelf = 0; shelf < 4; shelf++) {
      for (let i = 0; i < 9; i++) {
        const t = (i + 0.5) / 9;
        const x = 6 + t * (W / 2 - 10);
        const yBase = by - H / 2 + t * (H / 2) - 6 - shelf * (hh / 4.3);
        ctx.fillStyle = colors[Math.floor(r() * colors.length)]!;
        ctx.fillRect(x, yBase - 14 - r() * 4, 5, 14 + r() * 4);
      }
    }
  },
  hedge(ctx, by, r) {
    // Gestutzte Hecke: dunkler Fuß, Blattbüschel mit Licht von oben, einzelne violette Blüten.
    const hh = BLOCK_HEIGHT.hedge! * RES;
    box(ctx, by, BLOCK_HEIGHT.hedge!, { top: '#3a7a52', left: '#1f4a34', right: '#183c2a' }, 0.04);
    const L: Pt = [W * 0.02, by - H / 2], B: Pt = [W / 2, by - H * 0.02], R: Pt = [W * 0.98, by - H / 2];
    for (const [a, b, dark] of [[L, B, 0], [B, R, 1]] as const) {
      for (let i = 0; i < 34; i++) {
        const t = r(), z = 4 + r() * (hh - 6);
        const p = onFace(a, b, t, z);
        const lift = z / hh; // oben heller
        ctx.fillStyle = mix(dark ? '#1d4a30' : '#25603e', -0.25 + lift * 0.45 + (r() - 0.5) * 0.15);
        ctx.beginPath(); ctx.ellipse(p[0], p[1], 4 + r() * 3, 3 + r() * 2, 0, 0, Math.PI * 2); ctx.fill();
      }
    }
    // Deckfläche: gerundete Büschel
    const topY = by - H / 2 - hh;
    for (let i = 0; i < 30; i++) {
      const u = r() - 0.5, v = r() - 0.5;
      const x = W / 2 + (u - v) * (W * 0.9), y = topY + (u + v) * (H * 0.9);
      ctx.fillStyle = mix('#3f8a58', (r() - 0.3) * 0.35);
      ctx.beginPath(); ctx.ellipse(x, y, 5 + r() * 4, 3 + r() * 2, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; band(ctx, L, B, 0, 3, 'rgba(0,0,0,0.35)'); band(ctx, B, R, 0, 3, 'rgba(0,0,0,0.4)');
    for (let i = 0; i < 4; i++) {
      const u = r() - 0.5, v = r() - 0.5;
      glow(ctx, W / 2 + (u - v) * W * 0.8, topY + (u + v) * H * 0.8, 5, 'rgba(200,150,255,0.8)');
    }
  },
  pillar(ctx, by) {
    const hh = BLOCK_HEIGHT.pillar! * RES, cx = W / 2, base = by - H / 2, rad = 15 * RES / 2;
    box(ctx, by, 6, { top: '#5a547a', left: '#3a3552', right: '#2e2a44' }, 0.4);
    const g = ctx.createLinearGradient(cx - rad, 0, cx + rad, 0);
    g.addColorStop(0, '#3a3552'); g.addColorStop(0.35, '#7b74a0'); g.addColorStop(1, '#2a2640');
    ctx.fillStyle = g; ctx.fillRect(cx - rad, base - hh, rad * 2, hh - 8);
    ctx.fillStyle = '#c9a85e'; ctx.fillRect(cx - rad - 4, base - hh - 6, rad * 2 + 8, 8);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    for (let k = -2; k <= 2; k++) ctx.fillRect(cx + k * (rad / 2.6) - 1, base - hh + 4, 1.5, hh - 16);
  },
  tree(ctx, by, r) {
    const cx = W / 2, base = by - H / 2;
    ctx.fillStyle = '#4a3020'; ctx.fillRect(cx - 6, base - 70, 12, 70);
    const blobs = [[0, -120, 40], [-28, -96, 30], [28, -98, 30], [0, -86, 34], [-14, -140, 24], [16, -136, 24]];
    for (const [dx, dy, rr] of blobs) {
      ctx.fillStyle = mix('#2c6a3c', (r() - 0.5) * 0.3);
      ctx.beginPath(); ctx.arc(cx + dx!, base + dy!, rr!, 0, Math.PI * 2); ctx.fill();
    }
    for (let i = 0; i < 14; i++) glow(ctx, cx + (r() - 0.5) * 70, base - 80 - r() * 80, 4, 'rgba(255,230,140,0.7)');
  },
  lamp(ctx, by) {
    const cx = W / 2, base = by - H / 2, hh = BLOCK_HEIGHT.lamp! * RES;
    ctx.fillStyle = '#2a2433'; ctx.fillRect(cx - 3, base - hh, 6, hh);
    ctx.fillRect(cx - 9, base - 6, 18, 6);
    glow(ctx, cx, base - hh - 6, 30, 'rgba(255,210,122,0.75)');
    ctx.fillStyle = '#ffe2a0'; ctx.fillRect(cx - 7, base - hh - 16, 14, 18);
    ctx.strokeStyle = '#2a2433'; ctx.lineWidth = 2; ctx.strokeRect(cx - 7, base - hh - 16, 14, 18);
  },
  railing(ctx, by) {
    // Steinbalustrade entlang der vorderen Kanten: Sockelleiste, gedrechselte Docken, Handlauf mit Goldkante.
    const top = by - H / 2, hh = BLOCK_HEIGHT.railing! * RES;
    const edge = (t: number): Pt => [4 + t * (W - 8), top + (t <= 0.5 ? t : 1 - t) * H * 0.92];
    const line = (z: number, width: number, color: string) => {
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineJoin = 'round';
      ctx.beginPath(); for (let i = 0; i <= 10; i++) { const p = edge(i / 10); if (i) ctx.lineTo(p[0], p[1] - z); else ctx.moveTo(p[0], p[1] - z); } ctx.stroke();
    };
    line(2, 7, '#2a2540'); line(4, 4, '#4a4466');
    for (let i = 0; i <= 8; i++) {
      const [x, y] = edge(i / 8);
      // Docke: schmaler Hals, bauchige Mitte
      ctx.fillStyle = '#6d6790';
      ctx.beginPath();
      ctx.moveTo(x - 2, y - 5); ctx.quadraticCurveTo(x - 5, y - hh * 0.45, x - 2, y - hh + 6);
      ctx.lineTo(x + 2, y - hh + 6); ctx.quadraticCurveTo(x + 5, y - hh * 0.45, x + 2, y - 5); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(x - 2, y - hh * 0.6, 1.5, hh * 0.3);
    }
    line(hh - 2, 7, '#3a3554'); line(hh, 4, '#7a74a0');
    line(hh + 2, 1.5, 'rgba(221,182,107,0.9)');
  },
  fountain(ctx, by) {
    box(ctx, by, BLOCK_HEIGHT.fountain!, { top: '#2a6a92', left: '#5a5670', right: '#47435c' });
    const top = by - H - BLOCK_HEIGHT.fountain! * RES;
    diamond(ctx, W / 2, top + 6, W - 12, H - 6);
    const g = ctx.createLinearGradient(0, top, W, top + H);
    g.addColorStop(0, '#3aa0cc'); g.addColorStop(1, '#1d5c86');
    ctx.fillStyle = g; ctx.fill();
    glow(ctx, W / 2, top + H / 2, 26, 'rgba(160,240,255,0.35)');
  },
  statue(ctx, by) {
    box(ctx, by, 22, { top: '#6a6488', left: '#433e5c', right: '#36324c' }, 0.3);
    const cx = W / 2, base = by - H / 2 - 44;
    ctx.fillStyle = '#9a96b4';
    ctx.beginPath(); ctx.moveTo(cx - 16, base); ctx.lineTo(cx - 10, base - 70); ctx.lineTo(cx + 10, base - 70); ctx.lineTo(cx + 18, base); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.arc(cx, base - 82, 11, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#c9a85e'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(cx + 14, base - 30); ctx.lineTo(cx + 26, base - 96); ctx.stroke();
    glow(ctx, cx + 26, base - 98, 14, 'rgba(180,220,255,0.8)');
  },
  desk(ctx, by) {
    box(ctx, by, BLOCK_HEIGHT.desk!, { top: '#7a5434', left: '#4e331d', right: '#3e2816' }, 0.12);
    const top = by - H / 2 - BLOCK_HEIGHT.desk! * RES;
    ctx.fillStyle = '#e9dcc0'; ctx.fillRect(W / 2 - 14, top - 8, 22, 9);
    ctx.fillStyle = '#f2e6c8'; ctx.fillRect(W / 2 + 14, top - 22, 5, 14);
    glow(ctx, W / 2 + 16, top - 26, 14, 'rgba(255,200,110,0.8)');
  },
  dais(ctx, by) {
    box(ctx, by, BLOCK_HEIGHT.dais!, { top: '#3b2e66', left: '#2a2048', right: '#221a3c' });
    const top = by - H - BLOCK_HEIGHT.dais! * RES;
    diamond(ctx, W / 2, top + 10, W - 24, H - 20);
    ctx.strokeStyle = 'rgba(178,140,255,0.8)'; ctx.lineWidth = 2; ctx.shadowColor = '#9a6ce0'; ctx.shadowBlur = 10; ctx.stroke(); ctx.shadowBlur = 0;
  },
  enemy_post(ctx, by) {
    // Gegnerplatz (Task 25): flacher Bannkreis mit Runenstrichen am Boden; die Figur zeichnet worldEnemies.ts darüber.
    const cx = W / 2, cy = by - H / 2;
    ctx.save();
    ctx.translate(cx, cy); ctx.scale(1, 0.5);
    const glow = ctx.createRadialGradient(0, 0, 4, 0, 0, W * 0.42);
    glow.addColorStop(0, 'rgba(176,120,255,0.28)'); glow.addColorStop(1, 'rgba(176,120,255,0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, 0, W * 0.42, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(214,186,255,0.75)'; ctx.lineWidth = 3; ctx.shadowColor = '#9a6ce0'; ctx.shadowBlur = 8;
    ctx.beginPath(); ctx.arc(0, 0, W * 0.36, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(0, 0, W * 0.27, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * W * 0.28, Math.sin(a) * W * 0.28); ctx.lineTo(Math.cos(a + 0.18) * W * 0.35, Math.sin(a + 0.18) * W * 0.35); ctx.stroke();
    }
    ctx.restore();
  },
  crates(ctx, by) {
    box(ctx, by, 22, { top: '#9a7448', left: '#6a4c2c', right: '#5a3e22' }, 0.25);
    ctx.save(); ctx.translate(-10, -44); box(ctx, by, 16, { top: '#a8814f', left: '#74542f', right: '#604424' }, 0.55); ctx.restore();
  },
  orrery(ctx, by) {
    box(ctx, by, 10, { top: '#6a5a3a', left: '#4a3e26', right: '#3c321e' }, 0.3);
    const cx = W / 2, cy = by - H / 2 - 70;
    ctx.strokeStyle = '#d8b469'; ctx.lineWidth = 2.5;
    for (const [rx, ry, rot] of [[38, 14, 0.2], [30, 30, 0], [44, 10, -0.5]] as const) {
      ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.fillStyle = '#2a2433'; ctx.fillRect(cx - 2, cy, 4, 50);
    glow(ctx, cx, cy, 22, 'rgba(255,214,120,0.9)');
    ctx.fillStyle = '#7bb6e8'; ctx.beginPath(); ctx.arc(cx + 36, cy - 6, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e07b5a'; ctx.beginPath(); ctx.arc(cx - 26, cy + 18, 4, 0, Math.PI * 2); ctx.fill();
  },
  gate(ctx, by) {
    box(ctx, by, BLOCK_HEIGHT.gate!, { top: '#4b4566', left: '#2e2a42', right: '#24213a' });
    const base = by - H / 2, hh = BLOCK_HEIGHT.gate! * RES;
    ctx.save();
    ctx.translate(W * 0.75, base + H * 0.25);
    ctx.transform(1, -0.5, 0, 1, 0, 0);
    ctx.fillStyle = 'rgba(130,95,210,0.55)';
    ctx.beginPath(); ctx.moveTo(-22, 0); ctx.lineTo(-22, -hh * 0.55); ctx.quadraticCurveTo(0, -hh * 0.82, 22, -hh * 0.55); ctx.lineTo(22, 0); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#c9a85e'; ctx.lineWidth = 3; ctx.stroke();
    ctx.restore();
  },
  barrier(ctx, by) {
    // Rückfall ohne Weltgrafik: Mauerstück mit versiegeltem Bogen aus blassblauem Runenlicht.
    box(ctx, by, BLOCK_HEIGHT.barrier!, { top: '#4b4566', left: '#2e2a42', right: '#24213a' });
    const base = by - H / 2, hh = BLOCK_HEIGHT.barrier! * RES;
    ctx.save();
    ctx.translate(W * 0.25, base + H * 0.25);
    ctx.transform(1, 0.5, 0, 1, 0, 0);
    ctx.beginPath(); ctx.moveTo(-22, 0); ctx.lineTo(-22, -hh * 0.55); ctx.quadraticCurveTo(0, -hh * 0.82, 22, -hh * 0.55); ctx.lineTo(22, 0); ctx.closePath();
    ctx.fillStyle = 'rgba(170,215,255,0.75)'; ctx.shadowColor = '#9fd4ff'; ctx.shadowBlur = 14; ctx.fill();
    ctx.shadowBlur = 0; ctx.strokeStyle = '#c9a85e'; ctx.lineWidth = 3; ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, -hh * 0.7); ctx.lineTo(14, -hh * 0.38); ctx.lineTo(0, -hh * 0.08); ctx.lineTo(-14, -hh * 0.38); ctx.closePath(); ctx.stroke();
    ctx.restore();
  },
  flowerbed(ctx, by, r) {
    box(ctx, by, BLOCK_HEIGHT.flowerbed!, { top: '#3d2b1e', left: '#5a5670', right: '#47435c' }, 0.1);
    const top = by - H / 2 - BLOCK_HEIGHT.flowerbed! * RES;
    const colors = ['#e86a8a', '#f2d06a', '#9a7ae8', '#ffffff', '#e8964a'];
    for (let i = 0; i < 22; i++) {
      ctx.fillStyle = colors[Math.floor(r() * colors.length)]!;
      ctx.beginPath(); ctx.arc(W / 2 + (r() - 0.5) * (W - 30), top + (r() - 0.5) * (H - 24), 3, 0, Math.PI * 2); ctx.fill();
    }
  },
  dummy(ctx, by) {
    // Übungspuppe der Arena: Holzpfahl auf Holzsockel, Querholz als Arme mit Strohbüscheln, Strohsack mit Seilbändern
    // und gemalter Zielscheibe, Sackkopf.
    box(ctx, by, 5, { top: '#8a6238', left: '#5e3f22', right: '#4c321a' }, 0.5);
    const cx = W / 2, base = by - H / 2 - 5 * RES, hh = BLOCK_HEIGHT.dummy! * RES;
    ctx.fillStyle = '#7a5230'; ctx.fillRect(cx - 5, base - hh, 10, hh);
    ctx.fillStyle = 'rgba(255,230,190,0.22)'; ctx.fillRect(cx - 4, base - hh, 3, hh);
    // Arme (Querholz) mit Strohbüscheln an den Enden
    const armY = base - hh * 0.74;
    ctx.strokeStyle = '#9a6a3c'; ctx.lineWidth = 9; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(cx - 40, armY + 3); ctx.lineTo(cx + 40, armY - 3); ctx.stroke();
    ctx.strokeStyle = '#e2c27a'; ctx.lineWidth = 2.5;
    for (const side of [-1, 1]) {
      for (let k = -2; k <= 2; k++) {
        ctx.beginPath(); ctx.moveTo(cx + side * 38, armY - side * 3); ctx.lineTo(cx + side * 50, armY - side * 3 + k * 4); ctx.stroke();
      }
    }
    // Rumpf (Strohsack)
    const bodyTop = base - hh * 0.9, bodyH = hh * 0.52;
    const g = ctx.createLinearGradient(cx - 24, 0, cx + 24, 0);
    g.addColorStop(0, '#a8843e'); g.addColorStop(0.45, '#ecd08a'); g.addColorStop(1, '#8a6a30');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(cx, bodyTop + bodyH / 2, 24, bodyH / 2, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#5a3a20'; ctx.lineWidth = 3.5;
    for (const t of [0.2, 0.8]) { ctx.beginPath(); ctx.moveTo(cx - 22, bodyTop + bodyH * t); ctx.lineTo(cx + 22, bodyTop + bodyH * t + 2); ctx.stroke(); }
    // Zielscheibe auf der Brust
    for (const [r, c] of [[13, '#f4ecdd'], [9, '#b8343c'], [5, '#f4ecdd'], [2.2, '#b8343c']] as const) {
      ctx.fillStyle = c; ctx.beginPath(); ctx.arc(cx, bodyTop + bodyH * 0.5, r, 0, Math.PI * 2); ctx.fill();
    }
    // Kopf (Sack, abgebunden)
    ctx.fillStyle = '#d8b468'; ctx.beginPath(); ctx.arc(cx, bodyTop - 14, 15, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#5a3a20'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(cx - 11, bodyTop - 1); ctx.lineTo(cx + 11, bodyTop); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.beginPath(); ctx.arc(cx - 6, bodyTop - 20, 5, 0, Math.PI * 2); ctx.fill();
  },
  crystal(ctx, by) {
    // Rückfall ohne Weltgrafik: Sockel mit Kristall (der Kristall schwebt nur mit Sprite, siehe ambience.ts).
    box(ctx, by, 22, { top: '#5a4a7a', left: '#3a3052', right: '#2e2644' }, 0.3);
    const cx = W / 2, base = by - H / 2 - 52;
    ctx.beginPath(); ctx.moveTo(cx, base - 64); ctx.lineTo(cx + 14, base - 28); ctx.lineTo(cx, base); ctx.lineTo(cx - 14, base - 28); ctx.closePath();
    ctx.fillStyle = '#8a64d8'; ctx.fill();
    ctx.strokeStyle = 'rgba(230,214,255,0.8)'; ctx.lineWidth = 2; ctx.stroke();
  },
};

/** Liefert Bild + Ursprung (Mitte der Grundraute) eines Aufbaus. */
export function blockCanvas(name: string, variant: number): { canvas: HTMLCanvasElement; originY: number } {
  const lift = (BLOCK_HEIGHT[name] ?? 30) * RES + 90 * RES * (name === 'tree' ? 0.4 : 0);
  const height = Math.ceil(H + lift + 20);
  const [c, ctx] = canvas(W, height);
  const baseY = height; // Unterkante der Grundraute
  (BLOCKS[name] ?? BLOCKS.crates!)(ctx, baseY, rng(variant * 104729 + name.length));
  return { canvas: c, originY: (height - H / 2) / height };
}

/* ------------------------------------------------------------------ Effekte */

export function lightCanvas(): HTMLCanvasElement {
  const [c, ctx] = canvas(256, 128);
  const g = ctx.createRadialGradient(128, 64, 0, 128, 64, 128);
  g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.4, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.save(); ctx.scale(1, 0.5); ctx.translate(0, 64);
  ctx.fillStyle = g; ctx.fillRect(0, -64, 256, 256);
  ctx.restore();
  return c;
}

export function shadowCanvas(): HTMLCanvasElement {
  const [c, ctx] = canvas(64, 32);
  const g = ctx.createRadialGradient(32, 16, 0, 32, 16, 32);
  g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save(); ctx.scale(1, 0.5); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(32, 32, 32, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  return c;
}

export function moteCanvas(): HTMLCanvasElement {
  const [c, ctx] = canvas(16, 16);
  glow(ctx, 8, 8, 8, 'rgba(255,240,200,1)');
  return c;
}

/** Funkeln einer Entdeckung: vierzackiger Stern mit weichem Schein (weiß, im Spiel eingefärbt). */
export function sparkleCanvas(): HTMLCanvasElement {
  const [c, ctx] = canvas(48, 48);
  glow(ctx, 24, 24, 16, 'rgba(255,255,255,0.55)');
  ctx.fillStyle = 'rgba(255,255,255,1)';
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? 22 : 4;
    const a = (i * Math.PI) / 4 - Math.PI / 2;
    ctx.lineTo(24 + Math.cos(a) * r, 24 + Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();
  return c;
}

/** Lichtsäule beim Erscheinen: senkrechter Strahl, unten (Fußpunkt) am hellsten, seitlich weich auslaufend. */
export const LIGHT_COLUMN = { w: 48, h: 256 };
export function columnCanvas(): HTMLCanvasElement {
  const [c, ctx] = canvas(LIGHT_COLUMN.w, LIGHT_COLUMN.h);
  const across = ctx.createLinearGradient(0, 0, LIGHT_COLUMN.w, 0);
  across.addColorStop(0, 'rgba(255,255,255,0)'); across.addColorStop(0.5, 'rgba(255,255,255,1)'); across.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = across; ctx.fillRect(0, 0, LIGHT_COLUMN.w, LIGHT_COLUMN.h);
  // Nach oben ausblenden: Alpha der bereits gezeichneten Fläche mit einem senkrechten Verlauf multiplizieren.
  ctx.globalCompositeOperation = 'destination-in';
  const up = ctx.createLinearGradient(0, 0, 0, LIGHT_COLUMN.h);
  up.addColorStop(0, 'rgba(0,0,0,0)'); up.addColorStop(0.7, 'rgba(0,0,0,0.7)'); up.addColorStop(1, 'rgba(0,0,0,1)');
  ctx.fillStyle = up; ctx.fillRect(0, 0, LIGHT_COLUMN.w, LIGHT_COLUMN.h);
  ctx.globalCompositeOperation = 'source-over';
  return c;
}

/** Schlagschatten einer Figur: weicher Keil, am Fußpunkt (links, x = 10) kräftig, zur Spitze hin auslaufend. */
export const CAST_SHADOW = { w: 128, h: 40, footX: 10 };
export function castShadowCanvas(): HTMLCanvasElement {
  const [c, ctx] = canvas(CAST_SHADOW.w, CAST_SHADOW.h);
  ctx.filter = 'blur(4px)';
  const g = ctx.createLinearGradient(CAST_SHADOW.footX, 0, CAST_SHADOW.w - 8, 0);
  g.addColorStop(0, 'rgba(0,0,0,0.95)'); g.addColorStop(0.55, 'rgba(0,0,0,0.6)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.ellipse(CAST_SHADOW.w / 2, CAST_SHADOW.h / 2, CAST_SHADOW.w / 2 - 8, 9, 0, 0, Math.PI * 2); ctx.fill();
  return c;
}

/** Schwebende Raute über Personen, die gerade das Ziel sind. */
/** Questmarker über einem NPC: goldene Raute mit „!“ (neue Aufgabe) oder „?“ (Abschluss wartet). */
export function markerCanvas(kind: '!' | '?' = '!'): HTMLCanvasElement {
  const [c, ctx] = canvas(40, 56);
  glow(ctx, 20, 22, 20, kind === '?' ? 'rgba(190,225,255,0.55)' : 'rgba(255,214,120,0.6)');
  ctx.beginPath(); ctx.moveTo(20, 4); ctx.lineTo(34, 22); ctx.lineTo(20, 40); ctx.lineTo(6, 22); ctx.closePath();
  ctx.fillStyle = '#f2cf7a'; ctx.fill();
  ctx.strokeStyle = '#6b4a14'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#3b2608';
  if (kind === '!') {
    ctx.fillRect(18, 12, 4, 14); ctx.fillRect(18, 29, 4, 4);
  } else {
    // Fragezeichen als Linienzug (keine Schriftabhängigkeit).
    ctx.strokeStyle = '#3b2608'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(20, 17, 4.6, Math.PI * 1.05, Math.PI * 0.45); ctx.quadraticCurveTo(20, 22, 20, 25); ctx.stroke();
    ctx.fillRect(18, 29, 4, 4);
  }
  return c;
}

/** Zielmarkierung am Boden beim Antippen. */
export function tapRingCanvas(): HTMLCanvasElement {
  const [c, ctx] = canvas(W, H);
  ctx.strokeStyle = 'rgba(242,207,122,0.95)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(W / 2, H / 2, W * 0.32, H * 0.32, 0, 0, Math.PI * 2); ctx.stroke();
  return c;
}

/** Stehender Portalring über dem Podest der Portalhalle. */
export function portalRingCanvas(): HTMLCanvasElement {
  const [c, ctx] = canvas(200, 260);
  glow(ctx, 100, 130, 110, 'rgba(154,108,224,0.45)');
  for (const [rx, ry, a, w] of [[78, 112, 0.9, 6], [66, 98, 0.55, 3], [54, 84, 0.35, 2]] as const) {
    ctx.strokeStyle = `rgba(200,170,255,${a})`; ctx.lineWidth = w; ctx.shadowColor = '#9a6ce0'; ctx.shadowBlur = 16;
    ctx.beginPath(); ctx.ellipse(100, 130, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.shadowBlur = 0;
  const g = ctx.createRadialGradient(100, 130, 0, 100, 130, 70);
  g.addColorStop(0, 'rgba(230,210,255,0.55)'); g.addColorStop(1, 'rgba(90,60,170,0.05)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(100, 130, 60, 88, 0, 0, Math.PI * 2); ctx.fill();
  return c;
}

/* ------------------------------------------------------------------ Lebendige Umgebung (ambience.ts) */

/** Runder weicher Lichtschein (Kristall-Aura). */
export function orbCanvas(): HTMLCanvasElement {
  const [c, ctx] = canvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,0.85)'); g.addColorStop(0.3, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  return c;
}

/** Vierstrahliges Glitzern für Lichtreflexe auf Wasser und Marmor. */
export function glintCanvas(): HTMLCanvasElement {
  const [c, ctx] = canvas(32, 32);
  glow(ctx, 16, 16, 7, 'rgba(255,255,255,0.9)');
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.beginPath(); ctx.moveTo(16, 1); ctx.lineTo(17.2, 14.8); ctx.lineTo(31, 16); ctx.lineTo(17.2, 17.2); ctx.lineTo(16, 31); ctx.lineTo(14.8, 17.2); ctx.lineTo(1, 16); ctx.lineTo(14.8, 14.8); ctx.closePath(); ctx.fill();
  return c;
}

/** Wassertropfen (länglich, hell) für die Brunnengischt. */
export function dropCanvas(): HTMLCanvasElement {
  const [c, ctx] = canvas(8, 14);
  const g = ctx.createRadialGradient(4, 9, 0, 4, 9, 6);
  g.addColorStop(0, 'rgba(235,250,255,1)'); g.addColorStop(1, 'rgba(160,220,255,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(4, 8, 3, 6, 0, 0, Math.PI * 2); ctx.fill();
  return c;
}

export const BANNER_FRAMES = 6;
/** Größe eines Fahnenbilds in Bildpixeln (doppelte Auflösung). */
export const BANNER_FRAME = { w: 56, h: 128 };

/**
 * Fahnenstreifen: BANNER_FRAMES Bilder nebeneinander, Stoff hängt an einer Goldstange und wellt sich.
 * face 'sw' = Mauer läuft nach rechts unten (Scherung +0,5), 'se' = nach rechts oben (−0,5).
 * Fußpunkt (Mitte der Stange auf der Mauer) liegt bei (w/2, 24) jedes Bilds.
 */
export function bannerCanvas(color: string, face: 'sw' | 'se'): HTMLCanvasElement {
  const { w: fw, h: fh } = BANNER_FRAME;
  const [c, ctx] = canvas(fw * BANNER_FRAMES, fh);
  const k = face === 'sw' ? 0.5 : -0.5;
  const bw = 30, len = 84, top = 24;
  for (let f = 0; f < BANNER_FRAMES; f++) {
    const phase = (f / BANNER_FRAMES) * Math.PI * 2;
    ctx.save();
    ctx.translate(f * fw + fw / 2, 0);
    ctx.transform(1, k, 0, 1, 0, 0);
    // Stoff in senkrechten Streifen; jeder Streifen hängt etwas anders (Welle läuft nach unten).
    for (let i = 0; i < bw; i += 2) {
      const u = i / bw;
      const wave = Math.sin(phase + u * 5);
      const tail = u < 0.5 ? u * 2 : (1 - u) * 2; // Spitze unten in der Mitte
      const bottom = top + len - 14 + tail * 14 + wave * 2.5;
      const shade = 0.18 * Math.sin(phase + u * 5 + 1.2);
      ctx.fillStyle = mix(color, shade);
      ctx.fillRect(i - bw / 2, top + 2, 2.2, bottom - top - 2);
    }
    // Goldsaum und Wappen (Raute mit Stern, keine Schrift).
    const sway = Math.sin(phase) * 1.2;
    ctx.fillStyle = '#ddb66b';
    ctx.fillRect(-bw / 2, top + 6, bw, 3);
    ctx.beginPath();
    ctx.moveTo(sway, top + 22); ctx.lineTo(sway + 9, top + 38); ctx.lineTo(sway, top + 54); ctx.lineTo(sway - 9, top + 38); ctx.closePath();
    ctx.strokeStyle = '#ddb66b'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = 'rgba(255,241,207,0.9)';
    ctx.beginPath(); ctx.arc(sway, top + 38, 3.5, 0, Math.PI * 2); ctx.fill();
    // Stange mit Endknäufen.
    ctx.fillStyle = '#c9a85e'; ctx.fillRect(-bw / 2 - 5, top - 2, bw + 10, 4);
    ctx.beginPath(); ctx.arc(-bw / 2 - 6, top, 3.5, 0, Math.PI * 2); ctx.arc(bw / 2 + 6, top, 3.5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  return c;
}

export const CREATURE_FRAMES = 2;
export const CREATURE_FRAME = 64;

/** Fliegende Kreatur, zwei Flügelbilder nebeneinander (Blick nach rechts). */
export function creatureCanvas(kind: 'owl' | 'wisp' | 'moth'): HTMLCanvasElement {
  const S = CREATURE_FRAME;
  const [c, ctx] = canvas(S * CREATURE_FRAMES, S);
  for (let f = 0; f < CREATURE_FRAMES; f++) {
    const cx = f * S + S / 2, cy = S / 2, up = f === 0 ? -1 : 0.6;
    if (kind === 'owl') {
      ctx.fillStyle = '#2a2236';
      for (const side of [-1, 1]) {
        ctx.beginPath(); ctx.moveTo(cx + side * 4, cy - 2);
        ctx.quadraticCurveTo(cx + side * 16, cy - 2 + up * 16, cx + side * 28, cy + up * 10);
        ctx.quadraticCurveTo(cx + side * 16, cy + 6, cx + side * 4, cy + 6); ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = '#4a3d52'; ctx.beginPath(); ctx.ellipse(cx, cy + 2, 7, 10, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#8a7a6a'; ctx.beginPath(); ctx.ellipse(cx + 1, cy + 5, 4, 6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffd27a'; ctx.beginPath(); ctx.arc(cx + 2, cy - 4, 1.6, 0, Math.PI * 2); ctx.arc(cx + 6, cy - 4, 1.6, 0, Math.PI * 2); ctx.fill();
    } else if (kind === 'moth') {
      for (const side of [-1, 1]) {
        ctx.fillStyle = 'rgba(240,226,190,0.9)';
        ctx.beginPath(); ctx.ellipse(cx + side * 7, cy - 3 + up * 3, 7, 4 + (f === 0 ? 2 : 0), side * 0.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(200,170,240,0.85)';
        ctx.beginPath(); ctx.ellipse(cx + side * 5, cy + 4, 4, 3, -side * 0.4, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = '#5a4a3a'; ctx.fillRect(cx - 1, cy - 5, 2, 11);
      glow(ctx, cx, cy, 14, 'rgba(255,240,200,0.25)');
    } else {
      glow(ctx, cx, cy, 22, 'rgba(127,216,240,0.55)');
      glow(ctx, cx, cy, 9, 'rgba(235,250,255,0.95)');
      ctx.fillStyle = 'rgba(200,240,255,0.7)';
      for (const side of [-1, 1]) { ctx.beginPath(); ctx.ellipse(cx + side * 9, cy - 4 + up * 3, 6, 2.5, side * 0.6, 0, Math.PI * 2); ctx.fill(); }
    }
  }
  return c;
}
