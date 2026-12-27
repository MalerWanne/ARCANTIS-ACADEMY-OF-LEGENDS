// Kampf-Pipeline (M3-C Task 14): Rohbilder des Gate-Sets → client/public/battle/** (WebP) + manifest.json und die
// Teilegeometrie der Rigs (client/src/battle/battleArt.json: Rig-Teile für enemyManifest.ts / summonManifest.ts, Kartenliste für SpellCard).
//
// Hintergrund:  auf höchstens maxW verkleinern, WebP (deckend).
// Vordergrund:  Magenta freistellen wie die Welt-Pipeline (lib/keying.mjs: Toleranz-Key, Despill, Inseln, weiche Kante),
//               volles Bildformat behalten (deckungsgleich mit dem Hintergrund skaliert).
// Rigs:         freistellen, dann jedes deckende Pixel per Polygon (Prioritätsreihenfolge) genau einem Teil zuordnen.
//               Teile mit kleinerem z (liegen unten) bekommen zusätzlich die Pixel höherer Teile im Abstand ≤ underlap
//               mit weichem Auslauf (voll deckend bis 40 % von underlap, dann smoothstep auf 0 – keine harte Kante)
//               („Unterlappung“, deckt Fugen beim Drehen); höhere Teile blenden an der Grenze zu tieferen über feather
//               Pixel weich ein. Danach je Teil zuschneiden, auf res Ausgabepixel je Rig-Einheit skalieren, WebP.
//               Gelenk (pivot) und Lage (at, relativ zum Elternteil bzw. Fußpunkt) in Rig-Einheiten → battleArt.json.
//               fill (je Teil, Polygone): verdeckte Fläche unter frei drehbaren Teilen mit Umgebungsfarbe übermalen.
// Karten:       auf cardSize² verkleinern, WebP (deckend) → cards/<spellKey>.webp.
// Effekte:      schwarzer Grund → Alpha: a = max(R, G, B), Farbe = RGB / a (entmultipliert). Mit ADD-Mischung ergibt
//               das exakt das Original auf Schwarz, mit NORMAL-Mischung einen freigestellten Effekt; danach zuschneiden.
//
// Aufruf: node tools/assets/battle/build-battle-assets.mjs [--raw=<ordner>] [--series-raw=<ordner>] [--preview=<ordner>]
//         Standard-Rohordner: .superpowers/gate-assets/raw/ (Gate-Set, Task 14) und für Einträge mit "raw": "series"
//         .superpowers/series-assets/raw/ (Serienproduktion Teil D, ab Task 18) – beide gitignored, Figma-Exporte.
import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync, statSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { KEY, bbox, chromaKey, clamp, despill, dropIslands, readRgba, softenEdges } from '../lib/keying.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const RAW = arg('raw') ?? join(ROOT, '.superpowers', 'gate-assets', 'raw');
const SERIES_RAW = arg('series-raw') ?? join(ROOT, '.superpowers', 'series-assets', 'raw');
const PREVIEW = arg('preview');
/** Rohbild eines Eintrags: Gate-Ordner, mit "raw": "series" der Ordner der Serienproduktion. */
const rawFile = (def) => join(def.raw === 'series' ? SERIES_RAW : RAW, def.src);
const OUT = join(ROOT, 'client', 'public', 'battle');
const CUTOUTS = join(ROOT, 'client', 'src', 'battle', 'battleArt.json');
const config = JSON.parse(readFileSync(join(HERE, 'battle.config.json'), 'utf8'));
const r2 = (v) => Math.round(v * 100) / 100;
const r4 = (v) => Math.round(v * 10000) / 10000;

const files = {};
const written = [];
function outFile(rel) {
  const p = join(OUT, rel);
  mkdirSync(dirname(p), { recursive: true });
  written.push(p);
  return p;
}

/** Freistellen wie die Welt-Pipeline; liefert Bild (RGB entmischt) und Alpha 0..1. */
async function keyed(def) {
  const img = await readRgba(rawFile(def));
  if (def.warmHalo) img.raw = Uint8Array.from(img.data);
  const alpha = chromaKey(img, def.keyTol ?? [60, 120], def.despill);
  if (def.protect) protect(img, alpha, def.protect);
  if (def.openKey) openKey(img, alpha, def.openKey, def.keyTol ?? [60, 120]);
  dropIslands(alpha, img.w, img.h, def.minIsland ?? 60);
  const soft = softenEdges(alpha, img.w, img.h);
  despill(img, soft);
  // true: ganzes Bild; Liste von Polygonen: nur dort (Lichthöfe um Flammen, ohne violette Kristalle anzutasten).
  if (def.unmixPink) unmixPink(img, soft, Array.isArray(def.unmixPink) ? def.unmixPink : null);
  if (def.warmHalo) warmHalo(img, soft, def.warmHalo, def.haloTint);
  for (const fix of def.demagenta ?? []) demagenta(img, soft, fix);
  return { img, alpha: soft };
}

