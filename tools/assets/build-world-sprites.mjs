// Sprite-Pipeline der Welt: Rohbilder (tools/assets/raw/, gitignored) → client/public/world/*.webp + manifest.json.
//
// Props:  Magenta freistellen (Toleranz-Key auf ≈(250,2,252) mit weichem Übergang), Randsaum entfernen
//         (Despill durch Entmischen), kleine Inseln (Partikel) löschen, auf Inhalt zuschneiden, je Prop auf
//         seinen Fußabdruck skalieren (widthTiles × 64 px × 2 für Retina), Fußpunkt als Anker ins Manifest.
//         Animierte Props (animate: "shimmer") werden als horizontaler Streifen mit frames/fps geschrieben.
// Boden:  nahtlose Draufsicht-Textur → 4×4 Rauten (45° gedreht, y × 0,5) als Varianten-Streifen; benachbarte
//         Kacheln lesen benachbarte Texturbereiche, dadurch laufen Muster über Kachelgrenzen weiter.
//
// Aufruf: node tools/assets/build-world-sprites.mjs [--preview]   (--preview schreibt Prüfbilder nach tools/assets/raw/preview/)
import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const RAW = join(HERE, 'raw');
const OUT = join(ROOT, 'client', 'public', 'world');
const PREVIEW = join(RAW, 'preview');
const config = JSON.parse(readFileSync(join(HERE, 'sprites.config.json'), 'utf8'));

const RES = 2;
const TILE_W = 64 * RES; // Rautenbreite in Ausgabepixeln
const KEY = [250, 2, 252];
const QUALITY = 82;
const GRID = 4; // Bodenraster 4×4
const GW = TILE_W + 4, GH = TILE_W / 2 + 4; // Bodenbild mit 2 px Rand (überlappt die Nachbarn, keine Haarfugen)

/* ------------------------------------------------------------------ Hilfen */

