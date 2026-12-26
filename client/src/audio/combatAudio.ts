// Kampfklang: spielt Klang-Hinweise (cues.ts) über die Busse der Audio-Engine – also immer im Takt von Musik- und
// Effektlautstärke der Einstellungen. Dateien werden erst bei Kampfbeginn geladen (fetch aus /audio/, Format nach
// canPlayType: Opus in Ogg, sonst AAC in MP4 für Safari). Fehlt eine Datei, lädt sie nicht oder ist sie nicht
// dekodierbar, erklingt der prozedurale Rückfall – nie eine Ausnahme, nie Stille wegen eines Ladefehlers.
// Die Zuordnung Ereignis → Cue (cuesForEvents) liest nur die Payload der Serverereignisse.
import { reportClientError } from '../net/clientErrors';
import { audio } from './engine';
import { CUES, LOOPING_MUSIC, MUSIC_CROSSFADE_S, MUSIC_SWITCH_FADE_S, isCueKey, type CueKey, type MusicCue, type ProceduralSpec } from './cues';
import type { CombatEvent, CombatView } from '../battle/types';

export type AudioFormat = 'ogg' | 'm4a';

export interface AudioOutput {
  ctx: BaseAudioContext;
  bus: (kind: 'sfx' | 'music') => AudioNode;
  /** Lautstärke 0–1 aus den Einstellungen. */
  volume: (kind: 'sfx' | 'music') => number;
}

export interface CombatAudioDeps {
  /** Laufender Ausgang oder null (kein WebAudio, vor der ersten Geste, im Hintergrund). */
  output: () => AudioOutput | null;
  /** Lädt eine Datei; Standard: fetch (Fehler bei HTTP-Status ≠ 2xx). */
  load?: (url: string) => Promise<ArrayBuffer>;
  /** HTMLMediaElement.canPlayType; Standard: ein <audio>-Element. */
  canPlayType?: (mime: string) => string;
  /** Ort der Dateien, Standard `/audio/`. */
  baseUrl?: string;
  /** Meldung eines Ladefehlers; Standard: Fehlerprotokoll des Clients (einmal je Datei). */
  report?: (file: string, kind: 'http' | 'decode', message: string) => void;
}

const MIME: Record<AudioFormat, string> = { ogg: 'audio/ogg; codecs="opus"', m4a: 'audio/mp4; codecs="mp4a.40.2"' };

/** Formate in Reihenfolge der Bevorzugung, die der Browser abspielen kann (Opus zuerst, AAC für Safari). */
export function playableFormats(canPlayType: (mime: string) => string): AudioFormat[] {
  return (['ogg', 'm4a'] as const).filter((f) => {
    try { return canPlayType(MIME[f]) !== ''; } catch { return false; }
  });
}

/** Startzeiten der Schleifendurchläufe: jeder beginnt `crossfade` s vor dem Ende des vorigen. */
export function loopStarts(duration: number, crossfade: number, t0: number, count: number): number[] {
  const xf = effectiveCrossfade(duration, crossfade);
  return Array.from({ length: count }, (_, i) => t0 + i * (duration - xf));
}

/** Überblendung höchstens ein Viertel der Länge (sehr kurze Dateien). */
export function effectiveCrossfade(duration: number, crossfade: number): number {
  return Math.max(0, Math.min(crossfade, duration / 4));
}

const defaultLoad = async (url: string): Promise<ArrayBuffer> => {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.arrayBuffer();
};

const defaultCanPlay = (mime: string): string => {
  if (typeof document === 'undefined') return '';
  try { return document.createElement('audio').canPlayType(mime); } catch { return ''; }
};

const defaultReport = (file: string, kind: 'http' | 'decode', message: string) => {
  void reportClientError({ kind, asset: `audio:${file}`, message });
};

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();

function noise(ctx: BaseAudioContext): AudioBuffer {
  const hit = noiseCache.get(ctx);
  if (hit) return hit;
  const len = Math.max(1, Math.floor(ctx.sampleRate * 1.5));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  noiseCache.set(ctx, buf);
  return buf;
}

