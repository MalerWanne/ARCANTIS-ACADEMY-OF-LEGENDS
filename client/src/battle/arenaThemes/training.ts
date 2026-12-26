// Thema der Akademie-Trainingsarena (Direktive 04, Gate-Arena): Kampfkreis, Runenlichter, Mondlicht, schwebende
// Kristalle und Umgebungsanimation – je Grafikprofil abgestuft. Die Registry bleibt arenas.ts; hier stehen die Werte
// (TRAINING_THEME), die reine Planung je Profil (trainingThemePlan, ohne Phaser testbar) und der Aufbau in Phaser
// (buildTrainingTheme). Lage-Angaben sind relativ zum gemalten Hintergrund (1536×864, „cover“ skaliert), damit
// Lichter und Glut an den gemalten Laternen und Feuerschalen sitzen. Reine Dekoration: keine Kampfinformation hängt
// daran, deshalb darf Niedrig sie weglassen.
import type Phaser from 'phaser';
import type { GraphicsProfile } from '../../state/graphicsProfile';
import { shaftTexture } from '../softTextures';

export interface TrainingTheme {
  /** Kampfkreis (Textur arena:training:circle): Drehdauer Ring/Schein in ms, Puls des Scheins. */
  circle: { spinMs: number; glowSpinMs: number; pulseMs: number; glowAlpha: [number, number] };
  /** Runenlichter auf dem Kreis: Anzahl je Profil, Farbe, Dauer eines Umlaufs (sie leuchten der Reihe nach auf). */
  runes: { count: Record<GraphicsProfile, number>; color: string; cycleMs: number };
  /** Mondlicht von oben links (Stilbibel: Licht oben links): Lichtbahnen je Profil, Farbe, Deckkraft, Neigung. */
  light: { shafts: Record<GraphicsProfile, number>; color: string; alpha: number; tilt: number; swayMs: number };
  /**
   * Schwebende Kristalle in den Bögen der Kolonnade: Lage (Bildanteil x/y), Anzahl je Profil, gemalt wirkender Schein
   * statt Glasraute – warm getönt wie die Laternen, klein, weicher Lichthof.
   */
  crystals: { at: [number, number, number][]; count: Record<GraphicsProfile, number>; tint: string; glow: string; size: number; bob: number; periodMs: number };
  /** Umgebung: Glut über den Feuerschalen/Laternen (Bildanteil), Staub im Licht; Anzahl je Profil. */
  ambient: { embers: Record<GraphicsProfile, number>; emberSources: [number, number][]; emberColor: string; dust: Record<GraphicsProfile, number>; dustColor: string };
}

export const TRAINING_THEME: TrainingTheme = {
  circle: { spinMs: 48000, glowSpinMs: 64000, pulseMs: 1800, glowAlpha: [0.2, 0.5] },
  runes: { count: { low: 0, high: 6, ultra: 12 }, color: '#ffd98a', cycleMs: 4800 },
  light: { shafts: { low: 0, high: 2, ultra: 3 }, color: '#b8c8ff', alpha: 0.09, tilt: 0.42, swayMs: 7000 },
  crystals: {
    // In den Bogenöffnungen über der Brüstung, zwischen den Namensschildern (x, y, Größenfaktor).
    at: [[0.43, 0.355, 1], [0.535, 0.325, 0.85], [0.615, 0.37, 0.7]],
    count: { low: 0, high: 2, ultra: 3 }, tint: '#ffcf8a', glow: '#ff9f4a', size: 20, bob: 6, periodMs: 3200,
  },
  ambient: {
    embers: { low: 0, high: 10, ultra: 22 }, emberSources: [[0.93, 0.2], [0.136, 0.25]], emberColor: '#ffb35a',
    dust: { low: 4, high: 14, ultra: 26 }, dustColor: '#ffe7b0',
  },
};

export interface ThemeOptions {
  profile: GraphicsProfile;
  /** Bewegung erlaubt (nicht „Reduzierte Bewegung“). */
  motion: boolean;
  /** Hintergrundanimation des Profils (Niedrig: aus). */
  backgroundAnimation: boolean;
  /** Partikelbudget des Profils (profileParams().particles; 0 bei reduzierter Bewegung). */
  particles: number;
}

export interface ThemePlan {
  circleSpin: boolean;
  circlePulse: boolean;
  runeLights: number;
  runePulse: boolean;
  shafts: number;
  shaftSway: boolean;
  crystals: [number, number, number][];
  crystalFloat: boolean;
  embers: number;
  dust: number;
}

