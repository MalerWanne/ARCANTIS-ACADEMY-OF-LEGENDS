// Weiche Hilfstexturen für Licht (einmal je Spiel als Canvas erzeugt): eine Lichtbahn, oben hell, nach unten und zu
// den Seiten weich auslaufend – für Mondlicht der Arena und Lichtsäulen über Portalen. Ohne 2D-Kontext: null (dann
// lassen die Aufrufer das Licht weg; es trägt keine Kampfinformation).
import type Phaser from 'phaser';

export const SHAFT_TEXTURE = 'battle:shaft';

/** Lichtbahn 64×256: senkrechter Verlauf (oben hell), seitlich weich. `fromBottom` = hell unten (Säule). */
export function shaftTexture(scene: Phaser.Scene, fromBottom = false): string | null {
  const key = fromBottom ? `${SHAFT_TEXTURE}:up` : SHAFT_TEXTURE;
  if (scene.textures.exists(key)) return key;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const v = fromBottom ? ctx.createLinearGradient(0, 256, 0, 0) : ctx.createLinearGradient(0, 0, 0, 256);
  v.addColorStop(0, 'rgba(255,255,255,0.9)');
  v.addColorStop(0.6, 'rgba(255,255,255,0.35)');
  v.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, 64, 256);
  ctx.globalCompositeOperation = 'destination-in';
  const h = ctx.createLinearGradient(0, 0, 64, 0);
  h.addColorStop(0, 'rgba(0,0,0,0)');
  h.addColorStop(0.5, 'rgba(0,0,0,1)');
  h.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = h;
  ctx.fillRect(0, 0, 64, 256);
  scene.textures.addCanvas(key, c);
  return key;
}

/** Weicher Ballen 128×128 (Wolke, Rauch, Lichtfleck): Mitte weiß, Rand durchsichtig; getönt eingesetzt. */
export function puffTexture(scene: Phaser.Scene): string | null {
  return radialTexture(scene, 'battle:puff', 128, [[0, 1], [0.45, 0.6], [1, 0]]);
}

/** Vignette 256×256: Mitte durchsichtig, Ränder weiß (Licht der Signaturzauber, getönt). */
export function vignetteTexture(scene: Phaser.Scene): string | null {
  return radialTexture(scene, 'battle:vignette', 256, [[0, 0], [0.55, 0.05], [0.85, 0.6], [1, 1]], true);
}

/** Radialer Verlauf als Canvas-Textur; `cover` = Kreis bis in die Ecken (Vignette). */
function radialTexture(scene: Phaser.Scene, key: string, size: number, stops: [number, number][], cover = false): string | null {
  if (scene.textures.exists(key)) return key;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const r = cover ? size * Math.SQRT1_2 : size / 2;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, r);
  for (const [at, a] of stops) g.addColorStop(at, `rgba(255,255,255,${a})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  scene.textures.addCanvas(key, c);
  return key;
}