const semis = (f: number, n: number) => f * 2 ** (n / 12);

/** Ein prozeduraler Ton (Oszillator oder Rauschen) mit Hüllkurve; Knoten trennen sich nach dem Ende. */
function tone(ctx: BaseAudioContext, out: AudioNode, spec: ProceduralSpec, freq: number, at: number, gain: number): AudioScheduledSourceNode {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(gain, at + Math.min(0.02, spec.dur / 4));
  g.gain.exponentialRampToValueAtTime(0.0001, at + spec.dur);
  let src: AudioScheduledSourceNode;
  if (spec.wave === 'noise') {
    const b = ctx.createBufferSource();
    b.buffer = noise(ctx);
    src = b;
  } else {
    const o = ctx.createOscillator();
    o.type = spec.wave;
    o.frequency.setValueAtTime(freq, at);
    if (spec.freqEnd !== undefined) o.frequency.exponentialRampToValueAtTime(Math.max(1, spec.freqEnd * (freq / spec.freq)), at + spec.dur);
    src = o;
  }
  let node: AudioNode = src;
  if (spec.filter !== undefined || spec.wave === 'noise') {
    const f = ctx.createBiquadFilter();
    f.type = spec.wave === 'noise' ? 'bandpass' : 'lowpass';
    f.frequency.value = spec.wave === 'noise' ? freq : (spec.filter ?? 4000);
    node = node.connect(f);
  }
  node.connect(g).connect(out);
  src.onended = () => { try { src.disconnect(); g.disconnect(); } catch { /* nie werfen */ } };
  src.start(at);
  src.stop(at + spec.dur + 0.05);
  return src;
}

interface Playing { stop(fadeS: number): void }

/** Prozeduralen Klang abspielen; Musik mit `chords` + `loop` läuft, bis stop() gerufen wird. */
export function playProcedural(ctx: BaseAudioContext, out: AudioNode, spec: ProceduralSpec): Playing {
  const master = ctx.createGain();
  master.gain.value = 1;
  master.connect(out);
  const t0 = ctx.currentTime + 0.01;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  if (spec.chords && spec.chords.length > 0) {
    const step = spec.step ?? spec.dur;
    let i = 0;
    let next = t0;
    const plan = () => {
      if (stopped) return;
      // Nur planen, solange der Kontext läuft (im Hintergrund steht die Uhr; keine Knoten anhäufen).
      if ((ctx as AudioContext).state === undefined || (ctx as AudioContext).state === 'running') {
        while (next < ctx.currentTime + 1) {
          const chord = spec.chords![i % spec.chords!.length]!;
          for (const n of chord) tone(ctx, master, { ...spec, dur: step * 1.15 }, semis(spec.freq, n), next, spec.gain / chord.length * 2);
          i++;
          next += step;
          if (!spec.loop && i >= spec.chords!.length) { stopped = true; break; }
        }
        next = Math.max(next, ctx.currentTime);
      }
      if (!stopped) timer = setTimeout(plan, 250);
    };
    plan();
  } else if (spec.notes && spec.notes.length > 0) {
    spec.notes.forEach((n, i) => tone(ctx, master, spec, semis(spec.freq, n), t0 + i * (spec.step ?? spec.dur), spec.gain));
  } else {
    tone(ctx, master, spec, spec.freq, t0, spec.gain);
  }
  return {
    stop(fadeS: number) {
      stopped = true;
      if (timer !== null) clearTimeout(timer);
      const now = ctx.currentTime;
      try {
        master.gain.cancelScheduledValues(now);
        master.gain.setValueAtTime(master.gain.value, now);
        master.gain.linearRampToValueAtTime(0, now + Math.max(0.01, fadeS));
      } catch { /* nie werfen */ }
      setTimeout(() => { try { master.disconnect(); } catch { /* nie werfen */ } }, (fadeS + 0.1) * 1000);
    },
  };
}

