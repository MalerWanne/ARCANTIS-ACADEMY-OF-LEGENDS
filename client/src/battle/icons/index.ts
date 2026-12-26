// Statussymbole (eigene SVG-Strichzeichnungen, weiß – die Szene färbt sie nach Seite ein). Ein Symbol je Status aus
// content/statuses.json plus Runenschild; unbekannte Schlüssel zeigen das allgemeine Effektsymbol. Die Information
// steht zusätzlich immer als Text daneben (Name des Status), das Symbol ist nie die einzige Darstellung.
import statusesJson from '@content/statuses.json';

const files = import.meta.glob('./*.svg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

/** Symbolschlüssel → URL der gebündelten SVG-Datei. */
export const STATUS_ICON_URLS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(files).map(([path, url]) => [path.replace(/^\.\//, '').replace(/\.svg$/, ''), url]),
);

export const GENERIC_ICON = 'effect';

const SIDES: ReadonlyMap<string, 'buff' | 'debuff'> = new Map(
  (statusesJson as { statuses: { key: string; side: string }[] }).statuses.map((s) => [s.key, s.side === 'buff' ? 'buff' : 'debuff'] as const),
);

export interface StatusIcon {
  /** Schlüssel des Symbols (Dateiname ohne .svg). */
  icon: string;
  /** Seite des Status (Färbung); null = unbekannt. */
  side: 'buff' | 'debuff' | null;
}

/** Symbol und Seite eines Statusschlüssels; Prototyp-Schlüssel und Unbekanntes → allgemeines Symbol. */
export function statusIcon(key: string | null | undefined): StatusIcon {
  if (typeof key !== 'string' || key === '') return { icon: GENERIC_ICON, side: null };
  const icon = Object.hasOwn(STATUS_ICON_URLS, key) ? key : GENERIC_ICON;
  const side = key === 'rune_shield' ? 'buff' : SIDES.get(key) ?? null;
  return { icon, side };
}

/** Textur-Schlüssel eines Symbols in der Arena-Szene. */
export const iconTextureKey = (icon: string): string => `battle:icon:${icon}`;
