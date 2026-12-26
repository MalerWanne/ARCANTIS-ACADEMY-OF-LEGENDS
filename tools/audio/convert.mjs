#!/usr/bin/env node
// Wandelt die geprüften ForgeGUI-Klänge für das Web: Lautheit per Zwei-Pass-loudnorm (Pass 1 misst, Pass 2 wendet
// die gemessenen Werte linear an), Ziel −16 LUFS (SFX) bzw. −18 LUFS (Musik), True Peak ≤ −1 dBTP (Zielwert
// −1,5 dBTP als Reserve für den verlustbehafteten Kodierer). Ausgabe je Klang `.ogg` (Opus) und `.m4a` (AAC, Safari).
// Nachbearbeitung: Stille am Anfang (alle) und am Ende (nur Musik) unter −50 dBFS wird abgeschnitten. Reicht der
// Spitzenabstand für eine lineare Anhebung nicht (leise Datei mit kurzen Spitzen), begrenzt vorher ein Limiter
// (alimiter, vierfach überabgetastet bei 192 kHz als Näherung an True Peak; −3 dBFS, bei Bedarf stufenweise bis
// −9 dBFS) die Spitzen. Überschreitet eine kodierte Datei −1 dBTP (Überschwinger des Kodierers), wird
// sie aus der Zwischenstufe mit der kleinsten ausreichenden Absenkung neu kodiert (Bisektion, 0,1 dB).
// Aufruf:
//   node tools/audio/convert.mjs <quellordner> [zielordner=client/public/audio] [--report bericht.json]
// Die Quelldateien liegen lokal (gitignored); ihre Speicher-URLs gehören nie ins Repository.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { auditFile } from './audit.mjs';

/** Quelle (Dateiname ohne .mp3) → Ziel (relativ zum Zielordner, ohne Endung), Art, ForgeGUI-Job-ID. */
export const MANIFEST = [
  { src: 'inferno-cast-a', out: 'sfx/inferno-cast', kind: 'sfx', job: 'c301ffb4-59cb-4ecd-97cc-c481fc8d4803', note: 'Variante a des Messauftrags (3 Varianten)' },
  { src: 'inferno-hit', out: 'sfx/inferno-hit', kind: 'sfx', job: '516ee9f9-04c9-44bc-b252-8324d4215a37' },
  { src: 'frost-cast', out: 'sfx/frost-cast', kind: 'sfx', job: '5552e24f-8c79-4f66-8f4b-25602e801de7' },
  { src: 'frost-hit', out: 'sfx/frost-hit', kind: 'sfx', job: 'a2c25c25-d1f8-4205-b246-28866d1d4351' },
  { src: 'probe-frost-eissplitter', out: 'sfx/frost-eissplitter-cast', kind: 'sfx', job: '5a73779b-2d11-4a9c-bde1-ae08e3e7c3b0' },
  { src: 'tempest-cast', out: 'sfx/tempest-cast', kind: 'sfx', job: '3a7f6ed5-6a4d-4172-b7b8-4590fffb8f51' },
  { src: 'tempest-hit', out: 'sfx/tempest-hit', kind: 'sfx', job: 'ba7175d6-698f-4578-ab15-042613d71d95' },
  { src: 'nature-cast', out: 'sfx/nature-cast', kind: 'sfx', job: 'b4dae15d-d6be-4c7f-8119-a5b952805c95' },
  { src: 'nature-hit', out: 'sfx/nature-hit', kind: 'sfx', job: '39f25822-e56a-487e-8763-3d1cacef38d6' },
  { src: 'umbra-cast', out: 'sfx/umbra-cast', kind: 'sfx', job: '3d9f2a00-3c64-473f-8f20-d54088898275' },
  { src: 'umbra-hit', out: 'sfx/umbra-hit', kind: 'sfx', job: '0540a949-1126-4cff-8988-3cdf1c3184bc' },
  { src: 'celestial-cast', out: 'sfx/celestial-cast', kind: 'sfx', job: '4b08cda2-cc8f-432b-a714-30186aece584' },
  { src: 'celestial-hit', out: 'sfx/celestial-hit', kind: 'sfx', job: '388449c0-dcda-485c-9452-2408856fd486' },
  { src: 'astral-cast', out: 'sfx/astral-cast', kind: 'sfx', job: 'a07ff073-01d1-4eaa-93ff-d3a8d994c04d' },
  { src: 'astral-hit', out: 'sfx/astral-hit', kind: 'sfx', job: 'ced46eae-0415-46a4-8641-6de95b2ec6ec' },
  { src: 'chronos-cast', out: 'sfx/chronos-cast', kind: 'sfx', job: '7c0b9854-7c77-4b44-8199-902bafa50425' },
  { src: 'chronos-hit', out: 'sfx/chronos-hit', kind: 'sfx', job: '0aadf690-2aba-4954-b35b-65ca0e535b12' },
  { src: 'reaction-wildfire', out: 'sfx/reaction-wildfire', kind: 'sfx', job: '76879120-797f-42c9-854a-52be231de97d' },
  { src: 'music-battle', out: 'music/battle', kind: 'music', job: '03373a95-363a-49b6-b0e1-f02581af4660' },
  { src: 'music-boss-draft', out: 'music/boss-draft', kind: 'music', job: '996aeeda-145a-4077-ac3d-cd2cea80f86b', note: 'Entwurf' },
  { src: 'music-tutorial', out: 'music/tutorial', kind: 'music', job: '494df23a-851f-449e-902a-b9a64597db31' },
  { src: 'music-victory', out: 'music/victory', kind: 'music', job: '2afc0bad-962f-4281-bf7d-276a1a196ec6' },
  { src: 'music-defeat', out: 'music/defeat', kind: 'music', job: 'ed2aec24-9ce0-405e-86cc-57c3e2d0c91f' },
];

