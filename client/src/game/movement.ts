// Zeichnet die tatsächlich gelaufene Strecke auf und bündelt sie für den Server.
import { segmentClear, type MapData } from './map';

export const SYNC_INTERVAL_MS = 1000;
/** Laufgeschwindigkeit in Kacheln/s – der Server erlaubt bis 4,725 (inkl. Toleranz). */
export const WALK_SPEED = 3.2;
export const MAX_BATCH = 30;
const SAMPLE_MS = 250;

export class MoveRecorder {
  private points: [number, number][] = [];
  private last: { x: number; y: number };
  private prev: { x: number; y: number };
  private lastSampleAt = 0;

  constructor(private map: MapData, x: number, y: number) {
    this.last = { x, y };
    this.prev = { x, y };
  }

  reset(map: MapData, x: number, y: number): void {
    this.map = map;
    this.points = [];
    this.last = { x, y };
    this.prev = { x, y };
  }

  /**
   * Pro Bild aufrufen. Ein Punkt wird gespeichert, wenn Zeit vergangen ist oder die
   * gerade Verbindung zum letzten Punkt eine Wand schneiden würde (z. B. beim Gleiten an Kanten).
   */
  track(x: number, y: number, now: number): void {
    if (x === this.prev.x && y === this.prev.y) return;
    if (!segmentClear(this.map, this.last.x, this.last.y, x, y)) this.push(this.prev.x, this.prev.y);
    if (now - this.lastSampleAt >= SAMPLE_MS) {
      this.push(x, y);
      this.lastSampleAt = now;
    }
    this.prev = { x, y };
  }

  /** Erzwingt den aktuellen Punkt (vor Portal/Gespräch). */
  mark(x: number, y: number): void {
    if (x !== this.last.x || y !== this.last.y) this.push(x, y);
    this.prev = { x, y };
  }

  private push(x: number, y: number): void {
    const r = (v: number) => Math.round(v * 1000) / 1000;
    if (this.points.length >= 40) this.points.shift();
    this.points.push([r(x), r(y)]);
    this.last = { x, y };
  }

  get pending(): number {
    return this.points.length;
  }

  take(): [number, number][] {
    const out = this.points;
    this.points = [];
    return out;
  }
}
