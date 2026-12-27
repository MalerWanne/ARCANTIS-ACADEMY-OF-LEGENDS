// Choreografie-Engine: führt einen geplanten Wiedergabeschritt (eventPlayer.ts, PlaybackItem) auf der Arena aus.
// Jede Schrittart (vfx/choreography.ts, STEP_KINDS) hat genau einen Runner in RUNNERS; die Szene stellt die
// Zeichenmittel (StepHost, umgesetzt in arenaFx.ts). Informationstragende Schritte (number, status_icon, banner)
// werden zur Treffer-Rückmeldung (feedback.ts) und erscheinen immer, unabhängig vom Grafikprofil; zusätzlich landen
// sie im DOM-Spiegel. Effekte nutzen nur Wirker/Ziel/Schule des `cast`-Ereignisses – nichts wird erfunden.
import { feedbackOf, type Feedback, type FeedbackMirror } from './feedback';
import type { PlaybackItem } from './eventPlayer';
import { rigCuesFor, type RigCue } from './playerBattleAnim';
import { FX_TEXTURE_NAMES, type MinorStepKind, type StepKind } from './vfx/choreography';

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
  /**
   * Art des Erscheinens: rise (Gate, aus dem Bodenportal), ascend (aus dem Eis empor), grow (aus Wurzeln wachsen), reach
   * (aus dem Riss schnellen), descend (gleitet aus dem Himmel herab, Phönix), unfold (klappt aus einer Linie auf, Uhr).
   */
  emerge?: SummonEmerge;
}

export type SummonEmerge = 'rise' | 'ascend' | 'grow' | 'reach' | 'descend' | 'unfold';
/** Licht der Arena während eines Signaturzaubers (STEP_VARIANTS light.mood). */
export type LightMood = 'frost' | 'storm' | 'verdant' | 'eclipse' | 'radiant' | 'cosmic' | 'stasis';
/** Kamerafahrt (camera_path.move). */
export type CameraMove = 'crane_up' | 'storm_sway' | 'dolly_in' | 'dutch_tilt' | 'sky_descend' | 'rift_pullback' | 'tick_push';
/** Beben (shake.pattern); ohne Angabe das gleichmäßige Wackeln der Gate-Zauber. */
export type ShakePattern = 'quake' | 'thunder' | 'rumble' | 'throb' | 'flare' | 'barrage' | 'shatter';
/** Trefferreaktion (hit_react.style); ohne Angabe das Zurückweichen der Gate-Zauber. */
export type HitStyle = 'freeze' | 'jolt' | 'entangle' | 'wither' | 'sear' | 'stagger' | 'stutter';

/**
 * Eingaben eines kleinen Zaubereffekts (Grund- und Zweitzauber, Elementarreaktionen; spellFx.ts). Alle Punkte stammen
 * aus Wirker und Ziel des Ereignisses; `slots` sind die betroffenen Figuren (Ziel, mit `all` dessen Seite, mit `foes`
 * die Gegner des Wirkers, mit `on: actor` der Wirker).
 */
