// Automatik des Grafikprofils „Automatisch“ (Spezifikation M3, 6.5): In den ersten 10 s einer Karte wird die
// Bildrate gemessen; liegt der Median unter 28 fps, wird genau einmal eine Stufe gesenkt und ein Hinweis gezeigt.
// Manuell gewählte Profile werden nie geändert – der Aufrufer misst nur bei „Automatisch“.
import { PROFILE_LABELS, lowerProfile, type GraphicsProfile } from '../state/graphicsProfile';

export const AUTO_WINDOW_MS = 10000;
export const AUTO_MIN_FPS = 28;
/** Mindestzahl Messwerte im Fenster, sonst keine Entscheidung (z. B. Tab im Hintergrund). */
const MIN_SAMPLES = 5;

export function autoDowngradeText(to: GraphicsProfile): string {
  return `Grafik automatisch auf ‚${PROFILE_LABELS[to]}‘ gesenkt, um flüssig zu bleiben.`;
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export class AutoQuality {
  private current: GraphicsProfile;
  private startMs: number | null = null;
  private samples: number[] = [];
  /** false = Fenster dieser Karte ist entschieden (oder noch kein reset()). */
  private measuring = false;

  constructor(private readonly onDowngrade: (to: GraphicsProfile) => void, start: GraphicsProfile = 'high') {
    this.current = start;
  }

  /** Neue Karte: Messfenster beginnt mit dem nächsten Messwert. profile = aktuell geltende Stufe (optional). */
  reset(profile?: GraphicsProfile): void {
    if (profile) this.current = profile;
    this.startMs = null;
    this.samples = [];
    this.measuring = true;
  }

  /** fps = über ein kurzes Intervall gezählte Bildrate, tMs = Zeitpunkt (monoton). */
  sample(fps: number, tMs: number): void {
    if (!this.measuring || !Number.isFinite(fps)) return;
    if (this.startMs === null) this.startMs = tMs;
    if (tMs - this.startMs <= AUTO_WINDOW_MS) {
      this.samples.push(fps);
      if (tMs - this.startMs < AUTO_WINDOW_MS) return;
    }
    // Fenster vorbei: genau einmal entscheiden.
    this.measuring = false;
    if (this.samples.length < MIN_SAMPLES || median(this.samples) >= AUTO_MIN_FPS) return;
    const next = lowerProfile(this.current);
    if (!next) return;
    this.current = next;
    this.onDowngrade(next);
  }
}