export const TARGET = {
  sfx: { lufs: -16, tp: -1.5, lra: 11, opusKbps: 64, aacKbps: 128 },
  music: { lufs: -18, tp: -1.5, lra: 30, opusKbps: 80, aacKbps: 112 },
};

const TRIM_HEAD = 'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.005';
const TRIM_TAIL = `areverse,${TRIM_HEAD},areverse`;

function trimChain(kind) {
  return kind === 'music' ? `${TRIM_HEAD},${TRIM_TAIL}` : TRIM_HEAD;
}

function loudnormJson(stderr) {
  const m = /\{[\s\S]*?\}/.exec(stderr.slice(stderr.lastIndexOf('[Parsed_loudnorm')));
  if (!m) throw new Error('loudnorm lieferte keine Messwerte');
  return JSON.parse(m[0]);
}

function ffmpeg(args) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-y', ...args], { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`ffmpeg fehlgeschlagen: ${r.stderr.slice(-800)}`);
  return r.stderr;
}

/** Limiterstufen (dBFS): erst −3, dann härter, bis Lautheit und Spitzenabstand in beiden Formaten passen. */
const LIMIT_STEPS_DB = [-3, -5, -7, -9];
/** Toleranz der Integrated Loudness gegenüber dem Ziel (LU). */
export const LUFS_TOLERANCE = 1;

const withinTarget = (a, t) => Math.abs(a.lufs - t.lufs) <= LUFS_TOLERANCE && a.truePeak <= -1 && a.clippedSamples === 0;

function encodeAll(entry, t, input, chain, ln, tmp, outDir, audit) {
  const measure = (c) => loudnormJson(ffmpeg(['-i', input, '-af', `${c},${ln}:print_format=json`, '-f', 'null', '-']));
  const m = measure(chain);
  // Pass 2: gemessene Werte linear anwenden; 48 kHz Zwischenstufe (Opus arbeitet mit 48 kHz).
  const wav = join(tmp, `${entry.src}.wav`);
  const pass2 = loudnormJson(ffmpeg(['-i', input, '-af',
    `${chain},${ln}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true:print_format=json`,
    '-ar', '48000', '-c:a', 'pcm_s16le', wav]));
  const base = join(outDir, entry.out);
  mkdirSync(join(base, '..'), { recursive: true });
  const codecs = {
    ogg: ['-c:a', 'libopus', '-b:a', `${t.opusKbps}k`, '-vbr', 'on'],
    m4a: ['-c:a', 'aac', '-b:a', `${t.aacKbps}k`, '-movflags', '+faststart'],
  };
  const results = {};
  const trims = {};
  for (const ext of ['ogg', 'm4a']) {
    const enc = (cut) => {
      ffmpeg(['-i', wav, ...(cut > 0 ? ['-af', `volume=-${cut.toFixed(2)}dB`] : []), ...codecs[ext], '-map_metadata', '-1', `${base}.${ext}`]);
      return audit(`${base}.${ext}`);
    };
    let a = enc(0);
    let cut = 0;
    if (a.truePeak > -1) {
      // Überschwinger des Kodierers verhalten sich nicht linear zum Pegel: kleinste ausreichende Absenkung suchen
      // (Bisektion zwischen 0 und einer sicheren Obergrenze, 0,1 dB genau).
      let lo = 0, hi = Math.max(0.5, a.truePeak + 1.5);
      while (enc(hi).truePeak > -1 && hi < 12) hi += 1;
      for (let i = 0; i < 6 && hi - lo > 0.1; i++) {
        const mid = (lo + hi) / 2;
        if (enc(mid).truePeak <= -1) hi = mid; else lo = mid;
      }
      cut = hi;
      a = enc(cut);
    }
    results[ext] = a;
    trims[ext] = Math.round(cut * 100) / 100;
  }
  return { m, normalization: pass2.normalization_type, encoderTrimDb: trims, ogg: results.ogg, m4a: results.m4a };
}