/**
 * Geschützte Flächen (Polygone im Rohbild): magentanahe Motivteile, die über einen Lichthof mit dem Rand verbunden
 * sind und vom Rand-Key sonst ausgestanzt würden (violetter Kristall der Leselampe). Darin gilt die strenge Regel der
 * eingeschlossenen Taschen: nur fast reine Schlüsselfarbe (Abstand < 30) wird transparent, ab 60 deckend.
 */
function protect(img, alpha, polys) {
  const { data, w } = img;
  let n = 0;
  for (const poly of polys) {
    const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
    for (let y = Math.max(0, Math.min(...ys)); y <= Math.min(img.h - 1, Math.max(...ys)); y++) {
      for (let x = Math.max(0, Math.min(...xs)); x <= Math.min(w - 1, Math.max(...xs)); x++) {
        if (!inPoly(x + 0.5, y + 0.5, poly)) continue;
        const i = y * w + x;
        const d = Math.hypot(data[i * 4] - KEY[0], data[i * 4 + 1] - KEY[1], data[i * 4 + 2] - KEY[2]);
        const a = clamp((d - 30) / 30, 0, 1);
        if (a > alpha[i]) { alpha[i] = a; n++; }
      }
    }
  }
  console.log(`schutz  ${n} Pixel zurückgeholt`);
}

/**
 * Offene Taschen (Polygone im Rohbild): Zwischen Blättern eingeschlossene Magenta-Flächen, die der Generator mit
 * dunklerem oder aufgehelltem Magenta schattiert hat – die strenge Taschenregel ließe sie als violetten Fleck stehen.
 * Darin gilt die weiche Toleranz des randverbundenen Hintergrunds, zusätzlich blendet ein starker Magentastich
 * (min(R, B) − G > 60, bis 120 ganz) aus.
 */
function openKey(img, alpha, polys, [lo, hi]) {
  const { data, w } = img;
  let n = 0;
  for (const poly of polys) {
    const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
    for (let y = Math.max(0, Math.min(...ys)); y <= Math.min(img.h - 1, Math.max(...ys)); y++) {
      for (let x = Math.max(0, Math.min(...xs)); x <= Math.min(w - 1, Math.max(...xs)); x++) {
        if (!inPoly(x + 0.5, y + 0.5, poly)) continue;
        const i = y * w + x;
        const d = Math.hypot(data[i * 4] - KEY[0], data[i * 4 + 1] - KEY[1], data[i * 4 + 2] - KEY[2]);
        // Aufgehelltes Magenta (Lila, d > hi) fängt der Magentastich: min(R, B) − G über 60 blendet aus.
        const m = Math.min(data[i * 4], data[i * 4 + 2]) - data[i * 4 + 1];
        const a = Math.min(clamp((d - lo) / (hi - lo), 0, 1), clamp(1 - (m - 60) / 60, 0, 1));
        if (a < alpha[i]) { alpha[i] = a; n++; }
      }
    }
  }
  console.log(`taschen ${n} Pixel ausgestanzt`);
}

/**
 * Warmer Lichthof (Kerzen-/Laternenschein auf Magenta gemalt): Der Generator mischt den warmen Schein (Grün hoch) mit
 * der Schlüsselfarbe (Grün ≈ 0) – Despill nach Abstand lässt dann einen rosa Saum. In den angegebenen Polygonen wird
 * jeder nicht ganz deckende oder deutlich magentastichige Pixel (min(R, B) − G > 40) über den Grünkanal entmischt: Anteil a = (G − 2) / (205 − 2) (205 = Grün des Scheins),
 * Farbe = (Roh − (1 − a) · Schlüssel) / a, Alpha = min(Alpha, a). Flamme und Holz (kein Magentastich) bleiben unberührt.
 */
