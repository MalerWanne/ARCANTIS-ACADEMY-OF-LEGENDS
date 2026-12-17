// Namensschilder und „versperrt“-Schilder als DOM-Ebene über der Leinwand (Fix-Welle M3-A, I2).
//
// Warum nicht in der Leinwand: Das Profil Niedrig rendert mit 0,75 Leinwandpixeln je CSS-Pixel (resolutionScale),
// der Browser streckt das Bild danach hoch. Ein 13-CSS-px-Schild wäre dort nur ≈ 10 Leinwandpixel hoch und würde
// mitgestreckt – unlesbar, besonders auf Geräten mit hoher Pixeldichte. DOM-Text rendert der Browser in voller
// Gerätepixeldichte, unabhängig vom Grafikprofil, also in jedem Profil scharf. Die Szene führt die Position je Bild
// nach (nach dem Rendern, wenn die Kamera ihren Ausschnitt kennt) und blendet die Ebene mit einer Kamera-Blende aus.
//
// Grenze: DOM-Schilder liegen immer über der Leinwand. Ein „versperrt“-Schild wird von einer Figur davor nicht mehr
// verdeckt (bisher: Tiefe knapp über der Barriere). Namensschilder lagen schon vorher über allem (Tiefe 7000).

export type DomLabelKind = 'name' | 'sign';

/** Kamera-Ausschnitt in Weltkoordinaten, Zoom und CSS-Pixel je Leinwandpixel. */
export interface LabelView {
  x: number;
  y: number;
  zoom: number;
  cssPerCanvasPx: number;
}

export class DomLabel {
  /** Ankerpunkt in Weltkoordinaten (Unterkante, Mitte). */
  x = 0;
  y = 0;
  private visible = true;
  private shownAt = '';

  constructor(readonly el: HTMLDivElement) {}

  setPosition(x: number, y: number): this {
    this.x = x;
    this.y = y;
    return this;
  }

  setVisible(visible: boolean): this {
    if (visible !== this.visible) {
      this.visible = visible;
      this.el.style.display = visible ? '' : 'none';
    }
    return this;
  }

  /** Nur bei Änderung schreiben (ganze CSS-Pixel: scharfe Glyphen, kein Flimmern). */
  place(view: LabelView): void {
    if (!this.visible) return;
    const k = view.zoom * view.cssPerCanvasPx;
    const at = `translate(${Math.round((this.x - view.x) * k)}px, ${Math.round((this.y - view.y) * k)}px) translate(-50%, -100%)`;
    if (at !== this.shownAt) {
      this.shownAt = at;
      this.el.style.transform = at;
    }
  }
}

export class DomLabelLayer {
  private readonly root: HTMLDivElement;
  private readonly labels: DomLabel[] = [];
  private opacity = '';

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'world-labels';
    // Rein dekorativ: Namen und Ziele stehen zugänglich im HUD (Interaktionsknopf, Minikarte).
    this.root.setAttribute('aria-hidden', 'true');
    this.root.dataset.testid = 'world-labels';
    parent.appendChild(this.root);
  }

  /** Namensschild (Figur, Portal) oder Schild eines versperrten Bereichs (mehrzeilig). Text immer als textContent. */
  add(kind: DomLabelKind, lines: string | string[], color?: string): DomLabel {
    const el = document.createElement('div');
    el.className = kind === 'sign' ? 'world-label world-label-sign' : 'world-label';
    el.textContent = Array.isArray(lines) ? lines.join('\n') : lines;
    if (color) el.style.color = color;
    this.root.appendChild(el);
    const label = new DomLabel(el);
    this.labels.push(label);
    return label;
  }

  /** Positionen nachführen; fade = Deckkraft der Kamera-Blende (1 = schwarz → Schilder unsichtbar). */
  sync(view: LabelView, fade: number): void {
    const opacity = fade <= 0 ? '' : String(Math.max(0, 1 - fade));
    if (opacity !== this.opacity) {
      this.opacity = opacity;
      this.root.style.opacity = opacity;
    }
    for (const l of this.labels) l.place(view);
  }

  setVisible(visible: boolean): void {
    this.root.style.display = visible ? '' : 'none';
  }

  count(): number {
    return this.labels.length;
  }

  destroy(): void {
    this.labels.length = 0;
    this.root.remove();
  }
}
