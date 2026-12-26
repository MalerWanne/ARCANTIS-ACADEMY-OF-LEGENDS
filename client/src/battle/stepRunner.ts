// Führt einen geplanten Wiedergabeschritt (eventPlayer.ts, PlaybackItem) auf der Arena aus. Die Darstellung bleibt
// hier schlicht prozedural (Zahlen, Banner, Ring, Geschoss, Blitz, Trefferzucken); Task 13 vertieft sie. Jede
// informationstragende Art (number, status_icon, banner) erscheint immer, unabhängig vom Grafikprofil.
import type { PlaybackItem } from './eventPlayer';
import { rigCuesFor, type RigCue } from './playerBattleAnim';

export type Tone = 'essence' | 'hit' | 'miss' | 'crit' | 'damage' | 'heal' | 'absorb' | 'break' | 'resist' | 'status' | 'neutral';

export interface Point { x: number; y: number }

/** Was die Szene zum Zeichnen anbietet (BattleScene; in Tests ein Protokoll). */
export interface StepHost {
  /** Bildpunkt über dem Kopf einer Figur (slot), null bei unbekanntem Platz. */
  slotPoint(slot: number): Point | null;
  floatText(at: Point, text: string, tone: Tone, dur: number): void;
  banner(text: string, dur: number): void;
  ring(at: Point, dur: number, scale: number): void;
  projectile(from: Point, to: Point, dur: number): void;
  flash(dur: number, alpha: number): void;
  shake(dur: number, intensity: number): void;
  darken(dur: number, alpha: number): void;
  hitReact(slot: number, dur: number): void;
  wait(ms: number): Promise<void>;
  /** Animation der Figuren (Rig) zu einem Ereignis: Wirken, Treffer, Heilung, Niederlage, Statusfarbe, Ergebnis. */
  rigCue?(cue: RigCue): void;
}

/** Wirker und Ziel eines Zaubers (aus dem `cast`-Ereignis), über die `seq` des Casts gefunden. */
export interface CastInfo { actor: number | null; target: number | null }

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const TONES: ReadonlySet<string> = new Set<Tone>(['essence', 'hit', 'miss', 'crit', 'damage', 'heal', 'absorb', 'break', 'resist', 'status', 'neutral']);

const STATUS_TEXT = { add: '+', tick: '•', expire: '−' } as const;

export class StepRunner {
  private casts = new Map<number, CastInfo>();
  private types = new Map<number, string>();

  constructor(private readonly host: StepHost, private readonly opts: { cameraShake: boolean }) {}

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
      this.draw(item);
      if (item.info && this.host.rigCue) for (const cue of rigCuesFor(item, this.types.get(item.seq))) this.host.rigCue(cue);
    } catch {
      // Ein Zeichenfehler darf den Ablauf nie anhalten: der Zustand steht ohnehin im HUD.
    }
    return this.host.wait(Math.max(0, item.dur));
  }

  private point(slot: unknown): Point | null {
    const s = num(slot);
    return s === null ? null : this.host.slotPoint(s);
  }

  private draw(item: PlaybackItem): void {
    const p = item.params;
    const cast = this.casts.get(item.seq);
    const actor = cast?.actor ?? null, target = cast?.target ?? null;
    switch (item.kind) {
      case 'number': {
        const at = this.point(p.slot);
        const tone = typeof p.tone === 'string' && TONES.has(p.tone) ? (p.tone as Tone) : 'neutral';
        const text = typeof p.text === 'string' ? p.text : '';
        if (at && text) this.host.floatText(at, text, tone, item.dur);
        else if (text) this.host.banner(text, item.dur);
        break;
      }
      case 'status_icon': {
        const at = this.point(p.slot);
        const change = p.change === 'tick' || p.change === 'expire' ? p.change : 'add';
        const name = typeof p.label === 'string' && p.label !== '' ? p.label : 'Status';
        const label = `${STATUS_TEXT[change]} ${name}`;
        if (at) this.host.floatText(at, label, 'status', item.dur);
        break;
      }
      case 'banner':
        if (typeof p.text === 'string' && p.text !== '') this.host.banner(p.text, item.dur);
        break;
      case 'rune_circle': {
        const at = actor === null ? null : this.host.slotPoint(actor);
        if (at) this.host.ring(at, item.dur, num(p.scale) ?? 1);
        break;
      }
      case 'projectile':
      case 'beam': {
        const from = actor === null ? null : this.host.slotPoint(actor);
        const to = target === null ? null : this.host.slotPoint(target);
        if (from && to) this.host.projectile(from, to, item.dur);
        break;
      }
      case 'flash':
        this.host.flash(item.dur, num(p.alpha) ?? 0.3);
        break;
      case 'shake':
        if (this.opts.cameraShake) this.host.shake(item.dur, num(p.intensity) ?? 0.004);
        break;
      case 'darken':
        this.host.darken(item.dur, num(p.alpha) ?? 0.4);
        break;
      case 'hit_react':
        if (target !== null) this.host.hitReact(target, item.dur);
        break;
      default:
        // sfx, wait_for_event, camera_*, particles, area, portal, summon, ground_effect, slowmo: Task 11/13.
        break;
    }
  }
}

/** Wirker/Ziel je Cast aus den Ereignissen (nur Payload, keine Annahmen). */
export function castsOf(events: readonly { seq: number; type: string; payload: Record<string, unknown> }[]): Map<number, CastInfo> {
  const out = new Map<number, CastInfo>();
  for (const e of events) if (e.type === 'cast') out.set(e.seq, { actor: num(e.payload?.actor), target: num(e.payload?.target) });
  return out;
}

/** Ereignistyp je `seq`. */
export function eventTypesOf(events: readonly { seq: number; type: string }[]): Map<number, string> {
  return new Map(events.map((e) => [e.seq, e.type]));
}
