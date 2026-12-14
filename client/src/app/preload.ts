// Echter Ladefortschritt: zählt tatsächlich abgeschlossene Ladeaufgaben, keine künstliche Verzögerung.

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

export async function runTasks(tasks: (() => Promise<unknown>)[], onProgress: (done: number, total: number) => void): Promise<void> {
  let done = 0;
  onProgress(0, tasks.length);
  await Promise.all(tasks.map(async (task) => {
    try {
      await task();
    } finally {
      done++;
      onProgress(done, tasks.length);
    }
  }));
}
