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
