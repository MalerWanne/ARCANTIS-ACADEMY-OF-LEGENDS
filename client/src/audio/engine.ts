/**
 * Eigene, prozedural erzeugte Klangkulisse (WebAudio) – keine fremden Audiodateien.
 * Titelmusik: langsame modale Akkordflächen (D-Dorisch) mit Glockenmotiv und Hall.
 * Welt: Gebietsmusik und Umgebungsklang je Karte (`ambient.ts`), Überblendung beim Kartenwechsel.
 * Kampf: Klang-Hinweise (`cues.ts`, `combatAudio.ts`) über dieselben Busse – sie folgen Musik- und Effektlautstärke.
 * Startet erst nach einer Nutzerinteraktion (Autoplay-Regeln der Browser).
 */

import { CROSSFADE_S, recipeKeyFor, reverbRouting, startWorldSound, type AmbientKey, type ReverbLevel, type WorldSound } from './ambient';

type Ctx = AudioContext;

const GESTURES = ['pointerdown', 'keydown', 'touchstart'] as const;

export class AudioEngine {
  private ctx: Ctx | null = null;
  private music: GainNode | null = null;
  private sfx: GainNode | null = null;
  /** Umgebungsbus der Welt (folgt der Effektlautstärke). */
  private ambient: GainNode | null = null;
  private world: WorldSound | null = null;
  /** Gewünschter Weltklang (auch vor der ersten Geste gemerkt). */
  private wanted: { music: string; ambient: string } | null = null;
  private worldQuality: 'low' | 'high' = 'high';
  private playingQuality: 'low' | 'high' = 'high';
  private gestureArmed = false;
  /** Hall je Grafikprofil (reverbRouting); welche Busse den Faltungshall gerade speisen. */
  private reverbLevel: ReverbLevel = 'full';
  private sends = { music: false, sfx: false, ambient: false };
  private wet: GainNode | null = null;
  private readonly onGesture = () => { this.disarmGesture(); void this.unlock(); };
  private reverb: ConvolverNode | null = null;
  private timer: number | null = null;
  private step = 0;
  private musicVol = 0.6;
  private sfxVol = 0.7;
  /** Kampf läuft: der Weltklang schweigt und wird beim Verlassen wiederhergestellt. */
  private inBattle = false;
  /** Wer erfahren will, dass der Kontext (wieder) läuft (combatAudio: Musik nachstarten). */
  private runningListeners = new Set<() => void>();

  private ensure(): Ctx | null {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    let ctx: Ctx;
    try { ctx = new AC(); } catch { return null; }
    this.ctx = ctx;
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.impulse(ctx, 3.8);
    const wet = ctx.createGain();
    wet.gain.value = reverbRouting(this.reverbLevel).wet;
    this.wet = wet;
    this.reverb.connect(wet).connect(ctx.destination);
    this.music = ctx.createGain();
    this.music.gain.value = this.musicVol * 0.35;
    this.music.connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.sfx.gain.value = this.sfxVol * 0.5;
    this.sfx.connect(ctx.destination);
    this.ambient = ctx.createGain();
    this.ambient.gain.value = this.sfxVol * 0.5;
    this.ambient.connect(ctx.destination);
    this.syncReverb();
    return ctx;
  }