export interface MinorFx {
  from: Point | null;
  to: Point | null;
  /** Körpermitte, Kopf und Fußpunkt je betroffener Figur (gleiche Reihenfolge wie `slots`). */
  targets: Point[];
  heads: Point[];
  feet: Point[];
  slots: number[];
  /** Anzahl der Teile (durch das Partikelbudget des Profils gedeckelt, nie unter der Mindestzahl der Art). */
  count: number;
  /** Größenfaktor (1 = Vorgabe der Art). */
  size: number;
  /** Spielart (sprout.mode, motes.mode, glyph.sigil …) oder null. */
  mode: string | null;
  /** bolt: Blitz springt von Ziel zu Ziel weiter. */
  chain: boolean;
  dur: number;
  style: FxStyle;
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
  shake(dur: number, intensity: number, pattern?: ShakePattern): void;
  darken(dur: number, alpha: number): void;
  slowmo(dur: number, factor: number): void;
  cameraFocus(at: Point, dur: number): void;
  cameraZoom(dur: number, factor: number): void;
  /** Klang eines Choreografieschritts (Cue-Schlüssel); `seq` = Cast, damit nichts doppelt erklingt. */
  sfx(sound: string, seq: number): void;
  hitReact(slot: number, dur: number, style?: HitStyle): void;
  /* Signaturzauber (Task 21) */
  /** Licht der ganzen Arena (Farbstimmung, Vignette), blendet ein und zum Ende aus. */
  light(mood: LightMood, dur: number, strength: number): void;
  /** Kamerafahrt um den Punkt `at` (nur bei Bewegung). */
  cameraPath(move: CameraMove, at: Point, dur: number): void;
  /** Der Boden gefriert: Eis breitet sich von `at` über den Kampfplatz aus (Radius in Einheiten). */
  iceFloor(at: Point, radius: number, dur: number, style: FxStyle): void;
  /** Eiskristalle brechen aus dem Boden: erupt = Büschel bei `from`, wave = Reihe von `from` bis `to`. */
  crystalSpikes(mode: 'erupt' | 'wave', from: Point, to: Point | null, count: number, dur: number, style: FxStyle): void;
  /** Eisblock schließt die Figur ein und zerspringt. */
  encase(slot: number, dur: number, style: FxStyle): void;
  /** Dunkle Gewitterwolken ziehen über die Arena (`count` Wolkenballen). */
  stormClouds(dur: number, count: number, style: FxStyle): void;
  /** Verzweigte Blitze aus den Wolken in die Ziele, dazu `extra` freie Entladungen. */
  lightning(targets: Point[], dur: number, extra: number, style: FxStyle): void;
  /** Sturmwirbel (Auge des Sturms) um `at`: Windbänder und Regen. */
  vortex(at: Point, radius: number, dur: number, count: number, style: FxStyle): void;
  /** Magische Wurzeln: weave = wachsen bei `from` empor, bind = schlängeln von `from` zu den Zielen und umschlingen sie. */
  roots(mode: 'weave' | 'bind', from: Point, targets: Point[], count: number, dur: number, style: FxStyle): void;
  /** Grüne Lebensenergie steigt überall aus dem Boden. */
  lifeBloom(dur: number, count: number, style: FxStyle): void;
  /** Schattenriss (Portal der Finsternis) bei `at`. */
  voidRift(at: Point, dur: number, scale: number, style: FxStyle): void;
  /** Schattenranken von `from` zu den Zielen, die sie in dunkle Magie hüllen. */
  shadowTendrils(from: Point, targets: Point[], count: number, dur: number, style: FxStyle): void;
  /* Signaturzauber (Task 22) */
  /** Lichtstrahlen fallen schräg von oben auf `at` und in die Arena (`count` Strahlenbündel). */
  sunRays(at: Point, count: number, dur: number, style: FxStyle): void;
  /** Magische Federn wirbeln spiralförmig um `at` empor und sinken dann schaukelnd herab. */
  featherStorm(at: Point, count: number, dur: number, style: FxStyle): void;
  /** Sturzflug des Phönix: goldene Feuerspur im Bogen von `from` nach `to`, Sonnenstoß und Federn am Ziel. */
  sunDive(from: Point, to: Point, dur: number, width: number, style: FxStyle): void;
  /** Sonnenring senkt sich auf die Figur (`slot`) und legt sich um sie (Heilung/Schild des Wirkers). */
  sunHalo(slot: number, dur: number, style: FxStyle): void;
  /**
   * Kosmischer Riss am Himmel über dem Bodenpunkt `base`: `lift` = Höhe zwischen Boden (0) und Unterkante der
   * Kampfleiste (1). Sternenfeld im Spalt, Nebelschein.
   */
  cosmicRift(base: Point, lift: number, dur: number, scale: number, style: FxStyle): void;
  /** Sternbild: Sterne über den Zielen, durch Linien verbunden (markiert die Einschlagpunkte). */
  constellation(points: Point[], dur: number, style: FxStyle): void;
  /** Sternenfragmente stürzen aus dem Riss (über `base`, Höhe `lift`) in die Ziele, dazu `count` freie Einschläge. */
  starFall(base: Point, lift: number, targets: Point[], count: number, dur: number, style: FxStyle): void;
  /** Druckwelle magischer Energie an jedem Einschlag. */
  novaRing(points: Point[], radius: number, dur: number, style: FxStyle): void;
  /** Zahnräder schweben drehend durch die Arena (`count`). */
  gearDrift(dur: number, count: number, style: FxStyle): void;
  /** Zeitfragmente: drift = schweben langsam durch die Arena, burst = schießen von `from` auf `to`. */
  timeShards(mode: 'drift' | 'burst', from: Point, to: Point | null, count: number, dur: number, style: FxStyle): void;
  /** Sprünge laufen über das Zifferblatt bei `at` (Radius in Einheiten), bis es zerbricht. */
  dialCrack(at: Point, radius: number, dur: number, style: FxStyle): void;
  /* Grund- und Zweitzauber, Elementarreaktionen (Task 23) */
  /** Kleiner Zaubereffekt einer Art aus MINOR_STEP_KINDS / REACTION_STEP_KINDS (spellFx.ts). */
  spellFx(kind: MinorStepKind, fx: MinorFx): void;
  /** Plätze derselben Seite wie `slot` (Flächenzauber: alle Gegner); ohne Angabe nur `slot`. */
  teamSlots?(slot: number): number[];
  /** Lebende Plätze der Gegenseite von `slot` (Zauber auf sich selbst, die zugleich alle Gegner treffen). */
  foeSlots?(slot: number): number[];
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
  slowMotion: boolean;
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
      const emerge = variant<SummonEmerge>(c.p.emerge, EMERGES) ?? 'rise';
      c.host.summonRig(c.item.seq, at, c.item.dur, {
        rig: c.p.rig, scale: clamp(num(c.p.scale) ?? 1, 0.3, 3), rise: clamp(num(c.p.rise) ?? 0, 0, c.item.dur), facing, emerge,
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
  shake: (c) => { if (c.cameraShake) c.host.shake(c.item.dur, clamp(num(c.p.intensity) ?? 0.004, 0, 0.03), variant<ShakePattern>(c.p.pattern, SHAKES)); },
  // Zeitlupe nur, wo das Grafikprofil sie erlaubt (Ultra; profileParams.slowMotion) – sie ist reine Inszenierung.
  slowmo: (c) => { if (c.slowMotion) c.host.slowmo(c.item.dur, clamp(num(c.p.factor) ?? 0.5, 0.2, 1)); },
  flash: (c) => c.host.flash(c.item.dur, clamp(num(c.p.alpha) ?? 0.3, 0, 0.6), c.style),
  darken: (c) => c.host.darken(c.item.dur, clamp(num(c.p.alpha) ?? 0.4, 0, 0.7)),
  sfx: (c) => { if (typeof c.p.sound === 'string' && c.p.sound !== '') c.host.sfx(c.p.sound, c.item.seq); },
  // Zeitmarke für den Planer (eventPlayer: Treffermoment); zur Laufzeit gibt es nichts zu zeichnen.
  wait_for_event: () => undefined,
  hit_react: (c) => {
    const style = variant<HitStyle>(c.p.style, HITS);
    for (const slot of targets(c)) c.host.hitReact(slot, c.item.dur, style);
  },
  light: (c) => { const mood = variant<LightMood>(c.p.mood, MOODS); if (mood) c.host.light(mood, c.item.dur, clamp(num(c.p.strength) ?? 0.5, 0, 0.8)); },
  camera_path: (c) => {
    const move = variant<CameraMove>(c.p.move, MOVES);
    const at = c.at('on', 'target', 'center');
    if (move && at) c.host.cameraPath(move, at, c.item.dur);
  },
  ice_floor: (c) => { const at = c.at('at', 'actor', 'foot'); if (at) c.host.iceFloor(at, clamp(num(c.p.radius) ?? 260, 40, 600), c.item.dur, c.style); },
  crystal_spikes: (c) => {
    const count = Math.min(c.particleBudget, Math.max(1, Math.floor(num(c.p.count) ?? 9)));
    if (c.p.mode === 'wave') {
      const a = typeof c.p.toward === 'number' ? between(c, c.p.toward) : c.at('from', 'actor', 'foot');
      const b = c.at('to', 'target', 'foot');
      if (a && b) c.host.crystalSpikes('wave', a, b, count, c.item.dur, c.style);
      return;
    }
    const at = typeof c.p.toward === 'number' ? between(c, c.p.toward) : c.at('at', 'target', 'foot');
    if (at) c.host.crystalSpikes('erupt', at, null, count, c.item.dur, c.style);
  },
  encase: (c) => { for (const slot of targets(c)) c.host.encase(slot, c.item.dur, c.style); },
  storm_clouds: (c) => c.host.stormClouds(c.item.dur, Math.min(c.particleBudget, Math.max(2, Math.floor(num(c.p.count) ?? 7))), c.style),
  lightning: (c) => {
    // ambient: nur freie Entladungen über der Arena (Vorspiel), keine Ziele.
    const pts = c.p.ambient === true ? [] : targets(c).flatMap((slot) => { const p = c.host.slotPoint(slot, 'center'); return p ? [p] : []; });
    c.host.lightning(pts, c.item.dur, Math.min(c.particleBudget, Math.max(0, Math.floor(num(c.p.extra) ?? 0))), c.style);
  },
  vortex: (c) => {
    const at = c.at('at', 'target', 'center');
    if (at) c.host.vortex(at, clamp(num(c.p.radius) ?? 120, 30, 400), c.item.dur, Math.min(c.particleBudget, Math.max(3, Math.floor(num(c.p.count) ?? 14))), c.style);
  },
  roots: (c) => {
    const count = Math.min(c.particleBudget, Math.max(1, Math.floor(num(c.p.count) ?? 6)));
    if (c.p.mode === 'bind') {
      const from = typeof c.p.toward === 'number' ? between(c, c.p.toward) : c.at('from', 'actor', 'foot');
      const pts = targets(c).flatMap((slot) => { const p = c.host.slotPoint(slot, 'foot'); return p ? [p] : []; });
      if (from && pts.length > 0) c.host.roots('bind', from, pts, count, c.item.dur, c.style);
      return;
    }
    const at = typeof c.p.toward === 'number' ? between(c, c.p.toward) : c.at('at', 'actor', 'foot');
    if (at) c.host.roots('weave', at, [], count, c.item.dur, c.style);
  },
  life_bloom: (c) => c.host.lifeBloom(c.item.dur, Math.min(c.particleBudget, Math.max(4, Math.floor(num(c.p.count) ?? 24))), c.style),
  void_rift: (c) => {
    const at = typeof c.p.toward === 'number' ? between(c, c.p.toward) : c.at('at', 'target', 'foot');
    if (at) c.host.voidRift(at, c.item.dur, clamp(num(c.p.scale) ?? 1, 0.2, 4), c.style);
  },
  shadow_tendrils: (c) => {
    const from = c.at('from', 'actor', 'center');
    const pts = targets(c).flatMap((slot) => { const p = c.host.slotPoint(slot, 'center'); return p ? [p] : []; });
    if (from && pts.length > 0) c.host.shadowTendrils(from, pts, Math.min(c.particleBudget, Math.max(1, Math.floor(num(c.p.count) ?? 5))), c.item.dur, c.style);
  },
  sun_rays: (c) => {
    const at = typeof c.p.toward === 'number' ? between(c, c.p.toward) : c.at('at', 'actor', 'foot');
    if (at) c.host.sunRays(at, budget(c, c.p.count, 5, 2), c.item.dur, c.style);
  },
  feather_storm: (c) => {
    const at = typeof c.p.toward === 'number' ? between(c, c.p.toward) : c.at('at', 'actor', 'center');
    if (at) c.host.featherStorm(at, budget(c, c.p.count, 18, 3), c.item.dur, c.style);
  },
  sun_dive: (c) => { const a = c.at('from', 'actor', 'center'), b = c.at('to', 'target', 'center'); if (a && b) c.host.sunDive(a, b, c.item.dur, clamp(num(c.p.width) ?? 22, 4, 80), c.style); },
  sun_halo: (c) => { const slot = c.p.on === 'target' ? c.target : c.actor; if (slot !== null) c.host.sunHalo(slot, c.item.dur, c.style); },
  // Riss am Himmel: über dem Bodenpunkt zwischen Wirker und Ziel (toward); die Höhe rechnet die Effektschicht aus.
  cosmic_rift: (c) => c.host.cosmicRift(between(c, num(c.p.toward) ?? 0.6), clamp(num(c.p.lift) ?? 0.7, 0, 1), c.item.dur, clamp(num(c.p.scale) ?? 1, 0.2, 4), c.style),
  constellation: (c) => {
    const pts = targets(c).flatMap((slot) => { const p = c.host.slotPoint(slot, 'head'); return p ? [p] : []; });
    if (pts.length > 0) c.host.constellation(pts, c.item.dur, c.style);
  },
  star_fall: (c) => {
    // Ziele am Fußpunkt: die Fragmente schlagen vor den Figuren in den Boden ein.
    const pts = targets(c).flatMap((slot) => { const p = c.host.slotPoint(slot, 'foot'); return p ? [p] : []; });
    c.host.starFall(between(c, num(c.p.toward) ?? 0.6), clamp(num(c.p.lift) ?? 0.7, 0, 1), pts, budget(c, c.p.extra, 6, 0), c.item.dur, c.style);
  },
  nova_ring: (c) => {
    const pts = targets(c).flatMap((slot) => { const p = c.host.slotPoint(slot, 'foot'); return p ? [p] : []; });
    if (pts.length > 0) c.host.novaRing(pts, clamp(num(c.p.radius) ?? 120, 30, 400), c.item.dur, c.style);
  },
  gear_drift: (c) => c.host.gearDrift(c.item.dur, budget(c, c.p.count, 8, 2), c.style),
  time_shards: (c) => {
    const count = budget(c, c.p.count, 10, 2);
    if (c.p.mode === 'burst') {
      const from = c.at('from', 'actor', 'center'), to = c.at('to', 'target', 'center');
      if (from && to) c.host.timeShards('burst', from, to, count, c.item.dur, c.style);
      return;
    }
    c.host.timeShards('drift', c.host.center(), null, count, c.item.dur, c.style);
  },
  dial_crack: (c) => { const at = c.at('at', 'actor', 'center'); if (at) c.host.dialCrack(at, clamp(num(c.p.radius) ?? 60, 10, 300), c.item.dur, c.style); },
  bolt: minor('bolt', 3, 1),
  slash: minor('slash', 2, 1),
  drain: minor('drain', 10, 3),
  sky_beam: minor('sky_beam', 6, 1),
  glyph: minor('glyph', 1, 1),
  ripple: minor('ripple', 3, 2),
  cage: minor('cage', 3, 2),
  sweep: minor('sweep', 10, 3),
  sprout: minor('sprout', 8, 3),
  volley: minor('volley', 4, 2),
  motes: minor('motes', 12, 3),
  wildfire_leap: minor('wildfire_leap', 8, 2),
  crystal_burst: minor('crystal_burst', 10, 4),
  stun_stars: minor('stun_stars', 5, 3),
  eclipse: minor('eclipse', 6, 2),
  siphon: minor('siphon', 12, 4),
  spacetime_tear: minor('spacetime_tear', 8, 3),
  skew_marks: minor('skew_marks', 3, 2),
  number: (c) => feedback(c),
  status_icon: (c) => feedback(c),
  banner: (c) => {
    // Ein Banner aus einer Choreografie (info: false) trägt nur seinen eigenen Text; Banner aus Ereignissen ebenso.
    // „Besiegt“ (anchored) steht über der besiegten Figur statt in der Mitte – dort läge es z. B. auf dem Kopf des
    // sich auflösenden Feuerwyrms.
    if (typeof c.p.text !== 'string' || c.p.text === '') return;
    // Von der Bossbühne gezeichnet (Phasenband, bossFx.ts): kein zweites, kleines Banner darüber.
    if (c.item.info && c.p.staged === true) return;
    const slot = c.item.info && c.p.anchored === true ? num(c.p.slot) : null;
    const at = slot === null ? null : c.host.slotPoint(slot, 'foot');
    c.host.banner(c.p.text, c.item.dur, at ? at.x : null);
  },
};

const SHAKES: readonly ShakePattern[] = ['quake', 'thunder', 'rumble', 'throb', 'flare', 'barrage', 'shatter'];
const HITS: readonly HitStyle[] = ['freeze', 'jolt', 'entangle', 'wither', 'sear', 'stagger', 'stutter'];
const MOODS: readonly LightMood[] = ['frost', 'storm', 'verdant', 'eclipse', 'radiant', 'cosmic', 'stasis'];
const MOVES: readonly CameraMove[] = ['crane_up', 'storm_sway', 'dolly_in', 'dutch_tilt', 'sky_descend', 'rift_pullback', 'tick_push'];
const EMERGES: readonly SummonEmerge[] = ['rise', 'ascend', 'grow', 'reach', 'descend', 'unfold'];

/**
 * Anzahl der Teile eines Signaturschritts: `params[name]` (Vorgabe `fallback`), gedeckelt durch das Partikelbudget des
 * Grafikprofils (BattleScene: min(48, particles / 4) → Niedrig 3, Hoch 15, Ultra 30), aber nie unter `floor` – bei
 * reduzierter Bewegung ist das Budget 0, die Formen sollen dann still eingeblendet trotzdem erscheinen.
 */
function budget(c: RunCtx, v: unknown, fallback: number, floor: number): number {
  return Math.max(floor, Math.min(c.particleBudget, Math.max(0, Math.floor(num(v) ?? fallback))));
}

/** Benannte Spielart aus den Parametern (vom Parser geprüft); unbekannt → undefined. */
function variant<T extends string>(v: unknown, allowed: readonly T[]): T | undefined {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : undefined;
}

/**
 * Ziel des Casts; mit `all: true` alle Figuren seiner Seite (Flächenzauber), mit `on: "actor"` der Wirker statt des
 * Ziels, mit `foes: true` alle Gegner des Wirkers (Lebensfunke heilt sich und trifft alle Gegner). Nur Plätze aus dem
 * Ereignis.
 */
function targets(c: RunCtx): number[] {
  if (c.p.foes === true) {
    if (c.actor === null) return [];
    return c.host.foeSlots ? c.host.foeSlots(c.actor) : (c.target !== null && c.target !== c.actor ? [c.target] : []);
  }
  const base = c.p.on === 'actor' ? c.actor : c.target;
  if (base === null) return [];
  if (c.p.all !== true || !c.host.teamSlots) return [base];
  const team = c.host.teamSlots(base);
  return team.includes(base) ? team : [base, ...team];
}

/** Runner eines kleinen Zaubereffekts: Punkte aus Wirker/Ziel, Anzahl im Partikelbudget (mindestens `floor`). */
function minor(kind: MinorStepKind, fallback: number, floor: number): Runner {
  return (c) => {
    const slots = targets(c);
    const pts = (a: Anchor) => slots.flatMap((slot) => { const p = c.host.slotPoint(slot, a); return p ? [p] : []; });
    const mode = typeof c.p.mode === 'string' ? c.p.mode : typeof c.p.sigil === 'string' ? c.p.sigil : null;
    c.host.spellFx(kind, {
      from: c.at('from', 'actor', 'center'), to: c.at('to', 'target', 'center'),
      targets: pts('center'), heads: pts('head'), feet: pts('foot'), slots,
      count: budget(c, c.p.count, fallback, floor), size: clamp(num(c.p.size) ?? 1, 0.2, 3), mode, chain: c.p.chain === true,
      dur: c.item.dur, style: c.style,
    });
  };
}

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
  /** Zeitlupe erlaubt (Grafikprofil, profileParams.slowMotion); ohne Angabe ja. */
  slowMotion?: boolean;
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
      slowMotion: this.opts.slowMotion ?? true,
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

/**
 * Wirker/Ziel/Schule je Cast aus den Ereignissen (nur Payload, keine Annahmen). Reaktionen zählen wie ein Cast: ihre
 * Inszenierung (vfx/reaction.*.json) läuft unter der `seq` des `reaction`-Ereignisses, Wirker = erster Beitragende.
 */
export function castsOf(events: readonly { seq: number; type: string; payload: Record<string, unknown> }[]): Map<number, CastInfo> {
  const out = new Map<number, CastInfo>();
  for (const e of events) {
    if (e.type === 'reaction') {
      const by = Array.isArray(e.payload?.contributors) ? num(e.payload.contributors[0]) : null;
      out.set(e.seq, { actor: by, target: num(e.payload?.target), school: null });
      continue;
    }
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