/**
 * Was je Profil gebaut wird. Niedrig: Kreis steht, keine Lichter, keine Kristalle, wenig Staub (still). Reduzierte
 * Bewegung: alles steht, keine Partikel. Partikelzahlen nie über dem Budget des Profils.
 */
export function trainingThemePlan(t: TrainingTheme, o: ThemeOptions): ThemePlan {
  const anim = o.motion && o.backgroundAnimation;
  const budget = Math.max(0, Math.floor(o.particles));
  const embers = o.motion ? Math.min(t.ambient.embers[o.profile], Math.floor(budget / 3)) : 0;
  const dust = o.motion ? Math.min(t.ambient.dust[o.profile], Math.max(0, budget - embers)) : 0;
  return {
    circleSpin: o.motion,
    circlePulse: anim,
    runeLights: t.runes.count[o.profile],
    runePulse: anim,
    shafts: t.light.shafts[o.profile],
    shaftSway: anim,
    crystals: t.crystals.at.slice(0, t.crystals.count[o.profile]),
    crystalFloat: anim,
    embers,
    dust,
  };
}

const hex = (c: string): number => parseInt(c.slice(1), 16);

export interface ThemeBuild {
  scene: Phaser.Scene;
  /** Bühnen-Container (hinter den Figuren). */
  stage: Phaser.GameObjects.Container;
  width: number;
  height: number;
  /** Grundmaßstab Leinwandpixel je Entwurfspixel (Figur vorn). */
  unit: number;
  /** Mitte und Größe des Kampfkreises in Leinwandpixeln (vor der Bodenstauchung). */
  circle: { x: number; y: number; size: number; squash: number };
  /** Bildanteil (0..1 des gemalten Hintergrunds) → Leinwandpixel (cover). */
  toCanvas: (u: number, v: number) => { x: number; y: number };
  plan: ThemePlan;
  /** Kampfkreis-Textur vorhanden (sonst kein Ring, nur Lichter). */
  circleKey: string | null;
  colors: { rune: string; glow: string };
}

