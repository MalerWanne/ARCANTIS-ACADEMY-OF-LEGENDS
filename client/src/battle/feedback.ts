// Treffer-Rückmeldung: was ein informationstragender Wiedergabeschritt (eventPlayer.ts, `info: true`) anzeigt –
// Schadenszahl, Heilung, „Kritisch!“, „Verfehlt“, „Immun“, „Absorbiert“, „Schild gebrochen“, Essenz ±, Statussymbol –
// und ein unsichtbarer, zugänglicher DOM-Spiegel (role="log", aria-live) mit `data-feedback="<art>"` für
// Bildschirmleser und E2E-Tests. Rein: kein Phaser. Jeder Text stammt aus der Payload eines Serverereignisses; hier
// wird nichts gerechnet, nur zugeordnet und platziert.
import type { PlaybackItem } from './eventPlayer';
import { statusIcon } from './icons';

export type Tone = 'essence' | 'hit' | 'miss' | 'crit' | 'damage' | 'heal' | 'absorb' | 'break' | 'resist' | 'status' | 'neutral';

export const FEEDBACK_KINDS = [
  'damage', 'heal', 'hit', 'crit', 'miss', 'immune', 'resist', 'absorb', 'shield_break', 'essence_gain', 'essence_loss',
  'essence_spend', 'status_add', 'status_tick', 'status_expire', 'banner',
] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

export interface Feedback {
  kind: FeedbackKind;
  /** Angezeigter Text (deutsch, Zahl aus der Payload). */
  text: string;
  tone: Tone;
  /** Figur, über der die Rückmeldung steht; null = Banner. */
  slot: number | null;
  /** `seq` des Serverereignisses. */
  seq: number;
  /** Hervorgehoben (kritischer Schaden). */
  strong: boolean;
  /** Statussymbol (icons/), null = keins. */
  icon: string | null;
  /** Seite des Status (Färbung des Symbols). */
  side: 'buff' | 'debuff' | null;
}

const TONES: ReadonlySet<string> = new Set<Tone>(['essence', 'hit', 'miss', 'crit', 'damage', 'heal', 'absorb', 'break', 'resist', 'status', 'neutral']);
const KINDS: ReadonlySet<string> = new Set<string>(FEEDBACK_KINDS);
const STATUS_PREFIX = { add: '+', tick: '•', expire: '−' } as const;

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Rückmeldung eines informationstragenden Schritts; null für Choreografie-Effekte und leere Texte. */
export function feedbackOf(item: PlaybackItem): Feedback | null {
  if (!item.info) return null;
  const p = item.params;
  const slot = num(p.slot);
  if (item.kind === 'banner') {
    const t = text(p.text);
    return t === '' ? null : { kind: 'banner', text: t, tone: 'neutral', slot: null, seq: item.seq, strong: false, icon: null, side: null };
  }
  if (item.kind === 'status_icon') {
    const change = p.change === 'tick' || p.change === 'expire' ? p.change : 'add';
    const label = text(p.label) || 'Status';
    const icon = statusIcon(typeof p.key === 'string' ? p.key : null);
    return {
      kind: `status_${change}`, text: `${STATUS_PREFIX[change]} ${label}`, tone: 'status', slot, seq: item.seq, strong: false,
      icon: icon.icon, side: icon.side,
    };
  }
  if (item.kind !== 'number') return null;
  const t = text(p.text);
  if (t === '') return null;
  const tone = typeof p.tone === 'string' && TONES.has(p.tone) ? (p.tone as Tone) : 'neutral';
  const kind = typeof p.feedback === 'string' && KINDS.has(p.feedback) ? (p.feedback as FeedbackKind) : 'hit';
  // Symbol des betroffenen Status: verworfene Wirkung (Immun) und Schaden/Heilung eines Status-Ticks.
  const icon = typeof p.status === 'string' && p.status !== '' ? statusIcon(p.status) : null;
  return { kind, text: t, tone, slot, seq: item.seq, strong: p.crit === true, icon: icon?.icon ?? null, side: icon?.side ?? null };
}

/* ------------------------------------------------------------ Platzierung (Leinwandpixel) */

/** Abstand (Entwurfspixel bei Maßstab 1), um den jede weitere gleichzeitig stehende Rückmeldung tiefer beginnt. */
export const STACK_STEP = 30;

/** Startversatz nach unten für die n-te gleichzeitig stehende Rückmeldung über derselben Figur (0, 1, 2 … Stufen). */
export function stackOffset(n: number, unit: number): number {
  return Math.max(0, Math.floor(Number.isFinite(n) ? n : 0)) * STACK_STEP * unit;
}

/**
 * Start- und Endlage (Unterkante des Textes) einer aufsteigenden Rückmeldung. Die Oberkante bleibt immer unter der
 * Kampfleiste (`minTop`, z. B. hudBand × Pixeldichte): Start und Ziel werden notfalls nach unten geschoben, der
 * Aufstieg wird kürzer statt über die Leiste zu laufen.
 */
export function floatPath(y: number, rise: number, textHeight: number, minTop: number): { from: number; to: number } {
  const floor = minTop + Math.max(0, textHeight);
  const from = Math.max(y, floor);
  return { from, to: Math.max(from - Math.max(0, rise), floor) };
}

/* ------------------------------------------------------------ DOM-Spiegel */

/**
 * Unsichtbarer Spiegel der Rückmeldungen: je Rückmeldung ein `<span data-feedback="<art>">Text</span>` in einem
 * `role="log"` mit `aria-live="polite"`. Begrenzte Länge (älteste fallen heraus). Für Bildschirmleser und Tests –
 * die Leinwand bleibt die sichtbare Darstellung.
 */
export class FeedbackMirror {
  readonly el: HTMLElement;

  constructor(parent: HTMLElement, private readonly max = 80) {
    const doc = parent.ownerDocument;
    this.el = doc.createElement('div');
    this.el.className = 'bt-feedback-log';
    this.el.setAttribute('role', 'log');
    this.el.setAttribute('aria-live', 'polite');
    this.el.setAttribute('aria-label', 'Kampfgeschehen');
    this.el.dataset.battleFeedback = '';
    // Visuell verborgen, aber im Barrierefreiheitsbaum (kein display:none).
    Object.assign(this.el.style, {
      position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clip: 'rect(0 0 0 0)', clipPath: 'inset(50%)',
      whiteSpace: 'nowrap', margin: '-1px', padding: '0', border: '0', pointerEvents: 'none',
    });
    parent.appendChild(this.el);
  }

  push(fb: Feedback): void {
    const span = this.el.ownerDocument.createElement('span');
    span.dataset.feedback = fb.kind;
    span.dataset.seq = String(fb.seq);
    if (fb.slot !== null) span.dataset.slot = String(fb.slot);
    if (fb.strong) span.dataset.crit = 'true';
    if (fb.icon !== null) span.dataset.icon = fb.icon;
    span.textContent = fb.text;
    this.el.appendChild(span);
    this.el.appendChild(this.el.ownerDocument.createTextNode(' '));
    while (this.el.querySelectorAll('[data-feedback]').length > this.max) {
      const first = this.el.firstChild;
      if (!first) break;
      this.el.removeChild(first);
      if (this.el.firstChild?.nodeType === 3) this.el.removeChild(this.el.firstChild);
    }
  }

  destroy(): void {
    this.el.remove();
  }
}
