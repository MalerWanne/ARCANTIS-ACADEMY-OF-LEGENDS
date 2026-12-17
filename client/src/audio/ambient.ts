/**
 * Umgebungsklang und Gebietsmusik der Welt – vollständig per WebAudio synthetisiert
 * (prozedural, kein Fremdmaterial, keine Audiodateien).
 *
 * Ein Rezept besteht aus Schichten: gefiltertes Rauschen (Raumklang), Tropfen/Wasser, Wind,
 * Glocken, Feuerknistern und ein fernes Stimmen-Pad. Dazu spielt je `music`-Wert ein ruhiges
 * Musikthema (langsame Akkordflächen) auf dem Musikbus.
 *
 * Kein Bild-für-Bild-Takt: Einzelklänge (Tropfen, Glocken, Knistern) und Akkorde werden mit
 * gemächlichem setTimeout geplant und auf der AudioContext-Uhr ausgelöst. Ist der Kontext
 * angehalten (Tab im Hintergrund), wird nichts geplant.
 */

export const AMBIENT_KEYS = ['indoor', 'plaza', 'library', 'market', 'arena', 'hall'] as const;
export type AmbientKey = (typeof AMBIENT_KEYS)[number];

export const LAYER_KINDS = ['noise', 'drops', 'wind', 'bells', 'crackle', 'voices'] as const;
export type LayerKind = (typeof LAYER_KINDS)[number];

/** Obergrenze je Schicht – Hintergrundklang, nie aufdringlich. */
export const MAX_LAYER_LEVEL = 0.6;
/** Überblendung beim Kartenwechsel in Sekunden. */
export const CROSSFADE_S = 1.5;

export interface AmbientLayer {
  kind: LayerKind;
  /** Pegel 0 … 0,6 relativ zum Umgebungsbus (Effektlautstärke). */
  level: number;
  /** Filterfrequenz (Rauschen, Wind) bzw. Grundtonhöhe (Tropfen). */
  freq?: number;
  /** Abstand der Einzelklänge in Sekunden [min, max] (Tropfen, Glocken, Knistern). */
  every?: [number, number];
}

export interface AmbientRecipe {
  /** Beschreibung für Doku und Fehlersuche. */
  label: string;
  layers: AmbientLayer[];
}

export const AMBIENT: Record<AmbientKey, AmbientRecipe> = {
  indoor: {
    label: 'Steinraum: dumpfer Raumklang, vereinzelte Tropfen, Fackelknistern',
    layers: [
      { kind: 'noise', level: 0.18, freq: 380 },
      { kind: 'drops', level: 0.1, freq: 1300, every: [2.5, 7] },
      { kind: 'crackle', level: 0.12, every: [0.4, 1.4] },
    ],
  },
  plaza: {
    label: 'Akademieplatz: Wind, Brunnenplätschern, ferne Glocken und Stimmen',
    layers: [
      { kind: 'wind', level: 0.26, freq: 520 },
      { kind: 'drops', level: 0.14, freq: 1700, every: [0.12, 0.5] },
      { kind: 'bells', level: 0.12, every: [9, 18] },
      { kind: 'voices', level: 0.1 },
    ],
  },
  library: {
    label: 'Bibliothek: sehr leiser Raumklang, Kaminknistern, seltene Tropfen',
    layers: [
      { kind: 'noise', level: 0.12, freq: 260 },
      { kind: 'crackle', level: 0.1, every: [0.5, 1.6] },
      { kind: 'drops', level: 0.05, freq: 1100, every: [6, 14] },
    ],
  },
  market: {
    label: 'Marktplatz: Stimmengewirr in der Ferne, Wind, Ladenglöckchen, Brunnen',
    layers: [
      { kind: 'voices', level: 0.24 },
      { kind: 'wind', level: 0.14, freq: 650 },
      { kind: 'bells', level: 0.1, every: [5, 12] },
      { kind: 'drops', level: 0.1, freq: 1600, every: [0.15, 0.6] },
    ],
  },
  arena: {
    label: 'Trainingsarena: offener Wind, Kohlebecken, ferne Rufe',
    layers: [
      { kind: 'wind', level: 0.3, freq: 420 },
      { kind: 'crackle', level: 0.14, every: [0.3, 1.0] },
      { kind: 'voices', level: 0.12 },
    ],
  },
  hall: {
    label: 'Große Halle: hallender Raumklang, Chor-Pad, Glocken, Tropfen',
    layers: [
      { kind: 'noise', level: 0.14, freq: 300 },
      { kind: 'voices', level: 0.14 },
      { kind: 'bells', level: 0.12, every: [8, 16] },
      { kind: 'drops', level: 0.07, freq: 1200, every: [3, 9] },
    ],
  },
};

