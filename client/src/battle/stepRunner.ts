// Choreografie-Engine: führt einen geplanten Wiedergabeschritt (eventPlayer.ts, PlaybackItem) auf der Arena aus.
// Jede Schrittart (vfx/choreography.ts, STEP_KINDS) hat genau einen Runner in RUNNERS; die Szene stellt die
// Zeichenmittel (StepHost, umgesetzt in arenaFx.ts). Informationstragende Schritte (number, status_icon, banner)
// werden zur Treffer-Rückmeldung (feedback.ts) und erscheinen immer, unabhängig vom Grafikprofil; zusätzlich landen
// sie im DOM-Spiegel. Effekte nutzen nur Wirker/Ziel/Schule des `cast`-Ereignisses – nichts wird erfunden.
import { feedbackOf, type Feedback, type FeedbackMirror } from './feedback';
import type { PlaybackItem } from './eventPlayer';
import { rigCuesFor, type RigCue } from './playerBattleAnim';
import { FX_TEXTURE_NAMES, type StepKind } from './vfx/choreography';

export type { Tone } from './feedback';

export interface Point { x: number; y: number }

/**
 * Bezugspunkt an einer Figur: über dem Kopf (Zielmarker), Oberkörper (Treffer-Rückmeldung: steigt bis zum Kopf, nicht
 * über das Namensschild), Körpermitte (Geschosse), Fußpunkt (Bodeneffekte).
 */
export type Anchor = 'head' | 'upper' | 'center' | 'foot';

/**
 * Farbe eines Effekts: `params.color` (#rrggbb) der Choreografie, sonst die Schule des Zaubers; `texture` = gemalte
 * Effekttextur (`fx:<name>`, vom Parser auf FX_TEXTURE_NAMES geprüft), null = prozedural.
 */
export interface FxStyle { color: string | null; school: string | null; texture?: string | null }

/** Auftritt einer Beschwörung (Schritt `summon` mit `params.rig`). */
export interface SummonSpec {
  /** Rig-Schlüssel (summonManifest.ts). */
  rig: string;
  /** Maßstab relativ zur Figurengröße des Rigs. */
  scale: number;
  /** Dauer des Emporsteigens in ms (≤ dur). */
  rise: number;
  /** Blickrichtung: 1 = nach rechts (Rig-Vorgabe), −1 = gespiegelt (Wirker steht rechts). */
  facing: 1 | -1;
}

/** Was die Szene zum Zeichnen anbietet (arenaFx.ts; in Tests ein Protokoll). */
export interface StepHost {
  /** Bildpunkt an einer Figur (slot), null bei unbekanntem Platz. */
  slotPoint(slot: number, anchor?: Anchor): Point | null;
  /** Bühnenmitte (für Schritte ohne Wirker/Ziel). */
  center(): Point;
  /** Treffer-Rückmeldung über einer Figur (at) oder, ohne Platz, als Banner. */
  feedback(fb: Feedback, at: Point | null, dur: number): void;
  /** Banner unter der Kampfleiste; `x` (Leinwandpixel) = über dieser Spalte statt in der Mitte. */
  banner(text: string, dur: number, x?: number | null): void;
  ring(at: Point, dur: number, scale: number, style: FxStyle): void;
  projectile(from: Point, to: Point, dur: number, style: FxStyle): void;
  beam(from: Point, to: Point, dur: number, width: number, style: FxStyle): void;
  particles(at: Point, count: number, dur: number, style: FxStyle): void;
  area(at: Point, radius: number, dur: number, style: FxStyle): void;
  /** Portal; `flat` = glühendes Bodenportal auf dem Kampfplatz (für Beschwörungen). */
  portal(at: Point, dur: number, scale: number, style: FxStyle, flat?: boolean): void;
  summonFx(at: Point, dur: number, style: FxStyle): void;
  /** Beschwörung als Teile-Rig zu einem Cast (`seq`): steigt auf, bleibt `dur` ms, wird dann entfernt. */
  summonRig(seq: number, at: Point, dur: number, spec: SummonSpec, style: FxStyle): void;
  /** Bewegung der Beschwörung des Casts, auf `dur` ms gestreckt; ohne Beschwörung nichts. */
  summonAnim(seq: number, anim: string, dur: number): void;
  /** Punkt an der Beschwörung des Casts (Kopf = Maul, Leib = Mitte); null ohne Beschwörung. */
  summonPoint(seq: number, part: 'head' | 'body'): Point | null;
  /** Flammenatem/Strahl aus gemalten Zungen entlang der Bahn von → nach. */
  breath(from: Point, to: Point, dur: number, width: number, style: FxStyle): void;
  /** `count` Splitter fliegen von außen zusammen und bilden eine Kuppel um `at` (Radius in Einheiten). */
  converge(at: Point, count: number, radius: number, dur: number, style: FxStyle): void;
  groundEffect(at: Point, radius: number, dur: number, style: FxStyle): void;
  flash(dur: number, alpha: number, style: FxStyle): void;
  shake(dur: number, intensity: number): void;
  darken(dur: number, alpha: number): void;
  slowmo(dur: number, factor: number): void;
  cameraFocus(at: Point, dur: number): void;
  cameraZoom(dur: number, factor: number): void;
  /** Klang eines Choreografieschritts (Cue-Schlüssel); `seq` = Cast, damit nichts doppelt erklingt. */
  sfx(sound: string, seq: number): void;
  hitReact(slot: number, dur: number): void;
  wait(ms: number): Promise<void>;
  /** Animation der Figuren (Rig) zu einem Ereignis: Wirken, Treffer, Heilung, Niederlage, Statusfarbe, Ergebnis. */
  rigCue?(cue: RigCue): void;
}