function warmHalo(img, alpha, polys, tint) {
  const { data, w } = img;
  const raw = img.raw;
  const warm = tint ? [1, 3, 5].map((k) => parseInt(tint.slice(k, k + 2), 16)) : null;
  let n = 0;
  for (const poly of polys) {
    const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
    for (let y = Math.max(0, Math.min(...ys)); y <= Math.min(img.h - 1, Math.max(...ys)); y++) {
      for (let x = Math.max(0, Math.min(...xs)); x <= Math.min(w - 1, Math.max(...xs)); x++) {
        const i = y * w + x;
        if (alpha[i] <= 0 || !inPoly(x + 0.5, y + 0.5, poly)) continue;
        const r = raw[i * 4], g = raw[i * 4 + 1], b = raw[i * 4 + 2];
        if (alpha[i] >= 1 && Math.min(r, b) - g <= 40) continue;
        const a = clamp((g - KEY[1]) / (205 - KEY[1]), 0, 1);
        if (a < 0.04) { alpha[i] = 0; n++; continue; }
        data[i * 4] = clamp(Math.round((r - (1 - a) * KEY[0]) / a), 0, 255);
        data[i * 4 + 1] = clamp(Math.round((g - (1 - a) * KEY[1]) / a), 0, 255);
        data[i * 4 + 2] = clamp(Math.round((b - (1 - a) * KEY[2]) / a), 0, 255);
        alpha[i] = Math.min(alpha[i], a);
        // haloTint: ein weißlicher Schein (entmischt grau, wirkt als fahler Fleck) bekommt die Farbe des Kerzenlichts
        // in seiner Helligkeit – nur entmischte, fast unbunte Pixel.
        if (warm) {
          const c = [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]];
          if (Math.max(...c) - Math.min(...c) < 60) {
            const l = Math.max(...c) / 255;
            for (let k = 0; k < 3; k++) data[i * 4 + k] = Math.round(warm[k] * l);
            alpha[i] *= 0.6; // ein Schein, kein Fleck: halb so deckend auslaufen lassen
          }
        }
        n++;
      }
    }
  }
  console.log(`schein ${n} Pixel entmischt`);
}

/**
 * Durchscheinende Flammenhaut: Der Generator hat Magenta durch halbtransparente Flügelpartien gemalt (helles Rosa im
 * Inneren, vom Rand-Key nicht erreicht). Helle Pixel mit Magenta-Stich (Rot und Blau hoch, Grün tiefer) werden als
 * Mischung aus Schlüsselfarbe und hellem Flammenton gelesen: Anteil t = (min(R, B) − G) / 250, Alpha × (1 − t),
 * Farbe entmischt. Dunkle Violett-Schuppen (R < 180) und Orange (B niedrig) bleiben unberührt.
 */
function unmixPink(img, alpha, regions = null) {
  const { data, w, h } = img;
  let n = 0;
  for (let i = 0; i < w * h; i++) {
    if (alpha[i] <= 0) continue;
    if (regions && !regions.some((poly) => inPoly((i % w) + 0.5, Math.floor(i / w) + 0.5, poly))) continue;
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    const spill = Math.min(r, b) - g;
    if (r < 180 || b < 140 || spill < 25) continue;
    const t = Math.min(0.85, spill / 250);
    data[i * 4] = clamp(Math.round((r - t * KEY[0]) / (1 - t)), 0, 255);
    data[i * 4 + 1] = clamp(Math.round((g - t * KEY[1]) / (1 - t)), 0, 255);
    data[i * 4 + 2] = clamp(Math.round((b - t * KEY[2]) / (1 - t)), 0, 255);
    alpha[i] *= 1 - t;
    n++;
  }
  console.log(`rosa   ${n} Pixel entmischt`);
}

/**
 * Magentastich im Motiv (Ruling 13: Farbkorrektur statt Neuerzeugung), nur in den angegebenen Polygonen:
 * mode "neutral" – dünne Zweige und Blattränder, durch die der Generator Magenta gemischt hat (Holz ist rot > grün > blau):
 * bei Magentastich (min(R, B) − G > 12) wird Blau auf 0,9 × Grün gesenkt, Rot um die Hälfte des entfernten Blaus, und
 * der Stich gilt als durchscheinender Schlüssel: Alpha × (1 − 0,5 · Stich/255). Lila wird Braun; Grün bleibt unberührt.
 * mode "violet" – violetter Rauch auf Magenta (Schattenhand): Rot wird auf höchstens 0,6 × Blau gesenkt (Magenta →
 * Violett der Palette), und der entfernte Rotanteil gilt als durchscheinender Schlüssel: Alpha × (1 − 0,6 · ΔR/255).
 */
