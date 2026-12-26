// Gemeinsame Freistell-Werkzeuge der Asset-Pipelines (Welt: build-world-sprites.mjs, Kampf: battle/build-battle-assets.mjs).
// Magenta-Key mit weichem Übergang, Inselentfernung, Kantenaufweichung, Despill (Entmischen), Begrenzungsrahmen.
import sharp from 'sharp';

export const KEY = [250, 2, 252];

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export async function readRgba(file) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}

/** Toleranz-Key: Abstand zur Schlüsselfarbe < lo → transparent, > hi → deckend, dazwischen weich. */
export function chromaKey(img, [lo, hi], despill) {
  const { data, w, h } = img;
  const alpha = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    const d = Math.hypot(r - KEY[0], g - KEY[1], b - KEY[2]);
    // Magenta-Anteil: Rot und Blau beide deutlich über Grün.
    alpha[i] = clamp((d - lo) / (hi - lo), 0, 1);
    if (despill === 'strong') {
      const m = Math.min(r, b) - g;
      if (m > 150 && r > 200) alpha[i] = Math.min(alpha[i], clamp((210 - m) / 60, 0, 1));
    }
  }
  // Nur Hintergrund, der mit dem Bildrand zusammenhängt, wird ausgestanzt: magentanahe Töne im Motiv
  // (Kristallglanz, violettes Licht) bleiben deckend.
  const bg = new Uint8Array(w * h);
  const stack = [];
  for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
  while (stack.length) {
    const p = stack.pop();
    if (bg[p] || alpha[p] >= 1) continue;
    bg[p] = 1;
    const x = p % w, y = (p - x) / w;
    if (x > 0) stack.push(p - 1);
    if (x < w - 1) stack.push(p + 1);
    if (y > 0) stack.push(p - w);
    if (y < h - 1) stack.push(p + w);
  }
  // Eingeschlossene Taschen (zwischen Ästen, im Laternenbogen) nur bei fast reiner Schlüsselfarbe ausstanzen.
  for (let i = 0; i < w * h; i++) {
    if (bg[i]) continue;
    const d = Math.hypot(data[i * 4] - KEY[0], data[i * 4 + 1] - KEY[1], data[i * 4 + 2] - KEY[2]);
    alpha[i] = clamp((d - 30) / 30, 0, 1);
  }
  return alpha;
}

/** Entfernt zusammenhängende Flecken unter minSize Pixeln (Lichtpartikel, Störungen). */
export function dropIslands(alpha, w, h, minSize) {
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || alpha[s] < 0.1) continue;
    let top = 0, n = 0;
    const members = [];
    stack[top++] = s; seen[s] = 1;
    while (top) {
      const p = stack[--top];
      members.push(p); n++;
      const x = p % w, y = (p - x) / w;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const q = ny * w + nx;
        if (!seen[q] && alpha[q] >= 0.1) { seen[q] = 1; stack[top++] = q; }
      }
    }
    if (n < minSize) for (const p of members) alpha[p] = 0;
  }
  // Reste unter der Sichtbarkeitsschwelle ebenfalls entfernen.
  for (let i = 0; i < w * h; i++) if (alpha[i] < 0.1) alpha[i] = 0;
}

/** 1-px-Kantenaufweichung: Randpixel bekommen den Mittelwert ihrer 3×3-Nachbarschaft als Alpha. */
export function softenEdges(alpha, w, h) {
  const out = Float32Array.from(alpha);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (alpha[i] === 0) continue;
      let edge = false, sum = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const a = alpha[i + dy * w + dx];
        sum += a;
        if (a === 0) edge = true;
      }
      if (edge) out[i] = Math.min(alpha[i], sum / 9 + 0.15);
    }
  }
  return out;
}

/** Despill: halbtransparente und Randpixel von der Schlüsselfarbe entmischen, Magenta-Stich begrenzen. */
export function despill(img, alpha) {
  const { data, w, h } = img;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x, a = alpha[i];
      if (a === 0) continue;
      let near = a < 1;
      for (let dy = -2; dy <= 2 && !near; dy++) for (let dx = -2; dx <= 2 && !near; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h && alpha[ny * w + nx] === 0) near = true;
      }
      if (!near) continue;
      let r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
      if (a < 1) {
        const k = Math.max(a, 0.25);
        r = (r - (1 - k) * KEY[0]) / k; g = (g - (1 - k) * KEY[1]) / k; b = (b - (1 - k) * KEY[2]) / k;
      }
      // Magenta-Stich: Rot und Blau höchstens wenig über dem helleren Rest.
      const spill = Math.min(r, b) - g;
      if (spill > 40) { const cut = spill - 40; r -= cut; b -= cut; }
      data[i * 4] = clamp(Math.round(r), 0, 255); data[i * 4 + 1] = clamp(Math.round(g), 0, 255); data[i * 4 + 2] = clamp(Math.round(b), 0, 255);
    }
  }
}

export function bbox(alpha, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (alpha[y * w + x] > 0.03) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) throw new Error('Bild ist nach dem Freistellen leer');
  return { x0, y0, x1, y1 };
}