/** Wirker, Ziel und Schule eines Zaubers (aus dem `cast`-Ereignis), über die `seq` des Casts gefunden. */
export interface CastInfo { actor: number | null; target: number | null; school?: string | null }

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const COLOR = /^#[0-9a-f]{6}$/i;

interface RunCtx {
  item: PlaybackItem;
  host: StepHost;
  p: Record<string, unknown>;
  style: FxStyle;
  /** Punkt aus `params[name]` (actor | target | center | summon), sonst die Vorgabe der Schrittart. */
  at(name: string, fallback: 'actor' | 'target', anchor?: Anchor): Point | null;
  actor: number | null;
  target: number | null;
  cameraShake: boolean;
  particleBudget: number;
}

type Runner = (c: RunCtx) => void;

/** Ein Runner je Schrittart (vollständig: der Typ erzwingt jede Art aus STEP_KINDS). */
export const RUNNERS: { readonly [K in StepKind]: Runner } = {
  rune_circle: (c) => { const at = c.at('at', 'actor', 'foot'); if (at) c.host.ring(at, c.item.dur, clamp(num(c.p.scale) ?? 1, 0.2, 4), c.style); },
  camera_focus: (c) => { const at = c.at('on', 'target', 'center'); if (at) c.host.cameraFocus(at, c.item.dur); },
  camera_zoom: (c) => c.host.cameraZoom(c.item.dur, clamp(num(c.p.zoom) ?? 1.15, 1, 1.6)),
  particles: (c) => {
    const at = c.at('at', 'target', 'center');
    const count = Math.min(c.particleBudget, Math.max(0, Math.floor(num(c.p.burst) ?? 12)));
    if (at && count > 0) c.host.particles(at, count, c.item.dur, c.style);
  },
  projectile: (c) => { const a = c.at('from', 'actor', 'center'), b = c.at('to', 'target', 'center'); if (a && b) c.host.projectile(a, b, c.item.dur, c.style); },
  beam: (c) => { const a = c.at('from', 'actor', 'center'), b = c.at('to', 'target', 'center'); if (a && b) c.host.beam(a, b, c.item.dur, clamp(num(c.p.width) ?? 10, 2, 40), c.style); },
  area: (c) => { const at = c.at('at', 'target', 'foot'); if (at) c.host.area(at, clamp(num(c.p.radius) ?? 90, 20, 400), c.item.dur, c.style); },
  portal: (c) => {
    const flat = c.p.flat === true;
    const at = typeof c.p.toward === 'number' ? between(c, c.p.toward) : c.at('at', 'target', flat ? 'foot' : 'center');
    if (at) c.host.portal(at, c.item.dur, clamp(num(c.p.scale) ?? 1, 0.2, 4), c.style, flat);
  },
  summon: (c) => {
    if (typeof c.p.rig === 'string') {
      // Platz zwischen Wirker und Ziel (toward 0 = beim Wirker, 1 = beim Ziel), am Boden.
      const a = c.actor === null ? null : c.host.slotPoint(c.actor, 'foot');
      const b = c.target === null ? null : c.host.slotPoint(c.target, 'foot');
      const at = between(c, num(c.p.toward) ?? 0.3);
      const facing: 1 | -1 = a && b && b.x < a.x ? -1 : 1;
      c.host.summonRig(c.item.seq, at, c.item.dur, {
        rig: c.p.rig, scale: clamp(num(c.p.scale) ?? 1, 0.3, 3), rise: clamp(num(c.p.rise) ?? 0, 0, c.item.dur), facing,
      }, c.style);
      return;
    }
    const at = c.at('at', 'actor', 'foot'); if (at) c.host.summonFx(at, c.item.dur, c.style);
  },
  summon_anim: (c) => { if (typeof c.p.anim === 'string') c.host.summonAnim(c.item.seq, c.p.anim, c.item.dur); },
  breath: (c) => { const a = c.at('from', 'actor', 'center'), b = c.at('to', 'target', 'center'); if (a && b) c.host.breath(a, b, c.item.dur, clamp(num(c.p.width) ?? 26, 4, 80), c.style); },
  converge: (c) => {
    const at = c.at('at', 'actor', 'center');
    const count = Math.min(c.particleBudget, Math.max(0, Math.floor(num(c.p.count) ?? 10)));
    if (at && count > 0) c.host.converge(at, count, clamp(num(c.p.radius) ?? 70, 20, 300), c.item.dur, c.style);
  },
  ground_effect: (c) => { const at = c.at('at', 'target', 'foot'); if (at) c.host.groundEffect(at, clamp(num(c.p.radius) ?? 70, 20, 400), c.item.dur, c.style); },
  shake: (c) => { if (c.cameraShake) c.host.shake(c.item.dur, clamp(num(c.p.intensity) ?? 0.004, 0, 0.03)); },
  slowmo: (c) => c.host.slowmo(c.item.dur, clamp(num(c.p.factor) ?? 0.5, 0.2, 1)),
  flash: (c) => c.host.flash(c.item.dur, clamp(num(c.p.alpha) ?? 0.3, 0, 0.6), c.style),
  darken: (c) => c.host.darken(c.item.dur, clamp(num(c.p.alpha) ?? 0.4, 0, 0.7)),
  sfx: (c) => { if (typeof c.p.sound === 'string' && c.p.sound !== '') c.host.sfx(c.p.sound, c.item.seq); },
  // Zeitmarke für den Planer (eventPlayer: Treffermoment); zur Laufzeit gibt es nichts zu zeichnen.
  wait_for_event: () => undefined,
  hit_react: (c) => { if (c.target !== null) c.host.hitReact(c.target, c.item.dur); },
  number: (c) => feedback(c),
  status_icon: (c) => feedback(c),
  banner: (c) => {
    // Ein Banner aus einer Choreografie (info: false) trägt nur seinen eigenen Text; Banner aus Ereignissen ebenso.
    // „Besiegt“ (anchored) steht über der besiegten Figur statt in der Mitte – dort läge es z. B. auf dem Kopf des
    // sich auflösenden Feuerwyrms.
    if (typeof c.p.text !== 'string' || c.p.text === '') return;
    const slot = c.item.info && c.p.anchored === true ? num(c.p.slot) : null;
    const at = slot === null ? null : c.host.slotPoint(slot, 'foot');
    c.host.banner(c.p.text, c.item.dur, at ? at.x : null);
  },
};