function demagenta(img, alpha, { mode, regions }) {
  const { data, w, h } = img;
  let n = 0;
  for (let i = 0; i < w * h; i++) {
    if (alpha[i] <= 0) continue;
    if (!regions.some((poly) => inPoly((i % w) + 0.5, Math.floor(i / w) + 0.5, poly))) continue;
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    if (mode === 'neutral') {
      const spill = Math.min(r, b) - g;
      if (spill <= 12 || b <= g) continue;
      const nb = Math.round(g * 0.9);
      data[i * 4] = Math.max(0, Math.round(r - (b - nb) * 0.5)); data[i * 4 + 2] = nb;
      alpha[i] *= 1 - (0.5 * spill) / 255;
    } else {
      const max = Math.round(b * 0.6);
      if (r <= max) continue;
      data[i * 4] = max;
      alpha[i] *= 1 - (0.6 * (r - max)) / 255;
    }
    n++;
  }
  console.log(`magenta ${n} Pixel korrigiert (${mode})`);
}

/* ------------------------------------------------------------------ Hintergrund, Vordergrund */

async function buildBackdrop(def) {
  const meta = await sharp(rawFile(def)).metadata();
  const w = Math.min(def.maxW ?? 1920, meta.width);
  await sharp(rawFile(def)).resize(w).removeAlpha().webp({ quality: def.quality ?? 80, effort: 6 }).toFile(outFile(def.out));
  files[def.key] = def.out;
}

/**
 * Farbe in die transparente Fläche ausdehnen (bleed): WebP speichert Farbe mit halber Auflösung (4:2:0), sonst färbt
 * das unsichtbare Magenta/Grün der freigestellten Fläche die Kantenpixel (Saum). Transparente Pixel übernehmen in
 * `steps` Durchgängen den Mittelwert ihrer sichtbaren Nachbarn; Kanten mit Alpha < 0,35 oder Grünstich bekommen die
 * Farbe ihres deckendsten Nachbarn (die Entmischung nach Abstand verfälscht dort die Farbe am stärksten).
 */
function bleed(img, alpha, steps = 6) {
  const { data, w, h } = img;
  const weak = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (alpha[i] <= 0 || alpha[i] >= 1) continue;
    // Schwache Kante oder Grünstich aus dem Entmischen (die Paletten der Arenen haben an Kanten kein reines Grün).
    const green = data[i * 4 + 1] - Math.max(data[i * 4], data[i * 4 + 2]) > 40;
    if (alpha[i] >= 0.35 && !green) continue;
    let best = -1, ba = alpha[i];
    for (const q of [i - 1, i + 1, i - w, i + w, i - w - 1, i - w + 1, i + w - 1, i + w + 1]) if (alpha[q] > ba) { ba = alpha[q]; best = q; }
    if (best >= 0 && ba >= 0.5) { weak[i] = 1; for (let c = 0; c < 3; c++) data[i * 4 + c] = data[best * 4 + c]; }
  }
  let known = Uint8Array.from(alpha, (a) => (a > 0 ? 1 : 0));
  for (let s = 0; s < steps; s++) {
    const next = Uint8Array.from(known);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (known[i]) continue;
      let n = 0, r = 0, g = 0, b = 0;
      for (const q of [i - 1, i + 1, i - w, i + w]) if (known[q]) { n++; r += data[q * 4]; g += data[q * 4 + 1]; b += data[q * 4 + 2]; }
      if (n) { data[i * 4] = r / n; data[i * 4 + 1] = g / n; data[i * 4 + 2] = b / n; next[i] = 1; }
    }
    known = next;
  }
  let n = 0;
  for (let i = 0; i < w * h; i++) n += weak[i];
  console.log(`saum   ${n} schwache Kantenpixel umgefärbt, ${steps} px Farbe ausgedehnt`);
}

async function buildOverlay(def) {
  const { img, alpha } = await keyed(def);
  if (def.bleed) bleed(img, alpha);
  for (let i = 0; i < img.w * img.h; i++) img.data[i * 4 + 3] = Math.round(alpha[i] * 255);
  await sharp(img.data, { raw: { width: img.w, height: img.h, channels: 4 } })
    .webp({ quality: def.quality ?? 82, alphaQuality: 90, effort: 6 }).toFile(outFile(def.out));
  files[def.key] = def.out;
  if (PREVIEW) await onChecker(img.data, img.w, img.h, join(PREVIEW, `${def.key.replace(/:/g, '_')}.png`));
}

