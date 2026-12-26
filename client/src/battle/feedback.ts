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

/** Schriftgröße und Konturstärke einer schwebenden Rückmeldung in Leinwandpixeln. */
export interface LabelSize { font: number; stroke: number }

/**
 * Größe einer Rückmeldung: Zahlen 30·s (betont 38·s), Hinweise 19·s, aber nie kleiner als 15 bzw. 12 CSS-Pixel
 * (`cssPx` = Leinwandpixel je CSS-Pixel), damit sie auf 667×375 lesbar bleiben; Kontur mindestens 3 CSS-Pixel (Zahlen 4).
 */
export function labelSize(fb: Pick<Feedback, 'kind' | 'strong'>, unit: number, cssPx = 1): LabelSize {
  const s = Number.isFinite(unit) && unit > 0 ? unit : 1;
  const px = Number.isFinite(cssPx) && cssPx > 0 ? cssPx : 1;
  const big = fb.strong || fb.kind === 'damage' || fb.kind === 'heal' || fb.kind === 'crit';
  const font = Math.round(Math.max((fb.strong ? 38 : big ? 30 : 19) * s, (big ? 15 : 12) * px));
  // Zahlen (Schaden, Heilung, Kritisch) mit kräftigerer Kontur: rote Zahl vor orange-roter Flammenfigur blieb sonst
  // schwach abgesetzt (Gate-Review M3-C).
  const stroke = Math.round(Math.max((fb.strong ? 8 : big ? 6 : 5) * s, (big ? 4 : 3) * px));
  return { font, stroke };
}

/** Höhe, die eine Rückmeldung mit dieser Größe mindestens belegt (Zeilenhöhe plus Kontur; gemessen wird in Phaser). */
export function labelHeight(size: LabelSize): number {
  return Math.ceil(size.font * 1.25 + size.stroke);
}

/** Eine stehende Rückmeldung in der Spalte über einer Figur: Unterkante am Start und am Ziel, Höhe. */
export interface ColumnItem { from: number; to: number; height: number }

/**
 * Lage einer neuen Rückmeldung in der Spalte über einer Figur. Die erste stehende Rückmeldung bestimmt die Lage der
 * Spalte (über `floatPath` unter die Kampfleiste geklemmt); jede weitere beginnt und endet um ihre eigene Höhe plus
 * `gap` unter allen noch stehenden – am Start wie am Ziel. So überdecken sich gleichzeitige Rückmeldungen nie, auch
 * wenn der Anker einer hohen Figur über der Leiste läge (dann rückt die ganze Spalte nach unten, statt auf eine
 * Zeile zusammenzufallen).
 */
export function placeInColumn(
  column: readonly ColumnItem[], anchorY: number, height: number, rise: number, minTop: number, gap: number,
): { from: number; to: number } {
  const h = Math.max(0, height);
  const base = floatPath(anchorY, rise, h, minTop);
  if (column.length === 0) return base;
  const g = Math.max(0, gap);
  const lowFrom = Math.max(...column.map((c) => c.from));
  const lowTo = Math.max(...column.map((c) => c.to));
  const from = Math.max(base.from, lowFrom + g + h);
  return { from, to: Math.min(from, Math.max(from - Math.max(0, rise), lowTo + g + h)) };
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

/**
 * Seitlicher Versatz einer Rückmeldung (−1 links, +1 rechts der Figur). Normal zur Arenamitte hin (Spieler rechts,
 * Gegner links), damit die Zahl nicht mitten auf dem Körper steht. Steht eine Beschwörung im Feld (z. B. der Feuerwyrm
 * zwischen Wirker und Ziel), weicht sie von der nächsten Beschwörung weg aus – sonst läge sie auf deren Atem bzw. Kopf.
 */
export function feedbackSide(team: 0 | 1, ownerX: number, summonXs: readonly number[]): 1 | -1 {
  const inward: 1 | -1 = team === 0 ? 1 : -1;
  if (summonXs.length === 0) return inward;
  const nearest = summonXs.reduce((a, b) => (Math.abs(b - ownerX) < Math.abs(a - ownerX) ? b : a));
  if (nearest === ownerX) return inward;
  return ownerX > nearest ? 1 : -1;
}

/** Hält die Mitte einer Rückmeldung der Breite `width` mit Rand `margin` auf der Leinwand (Breite `canvas`). */
export function clampLabelX(x: number, width: number, canvas: number, margin: number): number {
  const lo = width / 2 + margin, hi = canvas - width / 2 - margin;
  return lo > hi ? canvas / 2 : Math.min(hi, Math.max(lo, x));
}

/**
 * Waagerechte Lage eines Banners ohne Figur (Leinwandbreite `w`): die Mitte, außer dort steht eine Beschwörung oder ein
 * Banner mit Figur („Besiegt“) näher als 15 % der Breite – dann das Viertel (links/rechts), das am weitesten von allen
 * `avoid`-Lagen entfernt ist (z. B. „Sieg“ neben statt auf dem Kopf des sich auflösenden Feuerwyrms).
 */
export function bannerX(w: number, avoid: readonly number[]): number {
  const gap = (x: number) => Math.min(...avoid.map((a) => Math.abs(a - x)));
  if (avoid.length === 0 || gap(w / 2) >= w * 0.15) return w / 2;
  return gap(w * 0.25) >= gap(w * 0.75) ? w * 0.25 : w * 0.75;
}
