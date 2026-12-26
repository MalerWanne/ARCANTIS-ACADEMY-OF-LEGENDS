#!/usr/bin/env node
// Technische Audioprüfung (ffprobe/ffmpeg): Dauer, Abtastrate, Kanäle, Integrated Loudness (EBU R128, LUFS),
// True Peak (dBTP), Stille am Anfang/Ende, Clipping, Schleifennaht (Musik). Kein Hörurteil – das kann ein Skript
// nicht leisten. Aufruf:
//   node tools/audio/audit.mjs <ordner-oder-dateien…> [--json ausgabe.json] [--md]
// Musik wird am Dateinamen (beginnt mit „music“) oder am Ordner `music/` erkannt. Ausgabe: JSON auf stdout, mit --md eine Markdown-Tabelle.
import { execFileSync, spawnSync } from 'node:child_process';
import { readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';

const AUDIO_EXT = new Set(['.mp3', '.ogg', '.m4a', '.wav', '.opus', '.flac']);
/** Schwelle für „Stille“ am Rand (dBFS): Anfang/Ende bis zum ersten/letzten lauteren Abtastwert. */
export const SILENCE_DB = -50;
/** Ab diesem Betrag (linear, 1 = 0 dBFS) zählt ein Abtastwert als geclippt. */
const CLIP_LEVEL = 0.999;
/** Fensterlänge für den Pegelvergleich an der Schleifennaht (s). */
const SEAM_WINDOW_S = 0.05;

function probe(file) {
  const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,sample_rate,channels,bit_rate:format=duration,size,bit_rate', '-of', 'json', file], { encoding: 'utf8' });
  const j = JSON.parse(out);
  const s = j.streams?.[0] ?? {};
  return {
    codec: s.codec_name ?? null,
    sampleRate: Number(s.sample_rate ?? 0),
    channels: Number(s.channels ?? 0),
    duration: Number(j.format?.duration ?? 0),
    bytes: Number(j.format?.size ?? statSync(file).size),
    bitrate: Number(s.bit_rate ?? j.format?.bit_rate ?? 0),
  };
}

/** EBU-R128-Messung über loudnorm (nur Messung, Ausgabe verworfen). */
export function measureLoudness(file) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'loudnorm=I=-16:TP=-1:LRA=11:print_format=json', '-f', 'null', '-'], { encoding: 'utf8' });
  const m = /\{[\s\S]*?\}/.exec(r.stderr.slice(r.stderr.lastIndexOf('[Parsed_loudnorm')));
  if (!m) throw new Error(`loudnorm-Messung fehlgeschlagen: ${file}`);
  const j = JSON.parse(m[0]);
  return { i: Number(j.input_i), tp: Number(j.input_tp), lra: Number(j.input_lra), thresh: Number(j.input_thresh) };
}

/** Dekodiert als 32-bit-Float, verschachtelt, in Originalkanälen und -rate. */
function decode(file, channels, sampleRate) {
  const buf = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'f32le', '-acodec', 'pcm_f32le', '-ac', String(channels), '-ar', String(sampleRate), '-'], { maxBuffer: 1 << 30 });
  return new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 4));
}

const db = (x) => (x > 0 ? 20 * Math.log10(x) : -Infinity);
const round = (x, d = 2) => (Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : x === -Infinity ? null : x);