/**
 * Bewusste Zuordnung der `ambient`-Kartenwerte (Tiled) zu Rezepten. Die Karten kennen
 * `indoor`/`outdoor` (der Kartenbau prüft damit z. B. Kreaturengebiete); `outdoor` klingt wie der Platz.
 */
export const AMBIENT_ALIASES: Record<string, AmbientKey> = {
  indoor: 'indoor',
  outdoor: 'plaza',
  plaza: 'plaza', library: 'library', market: 'market', arena: 'arena', hall: 'hall',
};

const isKey = (v: string): v is AmbientKey => (AMBIENT_KEYS as readonly string[]).includes(v);

/** Rezept einer Karte: der `music`-Wert, sofern er ein Rezept benennt, sonst die `ambient`-Zuordnung. */
export function recipeKeyFor(music: string, ambient: string): AmbientKey | null {
  if (isKey(music)) return music;
  return Object.prototype.hasOwnProperty.call(AMBIENT_ALIASES, ambient) ? AMBIENT_ALIASES[ambient]! : null;
}

export type ReverbLevel = 'off' | 'light' | 'full';
export interface ReverbRouting { wet: number; music: boolean; sfx: boolean; ambient: boolean }

/**
 * Hall je Grafikprofil (graphicsProfile.ts `reverb`): aus = kein Bus speist den Faltungshall (er rechnet dann nicht);
 * leicht = Musik und Effekte mit geringerem Anteil, Umgebung trocken; voll = alle Busse mit vollem Anteil.
 */
export function reverbRouting(level: ReverbLevel): ReverbRouting {
  if (level === 'off') return { wet: 0, music: false, sfx: false, ambient: false };
  if (level === 'light') return { wet: 0.3, music: true, sfx: true, ambient: false };
  return { wet: 0.55, music: true, sfx: true, ambient: true };
}

/** Qualität „low“ (Profil Niedrig, also auch Energiesparen): die lautere Hälfte der Schichten (aufgerundet). */
export function layersFor(recipe: AmbientRecipe, quality: 'low' | 'high'): AmbientLayer[] {
  if (quality === 'high') return recipe.layers;
  const keep = Math.ceil(recipe.layers.length / 2);
  const kept = new Set([...recipe.layers].sort((a, b) => b.level - a.level).slice(0, keep));
  return recipe.layers.filter((l) => kept.has(l));
}

export interface MusicTheme {
  /** Grundton (MIDI). */
  root: number;
  /** Akkorde als Halbtonabstände zum Grundton. */
  chords: number[][];
  /** Tonleiter für Glocken (Halbtonabstände). */
  scale: number[];
  /** Dauer eines Akkords in Sekunden. */
  bar: number;
  /** Pegel je Akkordstimme (≤ 0,6, real deutlich leiser). */
  level: number;
}

/** Ruhige Gebietsthemen je `music`-Wert. Unbekannte Werte → `hall`. */
export const MUSIC: Record<string, MusicTheme> = {
  hall: { root: 50, chords: [[0, 7, 12, 15], [-2, 5, 10, 14], [-5, 2, 7, 10], [-3, 4, 9, 12]], scale: [0, 2, 3, 5, 7, 9, 10], bar: 11, level: 0.05 },
  library: { root: 45, chords: [[0, 7, 12, 15], [-4, 3, 8, 12], [-7, 0, 5, 8], [-5, 2, 7, 10]], scale: [0, 2, 3, 5, 7, 8, 10], bar: 13, level: 0.04 },
  plaza: { root: 43, chords: [[0, 7, 12, 16], [5, 12, 17, 21], [-2, 5, 10, 14], [0, 7, 12, 14]], scale: [0, 2, 4, 5, 7, 9, 10], bar: 10, level: 0.045 },
  market: { root: 48, chords: [[0, 7, 12, 16], [2, 9, 14, 18], [-3, 4, 9, 12], [-5, 2, 7, 11]], scale: [0, 2, 4, 6, 7, 9, 11], bar: 9, level: 0.045 },
  arena: { root: 40, chords: [[0, 7, 12, 15], [1, 8, 13, 17], [-2, 5, 10, 13], [0, 7, 10, 15]], scale: [0, 1, 3, 5, 7, 8, 10], bar: 9, level: 0.05 },
};

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