export function convertOne(entry, srcDir, outDir, tmp, audit) {
  const t = TARGET[entry.kind];
  const input = join(srcDir, `${entry.src}.mp3`);
  const ln = `loudnorm=I=${t.lufs}:TP=${t.tp}:LRA=${t.lra}`;
  const base = `aresample=48000,${trimChain(entry.kind)}`;
  // Pass 1: messen (nach dem Zuschnitt, damit die Messung dem Ergebnis entspricht).
  const m0 = loudnormJson(ffmpeg(['-i', input, '-af', `${base},${ln}:print_format=json`, '-f', 'null', '-']));
  const gain = t.lufs - Number(m0.input_i);
  const pass1 = { i: Number(m0.input_i), tp: Number(m0.input_tp), lra: Number(m0.input_lra) };
  let r = encodeAll(entry, t, input, base, ln, tmp, outDir, audit);
  let limited = null;
  if (Number(m0.input_tp) + gain > t.tp || r.normalization !== 'linear') {
    for (const limitDb of LIMIT_STEPS_DB) {
      if (withinTarget(r.ogg, t) && withinTarget(r.m4a, t) && r.normalization === 'linear') break;
      const chain = `${base},volume=${gain.toFixed(2)}dB,aresample=192000,alimiter=limit=${(10 ** (limitDb / 20)).toFixed(4)}:level=false:latency=true:attack=1:release=80,aresample=48000`;
      r = encodeAll(entry, t, input, chain, ln, tmp, outDir, audit);
      limited = { gainDb: Math.round(gain * 100) / 100, limitDb };
    }
  }
  return { ...entry, pass1, normalization: r.normalization, limited, encoderTrimDb: r.encoderTrimDb, ogg: r.ogg, m4a: r.m4a };
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const argv = process.argv.slice(2);
  const repAt = argv.indexOf('--report');
  const report = repAt >= 0 ? argv[repAt + 1] : null;
  const pos = argv.filter((a, i) => !a.startsWith('--') && (repAt < 0 || i !== repAt + 1));
  const [srcDir, outDir = 'client/public/audio'] = pos;
  if (!srcDir) { console.error('Aufruf: node tools/audio/convert.mjs <quellordner> [zielordner] [--report datei]'); process.exit(2); }
  if (!execFileSync('ffmpeg', ['-hide_banner', '-encoders'], { encoding: 'utf8' }).includes('libopus')) {
    console.error('ffmpeg ohne libopus');
    process.exit(2);
  }
  const tmp = mkdtempSync(join(tmpdir(), 'arcantis-audio-'));
  const rows = [];
  try {
    for (const e of MANIFEST) {
      const conv = convertOne(e, srcDir, outDir, tmp, auditFile);
      const { ogg, m4a } = conv;
      const t = TARGET[e.kind];
      const ok = withinTarget(ogg, t) && withinTarget(m4a, t);
      rows.push({ ...conv, ok });
      console.log(`${ok ? 'ok ' : 'ABW'} ${e.out}: ogg ${ogg.lufs} LUFS / ${ogg.truePeak} dBTP / ${ogg.bytes} B · m4a ${m4a.lufs} LUFS / ${m4a.truePeak} dBTP / ${m4a.bytes} B · ${conv.normalization}${conv.limited ? ' · Limiter' : ''}${conv.encoderTrimDb.ogg || conv.encoderTrimDb.m4a ? ` · Korrektur ${conv.encoderTrimDb.ogg}/${conv.encoderTrimDb.m4a} dB` : ''}`);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  const total = rows.reduce((s, r) => s + r.ogg.bytes + r.m4a.bytes, 0);
  console.log(`Gesamt: ${total} Bytes (${rows.length} Klänge × 2 Formate)`);
  if (report) writeFileSync(report, `${JSON.stringify({ total, rows }, null, 2)}\n`);
  if (rows.some((r) => !r.ok)) process.exitCode = 1;
}