/** Datei einmal abspielen. */
function playBufferOnce(ctx: BaseAudioContext, out: AudioNode, buffer: AudioBuffer): Playing {
  const g = ctx.createGain();
  g.gain.value = 1;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(g).connect(out);
  src.onended = () => { try { src.disconnect(); g.disconnect(); } catch { /* nie werfen */ } };
  src.start(ctx.currentTime + 0.005);
  return {
    stop(fadeS: number) {
      const now = ctx.currentTime;
      try {
        g.gain.cancelScheduledValues(now);
        g.gain.setValueAtTime(g.gain.value, now);
        g.gain.linearRampToValueAtTime(0, now + Math.max(0.01, fadeS));
        src.stop(now + Math.max(0.01, fadeS) + 0.02);
      } catch { /* nie werfen */ }
    },
  };
}

/** Wie weit vor dem nächsten Durchlauf geplant wird (s) und wie oft nachgesehen wird (ms). */
export const LOOP_LOOKAHEAD_S = 2;
const LOOP_POLL_MS = 250;

/**
 * Musikschleife ohne Lücke: jeder Durchlauf beginnt `crossfade` s vor dem Ende des vorigen; der neue blendet in dieser
 * Zeit ein, der alte aus (gleiche Länge, lineare Rampen).
 */
export function playBufferLoop(ctx: BaseAudioContext, out: AudioNode, buffer: AudioBuffer, crossfade = MUSIC_CROSSFADE_S): Playing {
  const master = ctx.createGain();
  master.gain.value = 1;
  master.connect(out);
  const dur = buffer.duration;
  const xf = effectiveCrossfade(dur, crossfade);
  const period = dur - xf;
  const sources = new Set<AudioBufferSourceNode>();
  let next = ctx.currentTime + 0.02;
  let first = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  const startAt = (at: number, fadeIn: boolean) => {
    const g = ctx.createGain();
    g.gain.setValueAtTime(fadeIn ? 0 : 1, at);
    if (fadeIn && xf > 0) g.gain.linearRampToValueAtTime(1, at + xf);
    g.gain.setValueAtTime(1, at + period);
    if (xf > 0) g.gain.linearRampToValueAtTime(0, at + dur);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(g).connect(master);
    src.onended = () => { sources.delete(src); try { src.disconnect(); g.disconnect(); } catch { /* nie werfen */ } };
    src.start(at);
    src.stop(at + dur + 0.02);
    sources.add(src);
  };
  const plan = () => {
    if (stopped) return;
    const running = (ctx as AudioContext).state === undefined || (ctx as AudioContext).state === 'running';
    if (running) {
      if (first) { startAt(next, false); first = false; next += period; }
      while (next < ctx.currentTime + LOOP_LOOKAHEAD_S) { startAt(next, true); next += period; }
    }
    timer = setTimeout(plan, LOOP_POLL_MS);
  };
  plan();
  return {
    stop(fadeS: number) {
      stopped = true;
      if (timer !== null) clearTimeout(timer);
      const now = ctx.currentTime;
      const end = now + Math.max(0.01, fadeS);
      try {
        master.gain.cancelScheduledValues(now);
        master.gain.setValueAtTime(master.gain.value, now);
        master.gain.linearRampToValueAtTime(0, end);
      } catch { /* nie werfen */ }
      for (const s of sources) { try { s.stop(end + 0.02); } catch { /* nie werfen */ } }
      setTimeout(() => { try { master.disconnect(); } catch { /* nie werfen */ } }, (fadeS + 0.1) * 1000);
    },
  };
}

/** Gleicher Cue innerhalb dieser Zeit nur einmal (mehrere Ziele, Zahlenstaffel). */
const DEDUPE_MS = 60;

export class CombatAudio {
  private readonly deps: Required<Omit<CombatAudioDeps, 'output'>> & Pick<CombatAudioDeps, 'output'>;
  private buffers = new Map<string, AudioBuffer>();
  private loading = new Map<string, Promise<AudioBuffer | null>>();
  private failed = new Set<string>();
  private music: { key: CueKey; playing: Playing | null; token: number } | null = null;
  private token = 0;
  /** Gewünschte Musik (auch wenn sie mangels Ausgang noch nicht läuft); null nach stopMusic. */
  private wantedMusic: CueKey | null = null;
  /** Vorzuladende Cues, die mangels Ausgang noch warten. */
  private pendingPreload = new Set<CueKey>();
  private lastPlayed = new Map<CueKey, number>();

