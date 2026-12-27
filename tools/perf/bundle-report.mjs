// Bundle-Bericht (M3-C Task 28): baut den Client mit Quellkarten in ein temporäres Verzeichnis (nie nach public/) und
// schlüsselt jeden JS-Chunk nach Herkunft auf (Phaser, React, Kampf client/src/battle, Welt client/src/game, Inhalte,
// übrige Client-Quellen). Dazu roh/gzip(-9)/brotli(-11) je Chunk und die Größe der statischen Ordner (battle/, art/, …).
//
//   node tools/perf/bundle-report.mjs [--keep <verzeichnis>]
//
// Ausgabe: JSON auf stdout. Die Herkunftsanteile sind minifizierte Bytes laut Quellkarte (Abschnitt bis zur nächsten
// Zuordnung); gzip/brotli je Herkunft sind nicht exakt bestimmbar und werden nicht ausgegeben.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, statSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync, brotliCompressSync, constants as zc } from 'node:zlib';
import { SourceMapConsumer } from 'source-map-js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const keepIdx = args.indexOf('--keep');
// --keep: Zielverzeichnis wird mit --emptyOutDir geleert – deshalb nur außerhalb des Repositorys (z. B. nie public/).
if (keepIdx >= 0 && (!args[keepIdx + 1] || args[keepIdx + 1].startsWith('--'))) { console.error('--keep braucht ein Verzeichnis'); process.exit(2); }
const out = keepIdx >= 0 ? resolve(args[keepIdx + 1]) : mkdtempSync(join(tmpdir(), 'arcantis-bundle-'));
if (out === root || out.startsWith(root + sep)) { console.error(`--keep ${out}: liegt im Repository und würde geleert – bitte ein Verzeichnis außerhalb wählen`); process.exit(2); }

execFileSync('npx', ['vite', 'build', '--config', 'client/vite.config.ts', '--outDir', out, '--emptyOutDir', '--sourcemap', '--logLevel', 'error'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });

const group = (src) => {
  const s = src.replace(/\\/g, '/');
  if (s.includes('node_modules/phaser')) return 'phaser';
  if (/node_modules\/(react|react-dom|scheduler)\//.test(s)) return 'react';
  if (s.includes('node_modules/')) return 'other-deps';
  if (s.includes('client/src/battle/')) return 'battle';
  if (s.includes('client/src/game/')) return 'world';
  if (/(^|\/)content\//.test(s) || s.includes('shared/data/')) return 'content-data';
  if (s.includes('client/src/audio/')) return 'audio-code';
  return 'client-other';
};

const sizes = (buf) => ({
  raw: buf.length,
  gzip: gzipSync(buf, { level: 9 }).length,
  brotli: brotliCompressSync(buf, { params: { [zc.BROTLI_PARAM_QUALITY]: 11, [zc.BROTLI_PARAM_SIZE_HINT]: buf.length } }).length,
});

const assets = join(out, 'assets');
const index = readFileSync(join(out, 'index.html'), 'utf8');
const chunks = [];
for (const f of readdirSync(assets).filter((n) => /\.(js|css)$/.test(n)).sort()) {
  const buf = readFileSync(join(assets, f));
  const entry = { file: f, initial: index.includes(`/assets/${f}`), ...sizes(buf) };
  const map = join(assets, `${f}.map`);
  if (f.endsWith('.js') && existsSync(map)) {
    const consumer = new SourceMapConsumer(JSON.parse(readFileSync(map, 'utf8')));
    const lines = buf.toString('utf8').split('\n');
    const byGroup = {};
    const byFile = {};
    let prev = null;
    const flush = (m, endCol) => {
      if (!m || !m.source) return;
      const len = Math.max(0, endCol - m.generatedColumn);
      const g = group(m.source);
      byGroup[g] = (byGroup[g] ?? 0) + len;
      if (g === 'battle') { const k = m.source.replace(/^.*client\/src\/battle\//, ''); byFile[k] = (byFile[k] ?? 0) + len; }
    };
    consumer.eachMapping((m) => {
      if (prev && prev.generatedLine === m.generatedLine) flush(prev, m.generatedColumn);
      else if (prev) flush(prev, (lines[prev.generatedLine - 1] ?? '').length);
      prev = m;
    });
    if (prev) flush(prev, (lines[prev.generatedLine - 1] ?? '').length);
    entry.originBytes = byGroup;
    entry.battleFilesTop = Object.entries(byFile).sort((a, b) => b[1] - a[1]).slice(0, 15);
  }
  chunks.push(entry);
}

const dirSize = (p) => statSync(p).isDirectory() ? readdirSync(p).reduce((a, n) => a + dirSize(join(p, n)), 0) : statSync(p).size;
const staticDirs = Object.fromEntries(readdirSync(out).filter((n) => n !== 'assets' && statSync(join(out, n)).isDirectory()).map((n) => [n, dirSize(join(out, n))]));
const battleSub = Object.fromEntries(readdirSync(join(out, 'battle')).filter((n) => statSync(join(out, 'battle', n)).isDirectory()).map((n) => [n, dirSize(join(out, 'battle', n))]));

console.log(JSON.stringify({ buildDir: relative(root, out).startsWith('..') ? out : relative(root, out), chunks, staticDirs, battleSub }, null, 1));
if (keepIdx < 0) rmSync(out, { recursive: true, force: true });