/** Baut das Thema in die Bühne (Reihenfolge: Licht hinten, Kreis, Runenlichter, Kristalle, Glut, Staub). */
export function buildTrainingTheme(b: ThemeBuild, t: TrainingTheme = TRAINING_THEME): void {
  const { scene, stage, width: w, height: h, unit: s, plan } = b;
  const mote = scene.textures.exists('battle:mote') ? 'battle:mote' : null;

  // Mondlicht: schräge, sehr zarte Bahnen von oben links; schwanken langsam in der Deckkraft.
  const shaft = plan.shafts > 0 ? shaftTexture(scene) : null;
  if (shaft) {
    for (let i = 0; i < plan.shafts; i++) {
      const x = w * (0.12 + i * 0.16);
      const img = scene.add.image(x, -h * 0.05, shaft).setOrigin(0.5, 0).setBlendMode('ADD')
        .setTint(hex(t.light.color)).setRotation(-t.light.tilt).setAlpha(t.light.alpha * (1 - i * 0.18));
      img.setDisplaySize(w * (0.08 + (i % 2) * 0.04), h * 1.05);
      stage.add(img);
      if (plan.shaftSway) scene.tweens.add({ targets: img, alpha: img.alpha * 0.45, duration: t.light.swayMs + i * 900, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    }
  }

  // Kampfkreis flach auf dem Boden: Container gestaucht, darin dreht sich der Kreis.
  const ground = scene.add.container(b.circle.x, b.circle.y).setScale(1, b.circle.squash);
  if (b.circleKey) {
    const glow = scene.add.image(0, 0, b.circleKey).setTint(hex(b.colors.glow)).setBlendMode('ADD').setAlpha(0.35);
    const ring = scene.add.image(0, 0, b.circleKey).setTint(hex(b.colors.rune)).setAlpha(0.85);
    glow.setScale((b.circle.size * 1.06) / glow.width);
    ring.setScale(b.circle.size / ring.width);
    ground.add([glow, ring]);
    if (plan.circleSpin) {
      scene.tweens.add({ targets: ring, angle: 360, duration: t.circle.spinMs, repeat: -1 });
      scene.tweens.add({ targets: glow, angle: -360, duration: t.circle.glowSpinMs, repeat: -1 });
    }
    if (plan.circlePulse) {
      scene.tweens.add({ targets: glow, alpha: { from: t.circle.glowAlpha[0], to: t.circle.glowAlpha[1] }, duration: t.circle.pulseMs, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    }
  }
  // Runenlichter auf dem äußeren Ring: leuchten der Reihe nach auf (ohne Puls: gleichmäßig schwach).
  if (mote && plan.runeLights > 0) {
    const r = b.circle.size * 0.47;
    for (let i = 0; i < plan.runeLights; i++) {
      const a = (i / plan.runeLights) * Math.PI * 2;
      const dot = scene.add.image(Math.cos(a) * r, Math.sin(a) * r, mote).setBlendMode('ADD').setTint(hex(t.runes.color));
      dot.setScale((14 * s) / 16, (14 * s) / 16 / b.circle.squash).setAlpha(plan.runePulse ? 0.15 : 0.45);
      ground.add(dot);
      if (plan.runePulse) {
        scene.tweens.add({
          targets: dot, alpha: 0.9, duration: t.runes.cycleMs / 8, yoyo: true, repeat: -1, repeatDelay: t.runes.cycleMs - t.runes.cycleMs / 4,
          delay: (i / plan.runeLights) * t.runes.cycleMs, ease: 'Sine.easeInOut',
        });
      }
    }
  }
  stage.add(ground);

  // Kristalle: klein, warm getönt, mit weichem Lichthof wie die gemalten Laternen; schweben langsam.
  if (scene.textures.exists('battle:crystal')) {
    plan.crystals.forEach(([u, v, k], i) => {
      const p = b.toCanvas(u, v);
      const size = t.crystals.size * s * k;
      const parts: Phaser.GameObjects.Image[] = [];
      if (mote) {
        const halo = scene.add.image(p.x, p.y, mote).setBlendMode('ADD').setTint(hex(t.crystals.glow)).setAlpha(0.55);
        halo.setScale((size * 4.2) / 16);
        parts.push(halo);
      }
      const crystal = scene.add.image(p.x, p.y, 'battle:crystal').setTint(hex(t.crystals.tint)).setAlpha(0.8);
      crystal.setScale(size / Math.max(1, crystal.height) * 1.6);
      const core = scene.add.image(p.x, p.y, 'battle:crystal').setTint(0xfff1cf).setBlendMode('ADD').setAlpha(0.35);
      core.setScale(crystal.scaleX * 0.6);
      parts.push(crystal, core);
      stage.add(parts);
      if (plan.crystalFloat) {
        scene.tweens.add({ targets: parts, y: p.y - t.crystals.bob * s, duration: t.crystals.periodMs + i * 420, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        if (parts[0] && mote) scene.tweens.add({ targets: parts[0], alpha: 0.3, duration: t.crystals.periodMs * 0.7, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      }
    });
  }

  // Glut über Feuerschale und Laterne, Staub im Licht über dem Boden.
  if (mote && plan.embers > 0) {
    const per = Math.max(1, Math.floor(plan.embers / t.ambient.emberSources.length));
    for (const [u, v] of t.ambient.emberSources) {
      const p = b.toCanvas(u, v);
      const em = scene.add.particles(p.x, p.y, mote, {
        x: { min: -14 * s, max: 14 * s }, lifespan: { min: 1400, max: 2600 }, speedY: { min: -50 * s, max: -22 * s }, speedX: { min: -10 * s, max: 10 * s },
        scale: { start: 0.42 * s, end: 0 }, alpha: { start: 0.95, end: 0 }, tint: hex(t.ambient.emberColor), blendMode: 'ADD',
        frequency: 2000 / per, maxAliveParticles: per,
      });
      stage.add(em);
    }
  }
  if (mote && plan.dust > 0) {
    const em = scene.add.particles(0, 0, mote, {
      x: { min: w * 0.05, max: w * 0.95 }, y: { min: h * 0.45, max: h * 0.8 },
      lifespan: { min: 2600, max: 4200 }, speedY: { min: -26, max: -10 }, speedX: { min: -6, max: 6 },
      scale: { start: 0.5 * s, end: 0 }, alpha: { start: 0.7, end: 0 }, tint: hex(t.ambient.dustColor),
      blendMode: 'ADD', frequency: 4000 / plan.dust, maxAliveParticles: plan.dust,
    });
    stage.add(em);
  }
}
