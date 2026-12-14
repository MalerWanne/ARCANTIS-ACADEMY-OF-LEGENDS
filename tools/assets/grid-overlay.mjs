#!/usr/bin/env node
// Legt ein 2:1-Rautenraster (64x32-Kachel, auf das Objekt skaliert) über ein Prop-Bild.
// Aufruf: node tools/assets/grid-overlay.mjs <bild.png> [Kacheln-quer=4]
// Schreibt <name>-grid.png neben die Eingabe. Keine npm-Abhängigkeit: Pixelarbeit
// macht grid-overlay.py (Python 3 + Pillow).
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, basename, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [input, across = '4'] = process.argv.slice(2);
if (!input || !existsSync(input)) {
  console.error('Aufruf: node tools/assets/grid-overlay.mjs <bild.png> [kacheln-quer]');
  process.exit(2);
}
const ext = extname(input);
const out = join(dirname(input), `${basename(input, ext)}-grid.png`);
const helper = join(dirname(fileURLToPath(import.meta.url)), 'grid-overlay.py');
const r = spawnSync('python3', ['-I', helper, input, out, across], { stdio: 'inherit' });
process.exit(r.status ?? 1);