  constructor(deps: CombatAudioDeps) {
    this.deps = {
      output: deps.output,
      load: deps.load ?? defaultLoad,
      canPlayType: deps.canPlayType ?? defaultCanPlay,
      baseUrl: deps.baseUrl ?? '/audio/',
      report: deps.report ?? defaultReport,
    };
  }

  /** Datei (ohne Endung) laden und dekodieren; null bei Fehler (dann bleibt es beim prozeduralen Rückfall). */
  load(file: string): Promise<AudioBuffer | null> {
    const ready = this.buffers.get(file);
    if (ready) return Promise.resolve(ready);
    if (this.failed.has(file)) return Promise.resolve(null);
    const pending = this.loading.get(file);
    if (pending) return pending;
    const out = this.deps.output();
    const formats = playableFormats(this.deps.canPlayType);
    if (!out || formats.length === 0) return Promise.resolve(null);
    const p = (async () => {
      let lastKind: 'http' | 'decode' = 'http';
      let lastMsg = 'kein abspielbares Format';
      for (const f of formats) {
        let data: ArrayBuffer;
        try {
          data = await this.deps.load(`${this.deps.baseUrl}${file}.${f}`);
        } catch (e) {
          lastKind = 'http'; lastMsg = e instanceof Error ? e.message : String(e);
          continue;
        }
        try {
          const buf = await out.ctx.decodeAudioData(data);
          this.buffers.set(file, buf);
          return buf;
        } catch (e) {
          lastKind = 'decode'; lastMsg = e instanceof Error ? e.message : String(e);
        }
      }
      this.failed.add(file);
      try { this.deps.report(file, lastKind, lastMsg.slice(0, 200)); } catch { /* nie werfen */ }
      return null;
    })().finally(() => this.loading.delete(file));
    this.loading.set(file, p);
    return p;
  }

  /** Dateien der genannten Cues im Hintergrund laden (Kampfbeginn). Wirft nie. */
  preload(keys: Iterable<CueKey>): Promise<void> {
    if (!this.deps.output()) {
      // Noch kein laufender Kontext (z. B. Wiedereinstieg ohne Geste): bei outputAvailable nachholen.
      for (const k of keys) this.pendingPreload.add(k);
      return Promise.resolve();
    }
    const files = new Set<string>();
    for (const k of keys) { const f = CUES[k]?.file; if (f) files.add(f); }
    return Promise.all([...files].map((f) => this.load(f).catch(() => null))).then(() => undefined);
  }

  /** Spielt einen Cue: Datei, sobald geladen; sonst sofort prozedural (und die Datei lädt für das nächste Mal). */
  playCue(key: CueKey): void {
    try {
      const def = CUES[key];
      if (!def) return;
      if (def.bus === 'music') { this.startMusic(key); return; }
      const out = this.deps.output();
      if (!out || out.volume('sfx') <= 0) return;
      const now = Date.now();
      const last = this.lastPlayed.get(key);
      if (last !== undefined && now - last < DEDUPE_MS) return;
      this.lastPlayed.set(key, now);
      const bus = out.bus('sfx');
      const buf = def.file ? this.buffers.get(def.file) : undefined;
      if (buf) { playBufferOnce(out.ctx, bus, buf); return; }
      playProcedural(out.ctx, bus, def.procedural);
      if (def.file && !this.failed.has(def.file)) void this.load(def.file);
    } catch {
      // Audio ist Zierde: niemals den Kampf stören.
    }
  }