/* ------------------------------------------------------------------ Rigs */

function inPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Chamfer-Abstand (3-4, ≈ Pixel) jedes Pixels zur nächsten Zelle mit seed[i] = 1. */
function distance(seed, w, h) {
  const INF = 1e9, d = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) d[i] = seed[i] ? 0 : INF;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    let v = d[i];
    if (x > 0) v = Math.min(v, d[i - 1] + 3);
    if (y > 0) {
      v = Math.min(v, d[i - w] + 3);
      if (x > 0) v = Math.min(v, d[i - w - 1] + 4);
      if (x < w - 1) v = Math.min(v, d[i - w + 1] + 4);
    }
    d[i] = v;
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    let v = d[i];
    if (x < w - 1) v = Math.min(v, d[i + 1] + 3);
    if (y < h - 1) {
      v = Math.min(v, d[i + w] + 3);
      if (x < w - 1) v = Math.min(v, d[i + w + 1] + 4);
      if (x > 0) v = Math.min(v, d[i + w - 1] + 4);
    }
    d[i] = v;
  }
  for (let i = 0; i < w * h; i++) d[i] /= 3;
  return d;
}

async function buildRig(def) {
  const { img, alpha } = await keyed(def);
  const { w, h } = img;
  const parts = def.parts;
  // Besitzer je deckendem Pixel.
  const owner = new Int8Array(w * h).fill(-1);
  const restIdx = parts.findIndex((p) => p.rest);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (alpha[i] <= 0) continue;
    let o = restIdx;
    for (let k = 0; k < parts.length; k++) if (parts[k].poly && inPoly(x + 0.5, y + 0.5, parts[k].poly)) { o = k; break; }
    owner[i] = o;
  }
  const geometry = {};
  const seams = new Set();
  const pieces = [];
  const k = def.res * def.unitsPerPx; // Ausgabepixel je Rohpixel
  for (let pi = 0; pi < parts.length; pi++) {
    const part = parts[pi];
    const own = new Uint8Array(w * h), lower = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      // Freie Teile (free: schwebend, nur punktuell berührend) bekommen und geben weder Unterlappung noch weiche Kante.
      if (owner[i] === pi) own[i] = 1;
      else if (owner[i] >= 0 && !part.free && !parts[owner[i]].free && parts[owner[i]].z < part.z) lower[i] = 1;
    }
    const dOwn = distance(own, w, h), dLower = distance(lower, w, h);
    const a = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      if (owner[i] < 0) continue;
      if (owner[i] === pi) {
        const t = clamp(dLower[i] / def.feather, 0, 1);
        a[i] = alpha[i] * t * t * (3 - 2 * t);
      } else if (!part.free && !parts[owner[i]].free && parts[owner[i]].z > part.z && dOwn[i] <= def.underlap) {
        // Unterlappung mit weichem Auslauf: deckend, solange das obere Teil an der Naht noch einblendet
        // (feather < 40 % underlap), danach weich auf 0 – ragt sie beim Drehen hervor, endet sie nicht als harte Kante.
        const full = def.underlap * 0.4;
        const u = clamp((dOwn[i] - full) / (def.underlap - full), 0, 1);
        a[i] = alpha[i] * (1 - u * u * (3 - 2 * u));
      }
      // Naht: ein fremdes Teil berührt dieses (≤ 3 px) – Paar für die Winkelprüfung (battleArt.json seams).
      if (owner[i] !== pi && !part.free && !parts[owner[i]].free && dOwn[i] <= 3) seams.add([part.id, parts[owner[i]].id].sort().join('|'));
    }
    // fill: Flächen, die ein frei bewegliches Teil darüber verdeckt (Zeiger auf dem Zifferblatt), bekommt dieses Teil
    // deckend mit der Farbe seiner Umgebung (Diffusion) – sonst zeigte es beim Drehen des oberen Teils dessen gemalte
    // Kopie bzw. ein Loch. Kostenfreie Pipeline-Nachbearbeitung (Ruling 13), keine Neuerzeugung.
    const src = part.fill ? inpaint(img, alpha, owner, pi, part.fill, a) : img.data;
    const box = bbox(a, w, h);
    const pad = 2;
    const x0 = Math.max(0, box.x0 - pad), y0 = Math.max(0, box.y0 - pad);
    const cw = Math.min(w, box.x1 + pad + 1) - x0, ch = Math.min(h, box.y1 + pad + 1) - y0;
    const rgba = Buffer.alloc(cw * ch * 4);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const s = (y + y0) * w + (x + x0), o = (y * cw + x) * 4;
      rgba[o] = src[s * 4]; rgba[o + 1] = src[s * 4 + 1]; rgba[o + 2] = src[s * 4 + 2];
      rgba[o + 3] = Math.round(a[s] * 255);
    }
    const ow = Math.max(1, Math.round(cw * k)), oh = Math.max(1, Math.round(ch * k));
    const out = await sharp(rgba, { raw: { width: cw, height: ch, channels: 4 } }).resize(ow, oh, { kernel: 'lanczos3' }).raw().toBuffer();
    const rel = `${def.dir}/${part.id}.webp`;
    await sharp(out, { raw: { width: ow, height: oh, channels: 4 } }).webp({ quality: 82, alphaQuality: 90, effort: 6 }).toFile(outFile(rel));
    files[`${def.keyPrefix}${part.id}`] = rel;
    const [px, py] = part.pivot;
    const ref = part.parent ? parts.find((p) => p.id === part.parent).pivot : def.foot;
    geometry[part.id] = {
      pivot: [r4((px - x0) / cw), r4((py - y0) / ch)],
      size: [r2(cw * def.unitsPerPx), r2(ch * def.unitsPerPx)],
      at: [r2((px - ref[0]) * def.unitsPerPx), r2((py - ref[1]) * def.unitsPerPx)],
    };
    pieces.push({ id: part.id, z: part.z, x0, y0, cw, ch, rgba, out, ow, oh, pivot: [px, py] });
    console.log(`teil   ${(def.name + ':' + part.id).padEnd(32)} ${ow}×${oh}`);
  }
  if (PREVIEW) await rigSheet(def, pieces, w, h);
  return { parts: geometry, seams: [...seams].sort().map((s) => s.split('|')) };
}