/** Bodenpunkt zwischen Wirker (k = 0) und Ziel (k = 1); fehlt einer, der andere, sonst die Bühnenmitte. */
function between(c: RunCtx, k: number): Point {
  const a = c.actor === null ? null : c.host.slotPoint(c.actor, 'foot');
  const b = c.target === null ? null : c.host.slotPoint(c.target, 'foot');
  const t = clamp(k, 0, 1);
  if (a && b) return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  return a ?? b ?? c.host.center();
}

function feedback(c: RunCtx): void {
  const fb = feedbackOf(c.item);
  if (!fb) return;
  c.host.feedback(fb, fb.slot === null ? null : c.host.slotPoint(fb.slot, 'upper'), c.item.dur);
}

export interface StepRunnerOptions {
  cameraShake: boolean;
  /** Obergrenze für Partikel je Schritt (Grafikprofil); Standard 48. */
  particleBudget?: number;
  /** DOM-Spiegel der Rückmeldungen (Tests, Bildschirmleser). */
  mirror?: FeedbackMirror | null;
}

export class StepRunner {
  private casts = new Map<number, CastInfo>();
  private types = new Map<number, string>();

  constructor(private readonly host: StepHost, private readonly opts: StepRunnerOptions) {}

  /** Wirker/Ziel je Cast-`seq` für die Choreografieschritte der folgenden Wiedergabe. */
  setCasts(casts: Map<number, CastInfo>): void {
    this.casts = casts;
  }

