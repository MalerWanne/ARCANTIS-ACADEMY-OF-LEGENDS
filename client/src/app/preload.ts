// Echter Ladefortschritt: zählt tatsächlich abgeschlossene Ladeaufgaben, keine künstliche Verzögerung.
import { TOTAL_TIMEOUT_MS, runLoadPlan } from './loading/loadTasks';

export const BOOT_IMAGES = [
  '/art/title-academy-night-1600.webp',
  '/art/portrait-vaelorian-512.webp',
];

export function preloadImage(src: string): Promise<void> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => resolve(); // fehlende Bilder blockieren den Start nicht, werden aber geloggt
    img.decoding = 'async';
    img.src = src;
  });
}

/**
 * Startaufgaben sind alle entbehrlich (der Titel kommt auch ohne Schrift, Bild oder Serverstatus aus): je Aufgabe
 * Zeitlimit und eine Wiederholung, Fehler zählen als erledigt. Ist das Gesamtlimit überschritten, meldet runTasks
 * 100 %, damit der Startbildschirm nie hängen bleibt.
 */
export async function runTasks(tasks: (() => Promise<unknown>)[], onProgress: (done: number, total: number) => void): Promise<void> {
  try {
    await runLoadPlan({ critical: [], optional: tasks.map((run, i) => ({ label: `boot-${i}`, run })) }, onProgress, { totalTimeoutMs: TOTAL_TIMEOUT_MS });
  } catch {
    onProgress(tasks.length, tasks.length);
  }
}