/**
 * Übermalt die Polygone `polys` im Bild eines Teils mit seiner Umgebungsfarbe: Pixel darin, die das Teil selbst nicht
 * sauber besitzt, werden deckend (Alpha des Motivs) und übernehmen in Durchgängen den Mittelwert ihrer schon bekannten
 * Nachbarn (bekannt = eigene Pixel außerhalb der Polygone). Setzt `a` dort auf die Deckkraft des Motivs; liefert eine
 * Kopie der Bilddaten mit den gefüllten Farben.
 */
function inpaint(img, alpha, owner, pi, polys, a) {
  const { w, h } = img;
  const data = Uint8Array.from(img.data);
  const mask = new Uint8Array(w * h);
  let n = 0;
  for (const poly of polys) {
    const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
    for (let y = Math.max(0, Math.min(...ys)); y <= Math.min(h - 1, Math.max(...ys)); y++) {
      for (let x = Math.max(0, Math.min(...xs)); x <= Math.min(w - 1, Math.max(...xs)); x++) {
        const i = y * w + x;
        if (alpha[i] > 0 && !mask[i] && inPoly(x + 0.5, y + 0.5, poly)) { mask[i] = 1; n++; }
      }
    }
  }
  let known = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) known[i] = owner[i] === pi && !mask[i] ? 1 : 0;
  let left = n;
  for (let step = 0; step < 80 && left > 0; step++) {
    const next = Uint8Array.from(known);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!mask[i] || known[i]) continue;
      let k = 0, r = 0, g = 0, b = 0;
      for (const q of [i - 1, i + 1, i - w, i + w, i - w - 1, i - w + 1, i + w - 1, i + w + 1]) if (known[q]) { k++; r += data[q * 4]; g += data[q * 4 + 1]; b += data[q * 4 + 2]; }
      if (k) { data[i * 4] = r / k; data[i * 4 + 1] = g / k; data[i * 4 + 2] = b / k; next[i] = 1; left--; }
    }
    known = next;
  }
  for (let i = 0; i < w * h; i++) if (mask[i] && known[i]) a[i] = alpha[i];
  console.log(`füllen ${n} Pixel übermalt`);
  return data;
}

/* ------------------------------------------------------------------ Karten, Effekte */

async function buildCard(def) {
  const rel = `cards/${def.spell}.webp`;
  const s = config.cardSize ?? 512;
  await sharp(rawFile(def)).resize(s, s, { kernel: 'lanczos3' }).removeAlpha().webp({ quality: 80, effort: 6 }).toFile(outFile(rel));
  return rel;
}