export interface WorldOutputs {
  /** Musikbus (Musiklautstärke). */
  music: AudioNode;
  /** Umgebungsbus (Effektlautstärke). */
  ambient: AudioNode;
}

export interface WorldSoundOptions {
  quality: 'low' | 'high';
  random?: () => number;
}

export interface WorldSound {
  readonly key: AmbientKey;
  /** Hauptregler der Umgebung (Ein-/Ausblendung). */
  readonly master: GainNode;
  readonly closed: boolean;
  /** Blendet aus, stoppt danach alle Quellen und trennt alle Knoten. */
  fadeOut(seconds: number): void;
  /** Hintergrund: alle Planungs-Timer löschen (laufende Dauerklänge hält der angehaltene Kontext an). */
  pause(): void;
  /** Zurück im Vordergrund: Planung wieder aufnehmen. */
  resume(): void;
  /** Anzahl der noch verwalteten Knoten (Dauer- und laufende Einzelklänge) – für Tests. */
  size(): number;
}

const noiseBuffers = new WeakMap<BaseAudioContext, AudioBuffer>();
function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const cached = noiseBuffers.get(ctx);
  if (cached) return cached;
  const len = Math.floor(ctx.sampleRate * 2);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  // Rosa-ähnliches Rauschen (einfacher Tiefpass auf weißem Rauschen) – weicher als weißes.
  let last = 0;
  for (let i = 0; i < len; i++) { last = 0.97 * last + 0.03 * (Math.random() * 2 - 1); d[i] = last * 6; }
  noiseBuffers.set(ctx, buf);
  return buf;
}

/**
 * Baut den Klang einer Karte auf (Einblendung über {@link CROSSFADE_S}). Liefert null, wenn
 * `music`/`ambient` kein Rezept ergeben oder der Aufbau scheitert (dann ist alles schon Begonnene abgeräumt).
 */
