// Figuren in der Welt entstehen aus derselben Vektor-Paperdoll wie im Charakter-Editor.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Appearance, SchoolKey } from '@shared/data';
import { Paperdoll } from '../ui/Paperdoll';

export interface Extras { beard?: string; staff?: boolean; glasses?: boolean }

const BODY: Record<string, { x: number; y: number; dy: number }> = {
  slender: { x: 0.86, y: 1.02, dy: -4 }, average: { x: 1, y: 1, dy: 0 }, sturdy: { x: 1.18, y: 0.98, dy: 2 }, small: { x: 0.94, y: 0.9, dy: 22 },
};

function extrasSvg(appearance: Appearance, extras: Extras): string {
  const b = BODY[appearance.body] ?? BODY.average!;
  const headDy = b.dy + 92 * (b.y - 1);
  let out = '';
  if (extras.staff) {
    const hx = 100 - 100 * b.x + b.x * 52, hy = b.dy + b.y * 228;
    out += `<g><path d="M${hx - 4} ${hy + 62} L${hx + 6} ${hy - 150}" stroke="#5a3b1d" stroke-width="7" stroke-linecap="round"/>`
      + `<circle cx="${hx + 7}" cy="${hy - 158}" r="11" fill="#9fd4ff"/><circle cx="${hx + 7}" cy="${hy - 158}" r="22" fill="#9fd4ff" opacity="0.3"/>`
      + '</g>';
  }
  out += `<g transform="translate(0 ${headDy})">`;
  if (extras.beard === 'long') {
    out += '<path d="M70 112 Q72 150 88 176 Q100 196 112 176 Q128 150 130 112 Q118 128 100 130 Q82 128 70 112 Z" fill="#e8e4dc"/>'
      + '<path d="M86 120 Q100 128 114 120" stroke="#cfc9bd" stroke-width="3" fill="none"/>';
  }
  if (extras.glasses) {
    out += '<g fill="none" stroke="#c9a85e" stroke-width="2.5"><circle cx="82" cy="98" r="11"/><circle cx="118" cy="98" r="11"/><path d="M93 97 Q100 93 107 97"/></g>';
  }
  return out + '</g>';
}

/** SVG-Markup der Figur; CSS-Variablen werden aufgelöst, damit das Bild eigenständig ist. */
export function characterSvg(appearance: Appearance, school: SchoolKey, extras: Extras = {}): string {
  let svg = renderToStaticMarkup(createElement(Paperdoll, { appearance, school, animated: false, label: 'Figur' }));
  const vars = new Map<string, string>([['--c-gold', '#DDB66B']]);
  const style = /style="([^"]*)"/.exec(svg)?.[1] ?? '';
  for (const decl of style.split(';')) {
    const [k, v] = decl.split(':');
    if (k && v) vars.set(k.trim(), v.trim());
  }
  svg = svg.replace(/var\((--[\w-]+)\)/g, (_, name: string) => vars.get(name) ?? '#888');
  svg = svg.replace(/<svg /, '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300" ');
  return svg.replace(/<\/svg>$/, `${extrasSvg(appearance, extras)}</svg>`);
}

export function characterDataUrl(appearance: Appearance, school: SchoolKey, extras: Extras = {}): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(characterSvg(appearance, school, extras))}`;
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Figur konnte nicht gezeichnet werden'));
    img.src = src;
  });
}