  /**
   * Musik wechseln: die laufende blendet aus, die neue startet, sobald ihre Datei geladen ist (prozedural, wenn sie
   * fehlt oder scheitert). Dieselbe Musik startet nicht neu. Kampf-, Boss- und Tutorialmusik laufen als Schleife.
   */
  startMusic(key: CueKey): void {
    try {
      const def = CUES[key];
      if (!def || def.bus !== 'music') return;
      if (this.music?.key === key) return;
      this.stopMusic(MUSIC_SWITCH_FADE_S);
      this.wantedMusic = key;
      if (!this.deps.output()) return; // startet mit outputAvailable()
      const token = ++this.token;
      const entry: { key: CueKey; playing: Playing | null; token: number } = { key, playing: null, token };
      this.music = entry;
      const loop = LOOPING_MUSIC.has(key.slice('music.'.length) as MusicCue);
      const begin = (buf: AudioBuffer | null) => {
        if (this.music !== entry) return;
        const out = this.deps.output();
        // Ausgang inzwischen weg (Hintergrund): Wunsch bleibt, outputAvailable startet neu.
        if (!out) { this.music = null; return; }
        const bus = out.bus('music');
        entry.playing = buf
          ? (loop ? playBufferLoop(out.ctx, bus, buf) : playBufferOnce(out.ctx, bus, buf))
          : playProcedural(out.ctx, bus, def.procedural);
      };
      if (!def.file) { begin(null); return; }
      const ready = this.buffers.get(def.file);
      if (ready) { begin(ready); return; }
      void this.load(def.file).then(begin, () => begin(null));
    } catch {
      /* nie werfen */
    }
  }

  /**
   * Der Audioausgang läuft jetzt (erste Geste, Rückkehr in den Vordergrund): gewünschte Musik starten und
   * wartendes Vorladen nachholen. Mehrfaches Melden startet nichts doppelt. Wirft nie.
   */
  outputAvailable(): void {
    try {
      if (!this.deps.output()) return;
      if (this.pendingPreload.size > 0) {
        const keys = [...this.pendingPreload];
        this.pendingPreload.clear();
        void this.preload(keys);
      }
      const want = this.wantedMusic;
      if (want !== null && this.music?.key !== want) this.startMusic(want);
    } catch { /* nie werfen */ }
  }

  /** Kampf verlassen: Musik aus, nichts mehr nachholen. */
  leave(fadeS = 1): void {
    this.pendingPreload.clear();
    this.stopMusic(fadeS);
  }

  stopMusic(fadeS = 1): void {
    this.wantedMusic = null;
    const m = this.music;
    this.music = null;
    try { m?.playing?.stop(fadeS); } catch { /* nie werfen */ }
  }

  /** Laufende Musik (für Tests und die DEV-Schnittstelle). */
  currentMusic(): CueKey | null {
    return this.music?.key ?? null;
  }

  /** Datei geladen? – für Tests. */
  hasBuffer(file: string): boolean {
    return this.buffers.has(file);
  }
}

/** Musik je Kampfart. */
export function musicFor(view: Pick<CombatView, 'kind'>): CueKey {
  return view.kind === 'boss' ? 'music.boss' : view.kind === 'tutorial' ? 'music.tutorial' : 'music.battle';
}

const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function castCue(spell: string): { cast: CueKey; hit: CueKey } | null {
  if (spell.startsWith('enemy.')) {
    const enemy = spell.split('.')[1] ?? '';
    const cast = `enemy.${enemy}.attack`, hit = `enemy.${enemy}.hit`;
    return isCueKey(cast) && isCueKey(hit) ? { cast, hit } : null;
  }
  const cast = `spell.${spell}.cast`, hit = `spell.${spell}.hit`;
  return isCueKey(cast) && isCueKey(hit) ? { cast, hit } : null;
}

const HIT_TYPES: ReadonlySet<string> = new Set(['hit', 'damage', 'heal', 'absorb']);

/**
 * Cues je Ereignis (`seq`), nur aus der Payload: Wirken beim `cast`, Treffer beim ersten Treffer-/Schadens-/
 * Heilereignis des Zaubers, Besiegt, Reaktion, Essenz/Ziehen/Tausch des Spielers, Sieg-/Niederlagenmusik.
 * `enemy.<key>.attack|hit` = Angriff eines Gegners und sein Auftreffen (wie `spell.<key>.cast|hit`).
 */