  /** Ereignistyp je `seq` (für die Animationen der Figuren). */
  setEventTypes(types: Map<number, string>): void {
    this.types = types;
  }

  /** Spielt den Schritt; erfüllt sich nach seiner Dauer (auch wenn nichts zu zeichnen war). */
  run(item: PlaybackItem): Promise<void> {
    try {
      if (item.info) {
        const fb = feedbackOf(item);
        if (fb) this.opts.mirror?.push(fb);
      }
      this.draw(item);
      if (item.info && this.host.rigCue) for (const cue of rigCuesFor(item, this.types.get(item.seq))) this.host.rigCue(cue);
    } catch {
      // Ein Zeichenfehler darf den Ablauf nie anhalten: der Zustand steht ohnehin im HUD und im Spiegel.
    }
    return this.host.wait(Math.max(0, item.dur));
  }

  private draw(item: PlaybackItem): void {
    const p = item.params;
    const cast = this.casts.get(item.seq);
    const actor = cast?.actor ?? null, target = cast?.target ?? null;
    const host = this.host;
    const ctx: RunCtx = {
      item, host, p, actor, target,
      style: {
        color: typeof p.color === 'string' && COLOR.test(p.color) ? p.color : null, school: cast?.school ?? null,
        texture: typeof p.texture === 'string' && (FX_TEXTURE_NAMES as readonly string[]).includes(p.texture) ? `fx:${p.texture}` : null,
      },
      cameraShake: this.opts.cameraShake,
      particleBudget: Math.max(0, Math.floor(this.opts.particleBudget ?? 48)),
      at: (name, fallback, anchor = 'center') => {
        const which = p[name] === 'actor' || p[name] === 'target' || p[name] === 'center' || p[name] === 'summon' ? p[name] : fallback;
        if (which === 'center') return host.center();
        // Beschwörung: Maul (Kopf) für Atem und Geschosse, sonst die Leibmitte; ohne Beschwörung der Wirker.
        if (which === 'summon') return host.summonPoint(item.seq, name === 'from' ? 'head' : 'body') ?? (actor === null ? null : host.slotPoint(actor, anchor));
        const slot = which === 'actor' ? actor : target;
        return slot === null ? null : host.slotPoint(slot, anchor);
      },
    };
    RUNNERS[item.kind](ctx);
  }
}

/** Wirker/Ziel/Schule je Cast aus den Ereignissen (nur Payload, keine Annahmen). */
export function castsOf(events: readonly { seq: number; type: string; payload: Record<string, unknown> }[]): Map<number, CastInfo> {
  const out = new Map<number, CastInfo>();
  for (const e of events) {
    if (e.type !== 'cast') continue;
    const school = e.payload?.school;
    out.set(e.seq, { actor: num(e.payload?.actor), target: num(e.payload?.target), school: typeof school === 'string' && school !== '' ? school : null });
  }
  return out;
}

/** Ereignistyp je `seq`. */
export function eventTypesOf(events: readonly { seq: number; type: string }[]): Map<number, string> {
  return new Map(events.map((e) => [e.seq, e.type]));
}