function pcmStats(pcm, channels, sampleRate) {
  const frames = Math.floor(pcm.length / channels);
  const thr = 10 ** (SILENCE_DB / 20);
  let clipped = 0, peak = 0;
  let first = -1, last = -1;
  for (let f = 0; f < frames; f++) {
    let loud = false;
    for (let c = 0; c < channels; c++) {
      const a = Math.abs(pcm[f * channels + c]);
      if (a >= CLIP_LEVEL) clipped++;
      if (a > peak) peak = a;
      if (a > thr) loud = true;
    }
    if (loud) { if (first < 0) first = f; last = f; }
  }
  const lead = first < 0 ? frames / sampleRate : first / sampleRate;
  const tail = last < 0 ? frames / sampleRate : (frames - 1 - last) / sampleRate;
  // Schleifennaht: Sprung des letzten zum ersten Abtastwert und Pegel (RMS) der Randfenster.
  const win = Math.max(1, Math.round(SEAM_WINDOW_S * sampleRate));
  const rms = (from, to) => {
    let s = 0, n = 0;
    for (let f = Math.max(0, from); f < Math.min(frames, to); f++) for (let c = 0; c < channels; c++) { const v = pcm[f * channels + c]; s += v * v; n++; }
    return n ? Math.sqrt(s / n) : 0;
  };
  let jump = 0;
  for (let c = 0; c < channels; c++) jump = Math.max(jump, Math.abs(pcm[(frames - 1) * channels + c] - pcm[c]));
  const headRms = rms(0, win), tailRms = rms(frames - win, frames);
  return {
    samplePeakDb: round(db(peak)),
    clippedSamples: clipped,
    leadSilence: round(lead, 3),
    tailSilence: round(tail, 3),
    seam: { sampleJump: round(jump, 4), headRmsDb: round(db(headRms)), tailRmsDb: round(db(tailRms)), rmsDiffDb: round(Math.abs(db(headRms) - db(tailRms))) },
  };
}

export function auditFile(file) {
  const name = basename(file, extname(file));
  const kind = name.startsWith('music') || /[/\\]music[/\\]/.test(file) ? 'music' : 'sfx';
  const p = probe(file);
  const loud = measureLoudness(file);
  const pcm = decode(file, p.channels || 2, p.sampleRate || 48000);
  const s = pcmStats(pcm, p.channels || 2, p.sampleRate || 48000);
  const res = { file: basename(file), name, kind, ...p, duration: round(p.duration, 3), lufs: loud.i, truePeak: loud.tp, lra: loud.lra, ...s };
  if (kind !== 'music') delete res.seam;
  return res;
}

export function collect(args) {
  const files = [];
  for (const a of args) {
    if (statSync(a).isDirectory()) for (const f of readdirSync(a).sort()) { if (AUDIO_EXT.has(extname(f))) files.push(join(a, f)); }
    else files.push(a);
  }
  return files;
}

export function toMarkdown(rows) {
  const head = '| Datei | Art | Dauer s | Hz | Kan. | kbit/s | LUFS | dBTP | LRA | Stille Anf./Ende s | Clip | Naht Sprung / ΔRMS dB |\n|---|---|---|---|---|---|---|---|---|---|---|---|';
  const lines = rows.map((r) => `| \`${r.file}\` | ${r.kind === 'music' ? 'Musik' : 'SFX'} | ${r.duration} | ${r.sampleRate} | ${r.channels} | ${Math.round(r.bitrate / 1000)} | ${r.lufs} | ${r.truePeak} | ${r.lra} | ${r.leadSilence} / ${r.tailSilence} | ${r.clippedSamples} | ${r.seam ? `${r.seam.sampleJump} / ${r.seam.rmsDiffDb}` : '–'} |`);
  return [head, ...lines].join('\n');
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const argv = process.argv.slice(2);
  const jsonAt = argv.indexOf('--json');
  const jsonOut = jsonAt >= 0 ? argv[jsonAt + 1] : null;
  const md = argv.includes('--md');
  const inputs = argv.filter((a, i) => !a.startsWith('--') && (jsonAt < 0 || i !== jsonAt + 1));
  if (inputs.length === 0) { console.error('Aufruf: node tools/audio/audit.mjs <ordner-oder-dateien…> [--json datei] [--md]'); process.exit(2); }
  const rows = collect(inputs).map(auditFile);
  if (jsonOut) writeFileSync(jsonOut, `${JSON.stringify(rows, null, 2)}\n`);
  process.stdout.write(md ? `${toMarkdown(rows)}\n` : `${JSON.stringify(rows, null, 2)}\n`);
}
