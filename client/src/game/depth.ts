// Tiefensortierung der Iso-Welt (reine Funktionen, getestet in depth.test.ts).
// Grundregel: Tiefe = x + y der Bodenmitte. Ein Sprite über mehreren Feldern hat eine einzige Tiefe:
// die Summe seiner Mittel-Diagonale (für 1×1 = Kachelmitte x+y+1).

export interface PropBox { x: number; y: number; w: number; h: number }

/** Ab hier gilt eine Figur als vor dem Prop; zugleich Schwelle der Ausblendung (beide Regeln lückenlos). */
export const FADE_AHEAD = 0.4;
/** Props liegen knapp über gleich tiefen Blockkacheln (Gleichstand nicht von der Erzeugungsreihenfolge abhängig). */
export const PROP_BIAS = 0.01;
/** Schilder an Barrieren liegen hauchdünn über ihrem Sprite und damit unter Figuren davor (Ausnahme: Figurtiefe weniger als 0,001 über dem Sprite – praktisch unsichtbar). */
export const SIGN_BIAS = 0.001;

/** Tiefe eines Schilds an einem Prop (Barriere): über dessen Sprite, unter Figuren, die davor stehen. */
export function signDepth(b: PropBox): number {
  return spriteDepth(b.x, b.y, b.w, b.h) + SIGN_BIAS;
}

/** Mittel-Diagonale x+y des Fußabdrucks w×h ab der hinteren Ecke (x, y). */
export function propCenter(x: number, y: number, w: number, h: number): number {
  return x + y + (w + h) / 2;
}

/** Zeichentiefe eines Props: Mitte des Fußabdrucks plus kleiner Vorrang vor Blöcken gleicher Tiefe. */
export function spriteDepth(x: number, y: number, w: number, h: number): number {
  return propCenter(x, y, w, h) + PROP_BIAS;
}

/**
 * Liegt eine Figur sichtbar vor dem Prop? Ja, wenn sie östlich (x ≥ Ende) oder südlich (y ≥ Ende) des
 * Fußabdrucks steht oder höchstens FADE_AHEAD vor der Mittel-Diagonale liegt (begehbare Eckfelder im Fußabdruck).
 */
export function inFrontOf(b: PropBox, x: number, y: number): boolean {
  // Schwelle = Ausblend-Schwelle: wer nicht davor gilt, liegt mindestens FADE_AHEAD hinter der Mitte und wird ausgeblendet.
  return x >= b.x + b.w || y >= b.y + b.h || x + y >= propCenter(b.x, b.y, b.w, b.h) - FADE_AHEAD;
}

/**
 * Tiefe einer Figur. Steht sie vor einem nahen Prop, dessen Tiefe größer ist als ihre eigene, wird sie
 * nur knapp über genau dieses Prop gehoben (+0,02) – nie weiter. Weil die Prop-Tiefe die Mitte ist, beträgt
 * die Anhebung höchstens die halbe Fußabdruck-Summe und betrifft nur Figuren seitlich vor dem Prop.
 */
export function actorDepth(x: number, y: number, boxes: readonly PropBox[]): number {
  const own = x + y + 0.02;
  let depth = own;
  for (const b of boxes) {
    const near = x > b.x - 1.5 && y > b.y - 1.5 && x < b.x + b.w + 2 && y < b.y + b.h + 2;
    const pd = spriteDepth(b.x, b.y, b.w, b.h);
    if (near && inFrontOf(b, x, y) && own <= pd) depth = Math.max(depth, pd + 0.02);
  }
  return depth;
}

export interface Occluder { x: number; y: number; size: number }

/**
 * Soll ein hoher Aufbau durchscheinend werden? o = Mitte des Fußabdrucks, size = halbe Fußabdruck-Summe
 * (1×1 → 1). Nur wenn die Figur hinter ihm steht (nicht davor) und seitlich in seinem Bereich liegt.
 */
export function occludes(o: Occluder, px: number, py: number): boolean {
  const ahead = o.x + o.y - (px + py);
  return ahead > FADE_AHEAD && ahead < 4 + o.size && Math.abs(o.x - o.y - (px - py)) < o.size + 0.6 + ahead * 0.15;
}