export function startWorldSound(ctx: BaseAudioContext, out: WorldOutputs, music: string, ambient: string, opts: WorldSoundOptions): WorldSound | null {
  const key = recipeKeyFor(music, ambient);
  if (!key) return null;
  const rnd = opts.random ?? Math.random;
  const theme = MUSIC[music] ?? MUSIC[key] ?? MUSIC.hall!;
  const between = (a: number, b: number) => a + (b - a) * rnd();

  /** Dauerhafte Knoten (bis zum Abbau) und laufende Einzelklänge. */
  const nodes = new Set<AudioNode>();
  const sources = new Set<AudioScheduledSourceNode>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  /** Startfunktionen der Planungsketten (für resume nach pause). */
  const starters: (() => void)[] = [];
  let fading = false;
  let paused = false;
  let closed = false;

  const track = <T extends AudioNode>(n: T): T => { nodes.add(n); return n; };
  const source = <T extends AudioScheduledSourceNode>(n: T): T => { track(n); sources.add(n); return n; };
  /** Einzelklang: Knoten trennen, sobald die Quelle endet. */
  const oneShot = (src: AudioScheduledSourceNode, parts: AudioNode[]) => {
    source(src);
    parts.forEach(track);
    src.onended = () => {
      sources.delete(src);
      for (const n of [src, ...parts]) { try { n.disconnect(); } catch { /* schon getrennt */ } nodes.delete(n); }
    };
  };
  const later = (seconds: number, fn: () => void) => {
    if (fading || paused) return;
    const t = setTimeout(() => { timers.delete(t); if (!fading && !paused) fn(); }, Math.max(20, seconds * 1000));
    timers.add(t);
  };
  const running = () => ctx.state === 'running';
  const clearTimers = () => { timers.forEach((t) => clearTimeout(t)); timers.clear(); };

  const teardown = () => {
    closed = true;
    clearTimers();
    for (const s of sources) { try { s.onended = null; s.stop(); } catch { /* nie gestartet oder schon gestoppt */ } }
    sources.clear();
    for (const n of nodes) { try { n.disconnect(); } catch { /* schon getrennt */ } }
    nodes.clear();
  };

  let master!: GainNode;
  let musicGain!: GainNode;
  try {
    master = track(ctx.createGain());
    master.gain.setValueAtTime(0, ctx.currentTime);
    master.gain.linearRampToValueAtTime(1, ctx.currentTime + CROSSFADE_S);
    master.connect(out.ambient);
    musicGain = track(ctx.createGain());
    musicGain.gain.setValueAtTime(0, ctx.currentTime);
    musicGain.gain.linearRampToValueAtTime(1, ctx.currentTime + CROSSFADE_S);
    musicGain.connect(out.music);

    const noiseSource = () => {
      const src = source(ctx.createBufferSource());
      src.buffer = noiseBuffer(ctx);
      src.loop = true;
      return src;
    };
    const lfo = (rate: number, depth: number, target: AudioParam) => {
      const osc = source(ctx.createOscillator());
      osc.frequency.value = rate;
      const g = track(ctx.createGain());
      g.gain.value = depth;
      osc.connect(g).connect(target);
      osc.start();
    };

    const loop = (every: [number, number], fn: (t: number) => void) => {
      const tick = () => {
        if (running()) fn(ctx.currentTime + 0.05);
        later(between(every[0], every[1]), tick);
      };
      const begin = () => later(between(every[0], every[1]), tick);
      starters.push(begin);
      begin();
    };

    for (const layer of layersFor(AMBIENT[key], opts.quality)) {
      const level = Math.min(MAX_LAYER_LEVEL, layer.level);
      switch (layer.kind) {
        case 'noise': {
          const src = noiseSource();
          const f = track(ctx.createBiquadFilter());
          f.type = 'lowpass';
          f.frequency.value = layer.freq ?? 400;
          const g = track(ctx.createGain());
          g.gain.value = level;
          src.connect(f).connect(g).connect(master);
          src.start();
          break;
        }
        case 'wind': {
          const src = noiseSource();
          const f = track(ctx.createBiquadFilter());
          f.type = 'bandpass';
          f.Q.value = 0.7;
          const base = layer.freq ?? 500;
          f.frequency.value = base;
          const g = track(ctx.createGain());
          g.gain.value = level * 0.6;
          src.connect(f).connect(g).connect(master);
          lfo(0.05 + rnd() * 0.04, base * 0.5, f.frequency);
          lfo(0.11 + rnd() * 0.05, level * 0.4, g.gain);
          src.start();
          break;
        }
        case 'voices': {
          // Fernes Stimmen-Pad: verstimmte Sägezähne auf Akkordtönen durch einen Vokalformanten.
          const formant = track(ctx.createBiquadFilter());
          formant.type = 'bandpass';
          formant.frequency.value = 650;
          formant.Q.value = 1.6;
          const lp = track(ctx.createBiquadFilter());
          lp.type = 'lowpass';
          lp.frequency.value = 1100;
          const g = track(ctx.createGain());
          g.gain.value = level * 0.5;
          formant.connect(lp).connect(g).connect(master);
          const chord = theme.chords[0]!;
          chord.slice(0, 3).forEach((semi, i) => {
            const osc = source(ctx.createOscillator());
            osc.type = 'sawtooth';
            osc.frequency.value = hz(theme.root + 12 + semi);
            osc.detune.value = (i - 1) * 9;
            const v = track(ctx.createGain());
            v.gain.value = 0.3;
            osc.connect(v).connect(formant);
            osc.start();
          });
          lfo(0.07 + rnd() * 0.05, level * 0.45, g.gain);
          lfo(0.03, 180, formant.frequency);
          break;
        }
        case 'drops': {
          loop(layer.every ?? [1, 4], (t) => {
            const osc = ctx.createOscillator();
            osc.type = 'sine';
            const f0 = (layer.freq ?? 1300) * (0.7 + rnd() * 0.6);
            osc.frequency.setValueAtTime(f0, t);
            osc.frequency.exponentialRampToValueAtTime(f0 * 0.45, t + 0.09);
            const g = ctx.createGain();
            g.gain.setValueAtTime(0, t);
            g.gain.linearRampToValueAtTime(level * (0.5 + rnd() * 0.5), t + 0.004);
            g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
            osc.connect(g).connect(master);
            oneShot(osc, [g]);
            osc.start(t);
            osc.stop(t + 0.25);
          });
          break;
        }
        case 'bells': {
          loop(layer.every ?? [8, 16], (t) => {
            const note = theme.root + 24 + theme.scale[Math.floor(rnd() * theme.scale.length)]!;
            [1, 2.76, 5.4].forEach((ratio, i) => {
              const osc = ctx.createOscillator();
              osc.type = 'sine';
              osc.frequency.value = hz(note) * ratio;
              const g = ctx.createGain();
              g.gain.setValueAtTime(0, t);
              g.gain.linearRampToValueAtTime(level / (i + 1), t + 0.01);
              g.gain.exponentialRampToValueAtTime(0.0001, t + 3.2 / (i + 1));
              osc.connect(g).connect(master);
              oneShot(osc, [g]);
              osc.start(t);
              osc.stop(t + 3.4);
            });
          });
          break;
        }
        case 'crackle': {
          loop(layer.every ?? [0.4, 1.2], (t) => {
            const count = 1 + Math.floor(rnd() * 4);
            for (let i = 0; i < count; i++) {
              const at = t + rnd() * 0.5;
              const src = ctx.createBufferSource();
              src.buffer = noiseBuffer(ctx);
              const f = ctx.createBiquadFilter();
              f.type = 'highpass';
              f.frequency.value = 1400 + rnd() * 2600;
              const g = ctx.createGain();
              const dur = 0.015 + rnd() * 0.04;
              g.gain.setValueAtTime(level * (0.3 + rnd() * 0.7), at);
              g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
              src.connect(f).connect(g).connect(master);
              oneShot(src, [f, g]);
              src.start(at, rnd() * 1.5);
              src.stop(at + dur + 0.01);
            }
          });
          break;
        }
      }
    }

    // Gebietsmusik: langsame Akkordflächen, ein Akkord je `bar` Sekunden.
    let step = 0;
    const chord = () => {
      if (running()) {
        const t = ctx.currentTime + 0.05;
        const dur = theme.bar + 1.5;
        const c = theme.chords[step % theme.chords.length]!;
        step++;
        c.forEach((semi, i) => {
          const osc = ctx.createOscillator();
          osc.type = i % 2 ? 'triangle' : 'sine';
          osc.frequency.value = hz(theme.root + semi);
          osc.detune.value = (i - 1.5) * 5;
          const f = ctx.createBiquadFilter();
          f.type = 'lowpass';
          f.frequency.value = 900;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0, t);
          g.gain.linearRampToValueAtTime(Math.min(MAX_LAYER_LEVEL, theme.level), t + dur * 0.4);
          g.gain.linearRampToValueAtTime(0, t + dur);
          osc.connect(f).connect(g).connect(musicGain);
          oneShot(osc, [f, g]);
          osc.start(t);
          osc.stop(t + dur + 0.1);
        });
      }
      later(theme.bar, chord);
    };
    starters.push(chord);
    chord();
  } catch {
    // Teilaufbau (z. B. Knotenlimit des Browsers): Begonnenes stoppen, nichts verwaist zurücklassen.
    fading = true;
    teardown();
    return null;
  }

  return {
    key,
    master,
    get closed() { return closed; },
    fadeOut(seconds: number) {
      if (fading) return;
      fading = true;
      clearTimers();
      const now = ctx.currentTime;
      for (const g of [master, musicGain]) {
        g.gain.cancelScheduledValues(now);
        g.gain.setValueAtTime(g.gain.value, now);
        g.gain.linearRampToValueAtTime(0, now + Math.max(0, seconds));
      }
      setTimeout(teardown, Math.max(0, seconds) * 1000 + 100);
    },
    pause() {
      if (fading || paused) return;
      paused = true;
      clearTimers();
    },
    resume() {
      if (fading || !paused) return;
      paused = false;
      starters.forEach((start) => start());
    },
    size: () => nodes.size,
  };
}