  private impulse(ctx: Ctx, seconds: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2.6;
    }
    return buf;
  }

  setVolumes(music: number, sfx: number) {
    this.musicVol = music / 100;
    this.sfxVol = sfx / 100;
    if (this.ctx && this.music && this.sfx) {
      this.music.gain.setTargetAtTime(this.musicVol * 0.35, this.ctx.currentTime, 0.3);
      this.sfx.gain.setTargetAtTime(this.sfxVol * 0.5, this.ctx.currentTime, 0.1);
      this.ambient?.gain.setTargetAtTime(this.sfxVol * 0.5, this.ctx.currentTime, 0.3);
    }
    this.syncReverb();
  }

  /** Hall des Grafikprofils: aus (Niedrig), leicht (Hoch), voll (Ultra). Wirkt sofort. */
  setReverb(level: ReverbLevel): void {
    this.reverbLevel = level;
    this.syncReverb();
  }

  /**
   * Der 3,8-s-Faltungshall kostet Rechenzeit: Ein Bus speist ihn nur, wenn das Profil es vorsieht
   * (reverbRouting); die Umgebung zusätzlich nur, wenn sie hörbar ist (Effektlautstärke > 0).
   */
  private syncReverb() {
    if (!this.reverb || !this.music || !this.sfx || !this.ambient) return;
    const r = reverbRouting(this.reverbLevel);
    const want = { music: r.music, sfx: r.sfx, ambient: r.ambient && this.sfxVol > 0 };
    const buses = { music: this.music, sfx: this.sfx, ambient: this.ambient };
    for (const k of ['music', 'sfx', 'ambient'] as const) {
      if (want[k] === this.sends[k]) continue;
      try {
        if (want[k]) buses[k].connect(this.reverb);
        else buses[k].disconnect(this.reverb);
        this.sends[k] = want[k];
      } catch { /* nie werfen */ }
    }
    if (this.wet && this.ctx) this.wet.gain.setTargetAtTime(r.wet, this.ctx.currentTime, 0.2);
  }

  /** Speist der Umgebungsbus gerade den Hall? – für Tests. */
  ambientReverb(): boolean {
    return this.sends.ambient;
  }

  /** Welche Busse speisen gerade den Hall? – für Tests. */
  reverbSends(): { music: boolean; sfx: boolean; ambient: boolean } {
    return { ...this.sends };
  }

  /** Aktuelle Pegel der Welt-Busse (Musik, Umgebung) – für Tests. */
  busLevels(): { music: number; ambient: number } {
    return { music: this.music?.gain.value ?? 0, ambient: this.ambient?.gain.value ?? 0 };
  }

  async unlock() {
    try {
      const ctx = this.ensure();
      if (ctx && ctx.state === 'suspended') await ctx.resume();
      // Vor der ersten Geste gewünschter Weltklang startet jetzt; ein pausierter läuft weiter.
      if (ctx && this.wanted && !this.world) this.buildWorld();
      else this.world?.resume();
      if (ctx && ctx.state === 'running') for (const cb of [...this.runningListeners]) { try { cb(); } catch { /* nie werfen */ } }
    } catch {
      /* Audio ist Zierde: niemals das Spiel stören */
    }
  }

  /** Zustand des Audiokontexts ('none' = noch keiner angelegt) – Tests (App-Wechsel hält ihn an, Task 26). */
  contextState(): AudioContextState | 'none' {
    return this.ctx?.state ?? 'none';
  }

  /** Hintergrund (visibilitychange: hidden): Kontext anhalten und die Planungs-Timer der Welt löschen. */
  suspend() {
    try { this.world?.pause(); } catch { /* nie werfen */ }
    void this.ctx?.suspend().catch(() => undefined);
  }

  private pad(freqs: number[], start: number, dur: number) {
    const ctx = this.ctx!;
    freqs.forEach((f, i) => {
      const osc = ctx.createOscillator();
      osc.type = i % 2 ? 'triangle' : 'sawtooth';
      osc.frequency.value = f;
      osc.detune.value = (i - 1.5) * 6;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(380, start);
      filter.frequency.linearRampToValueAtTime(900, start + dur * 0.5);
      filter.frequency.linearRampToValueAtTime(420, start + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, start);
      g.gain.linearRampToValueAtTime(0.06, start + dur * 0.35);
      g.gain.linearRampToValueAtTime(0, start + dur);
      osc.connect(filter).connect(g).connect(this.music!);
      osc.start(start);
      osc.stop(start + dur + 0.1);
    });
  }

  private bell(freq: number, start: number, gainValue = 0.08, out?: GainNode) {
    const ctx = this.ctx!;
    [1, 2.76, 5.4].forEach((ratio, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq * ratio;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, start);
      g.gain.linearRampToValueAtTime(gainValue / (i + 1), start + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 2.8 / (i + 1));
      osc.connect(g).connect(out ?? this.music!);
      osc.start(start);
      osc.stop(start + 3);
    });
  }

  /** Titelthema „Die Tore öffnen sich“ – 4 Akkorde à 8 s, Glockenmotiv darüber. */
  startTitleMusic() {
    this.stopWorld();
    const ctx = this.ensure();
    if (!ctx || this.timer !== null) return;
    const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
    const chords = [[50, 57, 62, 64, 69], [46, 53, 58, 62, 69], [43, 50, 55, 58, 65], [45, 52, 57, 61, 64]];
    const motif = [74, 76, 77, 81, 79, 76, 74, 72];
    const tick = () => {
      const t = ctx.currentTime + 0.05;
      const chord = chords[this.step % chords.length]!;
      this.pad(chord.map(hz), t, 8.6);
      const notes = this.step % 2 === 0 ? motif.slice(0, 4) : motif.slice(4);
      notes.forEach((n, i) => this.bell(hz(n), t + 1.2 + i * 1.6, 0.05));
      this.step++;
    };
    tick();
    this.timer = window.setInterval(tick, 8000);
  }

  stopMusic() {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
  }

  titlePlaying(): boolean {
    return this.timer !== null;
  }

  /**
   * Gebietsmusik und Umgebungsklang einer Karte (Werte `music`/`ambient` der Tiled-Karte).
   * Wechsel blendet über 1,5 s über; dieselbe Karte startet nicht neu. Vor der ersten
   * Nutzergeste wird nur gemerkt und bei der Geste gestartet. Wirft nie.
   */
  startWorld(music: string, ambient: string): void {
    try {
      this.stopMusic();
      const same = this.wanted && this.wanted.music === music && this.wanted.ambient === ambient;
      this.wanted = { music, ambient };
      // Im Kampf nur merken: der Weltklang kehrt mit leaveBattle zurück.
      if (this.inBattle) return;
      if (same && this.world && this.playingQuality === this.worldQuality) return;
      this.fadeOutWorld();
      if (!recipeKeyFor(music, ambient)) return;
      if (!this.ctx) { this.armGesture(); return; }
      this.buildWorld();
    } catch {
      /* Audio ist Zierde: niemals das Spiel stören */
    }
  }

  /** Beendet den Weltklang (Ausblendung 1,5 s, danach werden alle Knoten getrennt). */
  stopWorld(): void {
    this.wanted = null;
    this.disarmGesture();
    try { this.fadeOutWorld(); } catch { /* nie werfen */ }
  }

  /** Qualität der Umgebung (Profil Niedrig halbiert die Schichten); wirkt beim nächsten startWorld (auch für dieselbe Karte). */
  setAmbienceQuality(q: 'low' | 'high'): void {
    this.worldQuality = q;
  }

  worldState(): { music: string | null; ambient: string | null; recipe: AmbientKey | null; playing: boolean } {
    const w = this.wanted;
    return { music: w?.music ?? null, ambient: w?.ambient ?? null, recipe: w ? recipeKeyFor(w.music, w.ambient) : null, playing: !!this.world };
  }

  /**
   * Kampfbeginn: Weltklang ausblenden (gewünschte Karte bleibt gemerkt). Die Kampfmusik spielt combatAudio über den
   * Musikbus. Wirft nie.
   */
  enterBattle(): void {
    this.inBattle = true;
    try { this.fadeOutWorld(); } catch { /* nie werfen */ }
  }

  /** Kampfende: Weltklang der gemerkten Karte wieder einblenden. Wirft nie. */
  leaveBattle(): void {
    if (!this.inBattle) return;
    this.inBattle = false;
    try {
      if (this.wanted && !this.world && this.ctx) this.buildWorld();
    } catch { /* nie werfen */ }
  }

  /** Meldung nach jedem unlock mit laufendem Kontext (erste Geste, Rückkehr aus dem Hintergrund). */
  onRunning(cb: () => void): () => void {
    this.runningListeners.add(cb);
    return () => { this.runningListeners.delete(cb); };
  }

  battleActive(): boolean {
    return this.inBattle;
  }

  /**
   * Ausgänge für die Kampfklänge: Kontext und Bus (Musik oder Effekte) samt aktueller Lautstärke (0–1).
   * null, solange kein laufender Kontext existiert (vor der ersten Geste, ohne WebAudio, im Hintergrund).
   */
  output(): { ctx: BaseAudioContext; bus: (kind: 'sfx' | 'music') => AudioNode; volume: (kind: 'sfx' | 'music') => number } | null {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.sfx || !this.music) return null;
    const sfx = this.sfx, music = this.music;
    return {
      ctx,
      bus: (kind) => (kind === 'music' ? music : sfx),
      volume: (kind) => (kind === 'music' ? this.musicVol : this.sfxVol),
    };
  }

  private buildWorld() {
    const ctx = this.ctx;
    if (!ctx || !this.wanted || !this.music || !this.ambient || this.inBattle) return;
    this.world = startWorldSound(ctx, { music: this.music, ambient: this.ambient }, this.wanted.music, this.wanted.ambient, { quality: this.worldQuality });
    this.playingQuality = this.worldQuality;
  }

  private fadeOutWorld() {
    this.world?.fadeOut(CROSSFADE_S);
    this.world = null;
  }

  private armGesture() {
    if (this.gestureArmed || typeof window === 'undefined') return;
    this.gestureArmed = true;
    GESTURES.forEach((ev) => window.addEventListener(ev, this.onGesture, { passive: true }));
  }

  private disarmGesture() {
    if (!this.gestureArmed) return;
    this.gestureArmed = false;
    GESTURES.forEach((ev) => window.removeEventListener(ev, this.onGesture));
  }

  /** Kurzer, magischer UI-Klang. */
  click(kind: 'confirm' | 'soft' | 'error' = 'soft') {
    const ctx = this.ctx;
    if (!ctx || !this.sfx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    if (kind === 'error') {
      this.bell(196, t, 0.07, this.sfx);
      this.bell(185, t + 0.08, 0.06, this.sfx);
    } else if (kind === 'confirm') {
      this.bell(880, t, 0.07, this.sfx);
      this.bell(1318.5, t + 0.07, 0.05, this.sfx);
    } else {
      this.bell(1046.5, t, 0.035, this.sfx);
    }
  }
}

export const audio = new AudioEngine();