async function readRgba(file) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Toleranz-Key: Abstand zur Schlüsselfarbe < lo → transparent, > hi → deckend, dazwischen weich. */
function chromaKey(img, [lo, hi], despill) {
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
function dropIslands(alpha, w, h, minSize) {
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
function softenEdges(alpha, w, h) {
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
function despill(img, alpha) {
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

function bbox(alpha, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (alpha[y * w + x] > 0.03) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) throw new Error('Bild ist nach dem Freistellen leer');
  return { x0, y0, x1, y1 };
}

/** Fußpunkt-Heuristik: Mitte der deckenden Pixel in den untersten 6 Zeilen. */
function autoFoot(alpha, w, box) {
  let sx = 0, n = 0;
  for (let y = box.y1 - 5; y <= box.y1; y++) for (let x = box.x0; x <= box.x1; x++) if (alpha[y * w + x] > 0.5) { sx += x; n++; }
  return [n ? sx / n : (box.x0 + box.x1) / 2, box.y1];
}

/** Leuchtendes Wasser schimmern lassen: helle, gesättigte Violett-/Cyan-Töne wellenförmig aufhellen. */
function shimmerFrame(rgba, w, h, phase) {
  const out = Buffer.from(rgba);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (out[i + 3] === 0) continue;
    const r = out[i], g = out[i + 1], b = out[i + 2];
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const glowing = b > 150 && max - min > 70 && b >= r; // arkanviolettes/blaues Leuchten
    if (!glowing) continue;
    const wave = Math.sin((x * 0.045 + y * 0.09) - phase * Math.PI * 2) * 0.5 + 0.5;
    const k = 0.82 + wave * 0.36;
    out[i] = clamp(Math.round(r * k), 0, 255); out[i + 1] = clamp(Math.round(g * k), 0, 255); out[i + 2] = clamp(Math.round(b * k), 0, 255);
  }
  return out;
}

/* ------------------------------------------------------------------ Props */

async function buildProp(def) {
  const img = await readRgba(join(RAW, def.src));
  const alpha = chromaKey(img, def.keyTol ?? [60, 120], def.despill);
  dropIslands(alpha, img.w, img.h, def.minIsland ?? 60);
  const soft = softenEdges(alpha, img.w, img.h);
  despill(img, soft);
  for (let i = 0; i < img.w * img.h; i++) img.data[i * 4 + 3] = Math.round(soft[i] * 255);

  const box = bbox(soft, img.w, img.h);
  let foot = def.foot ?? autoFoot(soft, img.w, box);
  const cw = box.x1 - box.x0 + 1, ch = box.y1 - box.y0 + 1;
  let cropped = sharp(img.data, { raw: { width: img.w, height: img.h, channels: 4 } }).extract({ left: box.x0, top: box.y0, width: cw, height: ch });
  foot = [foot[0] - box.x0, foot[1] - box.y0];
  if (def.flipX) { cropped = cropped.flop(); foot = [cw - 1 - foot[0], foot[1]]; }

  const targetW = Math.round(def.widthTiles * TILE_W);
  const scale = targetW / cw;
  const targetH = Math.max(1, Math.round(ch * scale));
  const scaled = await sharp(await cropped.png().toBuffer()).resize(targetW, targetH, { kernel: 'lanczos3' }).raw().toBuffer();
  const fx = foot[0] * scale, fy = foot[1] * scale;

  // Ankerpunkt = vordere Ecke des Fußabdrucks. Der Fuß liegt um footAt (Kacheln) davon versetzt.
  const [ax, ay] = def.footAt ?? [0, 0];
  const offX = (ax - ay) * (TILE_W / 2), offY = (ax + ay) * (TILE_W / 4);
  const anchorPx = [fx - offX, fy - offY];
  // Leinwand so erweitern, dass der Anker im Bild liegt (Anker 0..1 im Manifest).
  const padL = Math.max(0, Math.ceil(-anchorPx[0])), padR = Math.max(0, Math.ceil(anchorPx[0] - targetW + 1));
  const padT = Math.max(0, Math.ceil(-anchorPx[1])), padB = Math.max(0, Math.ceil(anchorPx[1] - targetH + 1));
  const W = targetW + padL + padR, H = targetH + padT + padB;
  const frame = Buffer.alloc(W * H * 4);
  for (let y = 0; y < targetH; y++) scaled.copy(frame, ((y + padT) * W + padL) * 4, y * targetW * 4, (y + 1) * targetW * 4);

  const frames = def.frames ?? 1;
  const strip = Buffer.alloc(W * frames * H * 4);
  for (let f = 0; f < frames; f++) {
    const fr = def.animate === 'shimmer' && frames > 1 ? shimmerFrame(frame, W, H, f / frames) : frame;
    for (let y = 0; y < H; y++) fr.copy(strip, (y * W * frames + f * W) * 4, y * W * 4, (y + 1) * W * 4);
  }
  const file = `${def.key}.webp`;
  await sharp(strip, { raw: { width: W * frames, height: H, channels: 4 } }).webp({ quality: QUALITY, alphaQuality: 90, effort: 6 }).toFile(join(OUT, file));

  const entry = {
    key: def.key, file, w: W, h: H,
    anchorX: +((anchorPx[0] + padL) / W).toFixed(4), anchorY: +((anchorPx[1] + padT) / H).toFixed(4),
    footprint: def.footprint, kind: 'prop',
  };
  if (frames > 1) entry.frames = frames;
  if (def.fps) entry.fps = def.fps;
  if (def.tile) entry.tile = def.tile;
  return { entry, rgba: strip, stripW: W * frames };
}

/* ------------------------------------------------------------------ Boden */

/** Kanten einer fast nahtlosen Textur angleichen: Mischung mit der um eine halbe Breite verschobenen Kopie. */
function makeSeamless(data, s) {
  const out = Buffer.alloc(data.length);
  const band = s * 0.08;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const ex = Math.min(x, s - 1 - x), ey = Math.min(y, s - 1 - y);
    const wx = clamp(1 - ex / band, 0, 1), wy = clamp(1 - ey / band, 0, 1);
    const wgt = Math.max(wx, wy) * 0.5; // am Rand halb/halb → links und rechts identisch
    const i = (y * s + x) * 4;
    const j = (((y + s / 2) % s) * s + ((x + s / 2) % s)) * 4;
    for (let c = 0; c < 4; c++) out[i + c] = Math.round(data[i + c] * (1 - wgt) + data[j + c] * wgt);
  }
  return out;
}

async function buildGround(def) {
  const S = GRID * 96; // Texturgröße passend zur Rautenauflösung (keine Treppchen beim Verkleinern)
  let pipe = sharp(join(RAW, def.src)).resize(S, S, { kernel: 'lanczos3' });
  if (def.tone) pipe = pipe.modulate(def.tone); // { brightness, saturation } – an die Nachbarböden angleichen
  let tex = await pipe.ensureAlpha().raw().toBuffer();
  if (def.seamless !== false) tex = makeSeamless(tex, S);
  const sample = (u, v, c) => {
    // bilinear, mit Umlauf
    u = ((u % S) + S) % S; v = ((v % S) + S) % S;
    const x0 = Math.floor(u), y0 = Math.floor(v), x1 = (x0 + 1) % S, y1 = (y0 + 1) % S, fx = u - x0, fy = v - y0;
    const p = (x, y) => tex[(y * S + x) * 4 + c];
    return (p(x0, y0) * (1 - fx) + p(x1, y0) * fx) * (1 - fy) + (p(x0, y1) * (1 - fx) + p(x1, y1) * fx) * fy;
  };
  const frames = GRID * GRID;
  const strip = Buffer.alloc(GW * frames * GH * 4);
  const cellPx = S / GRID;
  for (let cy = 0; cy < GRID; cy++) for (let cx = 0; cx < GRID; cx++) {
    const f = cy * GRID + cx;
    for (let py = 0; py < GH; py++) for (let px = 0; px < GW; px++) {
      const dx = px + 0.5 - GW / 2, dy = py + 0.5 - GH / 2;
      // Raute mit 1 px Überstand, 1 px weiche Kante
      const dist = Math.abs(dx) / (TILE_W / 2 + 1) + Math.abs(dy) / (TILE_W / 4 + 0.5);
      const a = clamp((1 - dist) * (TILE_W / 4) + 0.5, 0, 1);
      if (a <= 0) continue;
      // Bildschirmversatz → Weltversatz (Umkehrung von toScreen)
      const u = (dx / (TILE_W / 2) + dy / (TILE_W / 4)) / 2, v = (dy / (TILE_W / 4) - dx / (TILE_W / 2)) / 2;
      const tu = (cx + 0.5 + u) * cellPx, tv = (cy + 0.5 + v) * cellPx;
      const o = (py * GW * frames + f * GW + px) * 4;
      strip[o] = sample(tu, tv, 0); strip[o + 1] = sample(tu, tv, 1); strip[o + 2] = sample(tu, tv, 2);
      strip[o + 3] = Math.round(a * 255);
    }
  }
  const file = `${def.key}.webp`;
  await sharp(strip, { raw: { width: GW * frames, height: GH, channels: 4 } }).webp({ quality: QUALITY, alphaQuality: 90, effort: 6 }).toFile(join(OUT, file));
  return { entry: { key: def.key, file, w: GW, h: GH, anchorX: 0.5, anchorY: 0.5, footprint: [1, 1], frames, tile: def.tile, kind: 'ground' }, rgba: strip, stripW: GW * frames };
}

/* ------------------------------------------------------------------ Prüfbilder */

/** Prop auf hellem und dunklem Grund mit Fußabdruck-Raute (cyan) und Ankerpunkt (gelb), Maßstab wie im Spiel (0,5). */
async function preview(entry, rgba, stripW) {
  mkdirSync(PREVIEW, { recursive: true });
  const [fw, fh] = entry.footprint;
  const first = await sharp(rgba, { raw: { width: stripW, height: entry.h, channels: 4 } })
    .extract({ left: 0, top: 0, width: entry.w, height: entry.h }).resize(Math.round(entry.w / 2), Math.round(entry.h / 2)).png().toBuffer();
  const w = Math.round(entry.w / 2), h = Math.round(entry.h / 2);
  const pad = 40, PW = w + pad * 2, PH = h + pad * 2;
  const ax = pad + entry.anchorX * w, ay = pad + entry.anchorY * h;
  // Fußabdruck: vordere Ecke = Anker; Ecken über toScreen
  const pt = (x, y) => [ax + (x - fw - (y - fh)) * 32, ay + (x - fw + (y - fh)) * 16];
  const poly = [pt(0, 0), pt(fw, 0), pt(fw, fh), pt(0, fh)].map((p) => p.join(',')).join(' ');
  const grid = [];
  for (let i = 0; i <= fw; i++) grid.push([pt(i, 0), pt(i, fh)]);
  for (let j = 0; j <= fh; j++) grid.push([pt(0, j), pt(fw, j)]);
  const svg = (front) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${PW}" height="${PH}">${front ? `
    ${grid.map(([a, b]) => `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="cyan" stroke-width="1" opacity="0.6"/>`).join('')}
    <polygon points="${poly}" fill="none" stroke="cyan" stroke-width="1.5"/>
    <circle cx="${ax}" cy="${ay}" r="3" fill="yellow"/>` : `<polygon points="${poly}" fill="rgba(80,80,80,0.5)"/>`}</svg>`);
  const panels = [];
  for (const bg of [{ r: 18, g: 16, b: 34 }, { r: 214, g: 208, b: 196 }]) {
    panels.push(await sharp({ create: { width: PW, height: PH, channels: 4, background: { ...bg, alpha: 1 } } })
      .composite([{ input: svg(false) }, { input: first, left: pad, top: pad }, { input: svg(true) }]).png().toBuffer());
  }
  await sharp({ create: { width: PW * 2, height: PH, channels: 4, background: '#000' } })
    .composite([{ input: panels[0], left: 0, top: 0 }, { input: panels[1], left: PW, top: 0 }]).png().toFile(join(PREVIEW, `${entry.key}.png`));
}