async function buildFx(def) {
  const img = await readRgba(rawFile(def));
  const { data, w, h } = img;
  const alpha = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    const m = Math.max(r, g, b);
    // Rauschen des Schwarzgrunds (≤ 6) zählt nicht.
    const av = m <= 6 ? 0 : m / 255;
    alpha[i] = av;
    if (av > 0) { data[i * 4] = clamp(Math.round(r / av), 0, 255); data[i * 4 + 1] = clamp(Math.round(g / av), 0, 255); data[i * 4 + 2] = clamp(Math.round(b / av), 0, 255); }
    data[i * 4 + 3] = Math.round(av * 255);
  }
  const box = bbox(alpha, w, h);
  const pad = 4;
  const x0 = Math.max(0, box.x0 - pad), y0 = Math.max(0, box.y0 - pad);
  const cw = Math.min(w, box.x1 + pad + 1) - x0, ch = Math.min(h, box.y1 + pad + 1) - y0;
  const scale = Math.min(1, def.maxDim / Math.max(cw, ch));
  await sharp(data, { raw: { width: w, height: h, channels: 4 } }).extract({ left: x0, top: y0, width: cw, height: ch })
    .resize(Math.round(cw * scale), Math.round(ch * scale), { kernel: 'lanczos3' })
    .webp({ quality: 82, alphaQuality: 90, effort: 6 }).toFile(outFile(def.out));
  files[def.key] = def.out;
}

/* ------------------------------------------------------------------ Prüfbilder */

async function onChecker(rgba, w, h, file) {
  mkdirSync(dirname(file), { recursive: true });
  const tile = 16;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><pattern id="c" width="${tile * 2}" height="${tile * 2}" patternUnits="userSpaceOnUse"><rect width="${tile * 2}" height="${tile * 2}" fill="#1b1630"/><rect width="${tile}" height="${tile}" fill="#3a3550"/><rect x="${tile}" y="${tile}" width="${tile}" height="${tile}" fill="#3a3550"/></pattern></defs><rect width="100%" height="100%" fill="url(#c)"/></svg>`;
  const top = await sharp(rgba, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
  await sharp(Buffer.from(svg)).composite([{ input: top }]).png().toFile(file);
}

/**
 * Kontaktbogen eines Rigs: links zusammengesetzt (Teile in z-Reihenfolge, wie im Spiel), daneben zusammengesetzt mit
 * je Teil leicht gedrehten Gelenken (zeigt Fugen), darunter jedes Teil einzeln mit Gelenk (gelb) auf hellem und dunklem
 * Grund (zeigt Magenta-Säume).
 */
async function rigSheet(def, pieces, w, h) {
  mkdirSync(PREVIEW, { recursive: true });
  const sorted = [...pieces].sort((a, b) => a.z - b.z);
  const scale = 0.5;
  const W = Math.round(w * scale), H = Math.round(h * scale);
  const panel = async (bg, rotate) => {
    const comps = [];
    for (const p of sorted) {
      let buf = sharp(p.rgba, { raw: { width: p.cw, height: p.ch, channels: 4 } }).resize(Math.round(p.cw * scale), Math.round(p.ch * scale));
      let left = Math.round(p.x0 * scale), top = Math.round(p.y0 * scale);
      if (rotate && def.parts.find((q) => q.id === p.id).parent) {
        // Drehung um das Gelenk: Bild auf doppelte Größe um das Gelenk zentrieren, drehen, zurücksetzen.
        const angle = 8;
        const pw = Math.round(p.cw * scale), ph = Math.round(p.ch * scale);
        const gx = (p.pivot[0] - p.x0) * scale, gy = (p.pivot[1] - p.y0) * scale;
        const R = Math.ceil(Math.hypot(Math.max(gx, pw - gx), Math.max(gy, ph - gy)));
        const canvas = sharp({ create: { width: 2 * R, height: 2 * R, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
          .composite([{ input: await buf.png().toBuffer(), left: Math.round(R - gx), top: Math.round(R - gy) }]);
        const rot = await sharp(await canvas.png().toBuffer()).rotate(angle, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
        const m = await sharp(rot).metadata();
        buf = sharp(rot);
        left = Math.round(p.pivot[0] * scale - m.width / 2); top = Math.round(p.pivot[1] * scale - m.height / 2);
      }
      // Auf die Tafel beschneiden (gedrehte Teile können über den Rand ragen).
      const png = await buf.png().toBuffer();
      const m = await sharp(png).metadata();
      const cl = Math.max(0, -left), ct = Math.max(0, -top);
      const cw = Math.min(m.width - cl, W - Math.max(0, left)), ch = Math.min(m.height - ct, H - Math.max(0, top));
      if (cw <= 0 || ch <= 0) continue;
      comps.push({ input: await sharp(png).extract({ left: cl, top: ct, width: cw, height: ch }).png().toBuffer(), left: Math.max(0, left), top: Math.max(0, top) });
    }
    return sharp({ create: { width: W, height: H, channels: 4, background: bg } }).composite(comps).png().toBuffer();
  };
  const dark = { r: 22, g: 18, b: 40, alpha: 1 }, light = { r: 214, g: 208, b: 196, alpha: 1 };
  const rows = [[await panel(dark, false), await panel(dark, true)]];
  const cell = 260;
  const singles = [];
  for (const p of pieces) {
    for (const bg of [dark, light]) {
      const s = Math.min((cell - 20) / p.ow, (cell - 20) / p.oh, 1);
      const iw = Math.max(1, Math.round(p.ow * s)), ih = Math.max(1, Math.round(p.oh * s));
      const img = await sharp(p.out, { raw: { width: p.ow, height: p.oh, channels: 4 } }).resize(iw, ih).png().toBuffer();
      const gx = 10 + ((p.pivot[0] - p.x0) / p.cw) * iw, gy = 10 + ((p.pivot[1] - p.y0) / p.ch) * ih;
      const mark = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${cell}" height="${cell}"><circle cx="${gx}" cy="${gy}" r="4" fill="yellow" stroke="black"/><text x="6" y="${cell - 6}" font-size="14" fill="${bg === dark ? '#fff' : '#000'}">${p.id} ${p.ow}×${p.oh}</text></svg>`);
      singles.push(await sharp({ create: { width: cell, height: cell, channels: 4, background: bg } }).composite([{ input: img, left: 10, top: 10 }, { input: mark }]).png().toBuffer());
    }
  }
  const perRow = Math.max(1, Math.floor((W * 2) / cell));
  const sRows = Math.ceil(singles.length / perRow);
  const SW = W * 2, SH = H + sRows * cell;
  const comps = [{ input: rows[0][0], left: 0, top: 0 }, { input: rows[0][1], left: W, top: 0 }];
  singles.forEach((s, i) => comps.push({ input: s, left: (i % perRow) * cell, top: H + Math.floor(i / perRow) * cell }));
  await sharp({ create: { width: SW, height: SH, channels: 4, background: '#000' } }).composite(comps).png().toFile(join(PREVIEW, `rig_${def.name}.png`));
}