export function cuesForEvents(events: readonly CombatEvent[], view: Pick<CombatView, 'participants' | 'you'> | null): Map<number, CueKey[]> {
  const out = new Map<number, CueKey[]>();
  const add = (seq: number, key: CueKey | null) => {
    if (key === null || !isCueKey(key)) return;
    const list = out.get(seq) ?? [];
    if (!list.includes(key)) list.push(key);
    out.set(seq, list);
  };
  const youSlot = view?.you?.slot ?? null;
  const enemyAt = (slot: number | null) => (slot === null ? null : view?.participants?.find((p) => p.slot === slot && p.team === 'enemy')?.enemyKey ?? null);
  let current: { hit: CueKey; landed: boolean } | null = null;
  for (const e of [...events].sort((a, b) => a.seq - b.seq)) {
    const p = e.payload ?? {};
    switch (e.type) {
      case 'round_start': current = null; break;
      case 'cast': {
        const spell = str(p.spell);
        const c = spell === null ? null : castCue(spell);
        current = c ? { hit: c.hit, landed: false } : null;
        add(e.seq, c?.cast ?? null);
        break;
      }
      case 'defeat': {
        const enemy = enemyAt(num(p.slot));
        if (enemy) add(e.seq, `enemy.${enemy}.defeat`);
        break;
      }
      case 'reaction': { const k = str(p.key); if (k) add(e.seq, `reaction.${k}`); break; }
      case 'essence_gain': if (youSlot === null || num(p.slot) === youSlot) add(e.seq, 'ui.essence_gain'); break;
      case 'draw':
      case 'mercy_draw': if (youSlot === null || num(p.slot) === youSlot) add(e.seq, 'ui.draw'); break;
      case 'exchange': add(e.seq, 'ui.exchange'); break;
      case 'result': {
        const r = str(p.result);
        if (r === 'victory') add(e.seq, 'music.victory');
        else if (r === 'defeat') add(e.seq, 'music.defeat');
        break;
      }
      default:
        if (HIT_TYPES.has(e.type) && current && !current.landed) { current.landed = true; add(e.seq, current.hit); }
    }
  }
  return out;
}

/** Cues, deren Dateien zu Kampfbeginn geladen werden: Musik, Zauber der Hand und Kartendefinitionen, Reaktionen. */
export function preloadKeysFor(view: CombatView): CueKey[] {
  const keys = new Set<CueKey>([musicFor(view), 'music.victory', 'music.defeat']);
  const spells = new Set<string>([...Object.keys(view.cards ?? {}), ...(view.you?.hand ?? []).map((c) => c.spell)]);
  for (const s of spells) {
    const c = castCue(s);
    if (c) { keys.add(c.cast); keys.add(c.hit); }
  }
  for (const k of Object.keys(CUES) as CueKey[]) if (k.startsWith('reaction.')) keys.add(k);
  return [...keys];
}

/** Gemeinsame Instanz über der Audio-Engine; holt Musik und Vorladen nach, sobald der Kontext läuft. */
export const combatAudio = new CombatAudio({ output: () => audio.output() });
audio.onRunning(() => combatAudio.outputAvailable());

export function playCue(key: CueKey): void {
  combatAudio.playCue(key);
}

/** Kampfbeginn: Weltklang aus, Übergangsklang, Dateien laden, Musik nach Kampfart. Wirft nie. */
export function enterBattleAudio(view: CombatView, opts: { resume: boolean }): void {
  try {
    audio.enterBattle();
    if (!opts.resume) combatAudio.playCue('transition.enter');
    void combatAudio.preload(preloadKeysFor(view));
    if (view.result === undefined) combatAudio.startMusic(musicFor(view));
  } catch { /* nie werfen */ }
}

/** Kampfende (Szene beendet): Musik ausblenden, Weltklang zurück. Wirft nie. */
export function leaveBattleAudio(): void {
  try {
    combatAudio.leave(1);
    audio.leaveBattle();
  } catch { /* nie werfen */ }
}

/** Ergebnis angezeigt: Stufenaufstieg (aus CombatView) als eigener Klang. */
export function resultAudio(view: CombatView | null): void {
  if (view?.rewards?.levelUp || view?.rewardsGranted?.levelUp) combatAudio.playCue('result.levelup');
}