/** Bodenkacheln als 8×8-Feld zusammengesetzt (prüft Nähte und Wiederholung). */
async function previewGround(entry, rgba, stripW) {
  mkdirSync(PREVIEW, { recursive: true });
  const N = 8, cw = 64, chh = 32; // Anzeige 1×
  const PW = N * cw + 64, PH = N * chh + 64;
  const comps = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const f = (y % GRID) * GRID + (x % GRID);
    const tile = await sharp(rgba, { raw: { width: stripW, height: entry.h, channels: 4 } })
      .extract({ left: f * entry.w, top: 0, width: entry.w, height: entry.h }).resize(Math.round(entry.w / 2), Math.round(entry.h / 2)).png().toBuffer();
    comps.push({ input: tile, left: Math.round(PW / 2 + (x - y) * 32 - entry.w / 4), top: Math.round(32 + (x + y) * 16 + 16 - entry.h / 4) });
  }
  await sharp({ create: { width: PW, height: PH, channels: 4, background: '#000' } }).composite(comps).png().toFile(join(PREVIEW, `${entry.key}.png`));
}

/* ------------------------------------------------------------------ Ablauf */

const wantPreview = process.argv.includes('--preview');
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',');
mkdirSync(OUT, { recursive: true });
const manifestPath = join(OUT, 'manifest.json');
const previous = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')).sprites : [];
const entries = new Map(previous.map((e) => [e.key, e]));
const order = [...config.sprites.map((d) => d.key), ...config.ground.map((d) => d.key)];