/* ------------------------------------------------------------------ Ablauf */

if (!existsSync(RAW)) { console.error(`Rohordner fehlt: ${RAW}`); process.exit(2); }
// Alte Ausgabe (außer manifest.json) entfernen, damit verwaiste Dateien nicht liegen bleiben.
for (const d of readdirSync(OUT, { withFileTypes: true })) if (d.isDirectory()) rmSync(join(OUT, d.name), { recursive: true });
for (const def of config.backdrops) await buildBackdrop(def);
for (const def of config.overlays) await buildOverlay(def);
const cutouts = {};
for (const def of config.rigs) cutouts[def.name] = await buildRig(def);
const cards = [];
for (const def of config.cards) { await buildCard(def); cards.push(def.spell); }
for (const def of config.fx) await buildFx(def);

const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(join(OUT, 'manifest.json'), JSON.stringify({ version: 1, generatedBy: 'tools/assets/battle/build-battle-assets.mjs', files: sorted }, null, 1) + '\n');
// Zahlenpaare einzeilig (lesbare Diffs).
const art = JSON.stringify({ generatedBy: 'tools/assets/battle/build-battle-assets.mjs', rigs: cutouts, cards }, null, 1)
  .replace(/\[\s*(-?[\d.]+),\s*(-?[\d.]+)\s*\]/g, '[$1, $2]')
  .replace(/\[\s*("\w+"),\s*("\w+")\s*\]/g, '[$1, $2]');
writeFileSync(CUTOUTS, art + '\n');

let total = 0;
for (const p of written) { const s = statSync(p).size; total += s; console.log(`${String(s).padStart(8)}  ${relative(ROOT, p)}`); }
console.log(`${String(total).padStart(8)}  gesamt (${written.length} Dateien, ohne manifest.json)`);
