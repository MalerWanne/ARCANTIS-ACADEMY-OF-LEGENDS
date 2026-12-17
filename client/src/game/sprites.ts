// Figuren in der Welt entstehen aus dem Richtungs-Rig (rig/rigSvg.ts): je Ansicht neun Teile als eigene
// Texturen. Farben und Körperbau teilen sich Rig und Editor-Paperdoll (ui/palette.ts).
import type { Appearance, SchoolKey } from '@shared/data';
import { rigPart, type NpcExtras } from './rig/rigSvg';
import { FRAME_H, FRAME_W, LAYERS, RIG_PARTS, VIEWS, rigTextureKey, type PartLayout, type RigPart, type View } from './rig/views';

export type Extras = NpcExtras;

/** Lage aller Teile einer Figur je Ansicht; fehlende Teile (z. B. Extras ohne Extras) sind leer. */
export type RigLayouts = Record<View, Partial<Record<RigPart, PartLayout>>>;

export interface RigSet {
  owner: string;
  layouts: RigLayouts;
  /** Texturschlüssel rig:<owner>:<view>:<part> → geladenes Bild. */
  images: Record<string, HTMLImageElement>;
}

const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** Ganze Figur einer Ansicht als ein SVG (Porträt, Kontaktbogen): die Teile in Zeichenreihenfolge. */
export function characterSvg(appearance: Appearance, school: SchoolKey, extras: Extras = {}, view: View = 's'): string {
  let inner = '';
  for (const part of LAYERS[view]) {
    const p = rigPart(appearance, school, view, part, extras);
    if (!p.empty) inner += p.svg.replace('<svg ', `<svg x="${p.layout.x}" y="${p.layout.y}" `);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${FRAME_W}" height="${FRAME_H}" viewBox="0 0 ${FRAME_W} ${FRAME_H}">${inner}</svg>`;
}

export function characterDataUrl(appearance: Appearance, school: SchoolKey, extras: Extras = {}, view: View = 's'): string {
  return svgUrl(characterSvg(appearance, school, extras, view));
}

/**
 * Alle Teile aller Ansichten einer Figur als Bilder; einmal je Figur. Fehlgeschlagene Teile werden
 * ausgelassen (die Szene zeichnet nur vorhandene Texturen) und einmal als Warnung gemeldet.
 */
export async function loadRig(owner: string, appearance: Appearance, school: SchoolKey, extras: Extras = {}): Promise<RigSet> {
  const layouts = { n: {}, ne: {}, e: {}, se: {}, s: {} } as RigLayouts;
  const jobs: Promise<void>[] = [];
  const images: Record<string, HTMLImageElement> = {};
  const failed: string[] = [];
  for (const view of VIEWS) {
    for (const part of RIG_PARTS) {
      const key = rigTextureKey(owner, view, part);
      try {
        const p = rigPart(appearance, school, view, part, extras);
        if (p.empty) continue;
        jobs.push(loadImage(svgUrl(p.svg)).then((img) => { images[key] = img; layouts[view][part] = p.layout; }, () => { failed.push(key); }));
      } catch {
        failed.push(key);
      }
    }
  }
  await Promise.allSettled(jobs);
  if (failed.length) console.warn(`Figur ${owner}: ${failed.length} Teil(e) nicht gezeichnet`, failed);
  return { owner, layouts, images };
}

/**
 * Lädt ein Bild; wirft bei Fehler mit Fehlerart für Ladeplan und Fehlerprotokoll: Daten-URLs (gezeichnete
 * Figurenteile) → 'decode', Dateien → 'http' (der Browser unterscheidet 404 und kaputte Datei hier nicht).
 */
export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => {
      const drawn = src.startsWith('data:');
      reject(Object.assign(new Error(drawn ? 'Figur konnte nicht gezeichnet werden' : `Bild nicht geladen: ${src}`), { kind: drawn ? 'decode' : 'http' }));
    };
    img.src = src;
  });
}