for (const def of config.sprites) {
  if (only && !only.includes(def.key)) continue;
  const { entry, rgba, stripW } = await buildProp(def);
  entries.set(def.key, entry);
  if (wantPreview) await preview(entry, rgba, stripW);
  console.log(`prop   ${def.key.padEnd(16)} ${entry.w}×${entry.h}${entry.frames ? ` ×${entry.frames}` : ''}  anker ${entry.anchorX}/${entry.anchorY}`);
}
for (const def of config.ground) {
  if (only && !only.includes(def.key)) continue;
  const { entry, rgba, stripW } = await buildGround(def);
  entries.set(def.key, entry);
  if (wantPreview) await previewGround(entry, rgba, stripW);
  console.log(`boden  ${def.key.padEnd(16)} ${entry.w}×${entry.h} ×${entry.frames}`);
}

// Nur konfigurierte Einträge behalten; verwaiste Dateien löschen.
const sprites = order.filter((k) => entries.has(k)).map((k) => entries.get(k));
const keep = new Set(['manifest.json', ...sprites.map((s) => s.file)]);
for (const f of readdirSync(OUT)) if (!keep.has(f)) rmSync(join(OUT, f));
writeFileSync(manifestPath, JSON.stringify({ version: 1, generatedBy: 'tools/assets/build-world-sprites.mjs', sprites }, null, 1) + '\n');
console.log(`geschrieben: client/public/world/manifest.json (${sprites.length} Einträge)`);
