// Entwicklerübersicht der Gegneranimationen (M3-C Task 20, nur Dev-Server: client/enemies.html, nicht im
// Produktions-Build). Zeichnet die echten Teile-Rigs (EnemyRig, dieselben Texturen über loadBattleAssets) in Phaser
// als eingefrorene Posen:
//   ohne Parameter       Kontaktbogen aller gemalten Gegner × acht Animationen (je ein aussagekräftiger Zeitpunkt)
//   ?enemy=<schlüssel>   Bildreihe eines Gegners: acht Animationen × fünf Zeitpunkte (0, ¼, ½, ¾, Ende)
//   &low=1               Profil Niedrig (ohne Zierteile)   &calm=1   reduzierte Bewegung
// window.__enemyGalleryReady wird true, sobald alles gezeichnet ist (Playwright-Aufnahme).
import Phaser from 'phaser';
import { loadBattleAssets, type TextureSource } from '../assets';
import { ENEMY_RIGS } from '../enemyManifest';
import { ENEMY_ANIMS, RIG_UNITS, animDuration, createEnemyRig, rigTop, type EnemyAnim, type EnemyRigDef } from '../enemyRig';

const LABELS: Record<EnemyAnim, string> = {
  idle: 'Leerlauf', breathe: 'Atmen/Schweben', attack: 'Angriff', cast: 'Zauber', hit: 'Treffer', heal: 'Heilung', status: 'Status', defeat: 'Niederlage',
};
/** Aussagekräftiger Zeitpunkt je Animation (Anteil der Dauer) für den Gesamtbogen. */
const PEAK: Record<EnemyAnim, number> = { idle: 0.25, breathe: 0.5, attack: 0.5, cast: 0.5, hit: 0.2, heal: 0.4, status: 0.3, defeat: 0.6 };
const FRACTIONS = [0, 0.25, 0.5, 0.75, 1];
const SERIES = ['training_dummy', 'enchanted_broom', 'runaway_fire_spirit', 'book_wyrm', 'shadow_spirit', 'frostling', 'crystal_warden', 'rune_golem', 'arcane_crystal'];

const params = new URLSearchParams(location.search);
const single = params.get('enemy');
const quality: 'low' | 'high' = params.get('low') === '1' ? 'low' : 'high';
const reducedMotion = params.get('calm') === '1';
const enemies = single ? [single] : SERIES;

interface Cell { def: EnemyRigDef; anim: EnemyAnim; t: number; label: string }

function cells(): { rows: Cell[][]; rowLabels: string[]; colLabels: string[] } {
  if (single) {
    const def = ENEMY_RIGS[single]!;
    return {
      rows: ENEMY_ANIMS.map((anim) => FRACTIONS.map((f) => ({ def, anim, t: Math.round(animDuration(def, anim) * f), label: '' }))),
      rowLabels: ENEMY_ANIMS.map((a) => LABELS[a]),
      colLabels: FRACTIONS.map((f) => `${Math.round(f * 100)} %`),
    };
  }
  return {
    rows: enemies.map((k) => ENEMY_ANIMS.map((anim) => ({ def: ENEMY_RIGS[k]!, anim, t: Math.round(animDuration(ENEMY_RIGS[k]!, anim) * PEAK[anim]), label: '' }))),
    rowLabels: enemies,
    colLabels: ENEMY_ANIMS.map((a) => LABELS[a]),
  };
}

class GalleryScene extends Phaser.Scene {
  constructor() { super('gallery'); }

  async create(): Promise<void> {
    const install = (key: string, src: TextureSource) => {
      if (this.textures.exists(key)) return;
      if (src instanceof HTMLCanvasElement) this.textures.addCanvas(key, src);
      else this.textures.addImage(key, src);
    };
    const res = await loadBattleAssets('training', { install }, enemies);
    const { rows, rowLabels, colLabels } = cells();
    const W = this.scale.width, H = this.scale.height;
    const left = 150, top = 40;
    const cw = (W - left - 10) / colLabels.length, ch = (H - top - 10) / rows.length;
    const font = { fontFamily: 'sans-serif', fontSize: '14px', color: '#e8ddff' };
    colLabels.forEach((l, i) => this.add.text(left + cw * (i + 0.5), 12, l, font).setOrigin(0.5, 0));
    rows.forEach((row, r) => {
      const y0 = top + ch * r;
      this.add.rectangle(0, y0, W, ch, r % 2 ? 0x161228 : 0x1b1630).setOrigin(0);
      this.add.text(8, y0 + ch / 2, rowLabels[r]!, font).setOrigin(0, 0.5);
      for (const [c, cell] of row.entries()) {
        const cx = left + cw * (c + 0.5), floor = y0 + ch - 10;
        this.add.line(0, 0, cx - cw * 0.4, floor, cx + cw * 0.4, floor, 0x8056cc, 0.5).setOrigin(0);
        // Alle Gegner gleich hoch (Rig-Einheiten über dem Fußpunkt) – Größenverhältnisse zeigt die Arena.
        const k = Math.min((ch - 28) / Math.max(rigTop(cell.def, quality), 1), cw / 75);
        const rig = createEnemyRig(this, cell.def, { quality, reducedMotion });
        rig.container.setPosition(cx, floor).setScale(k * (RIG_UNITS / 100));
        rig.pose(cell.anim, cell.t);
        this.add.text(cx + cw * 0.45, y0 + 4, `${cell.t} ms`, { ...font, fontSize: '11px', color: '#9a8fc0' }).setOrigin(1, 0);
      }
    });
    const missing = res.missing.filter((m) => m.startsWith('enemy:'));
    this.add.text(8, 12, missing.length ? `prozedural: ${missing.map((m) => m.split(':').slice(1).join(':')).join(', ')}` : 'alle Teile gemalt', { ...font, fontSize: '11px', color: missing.length ? '#ffb0a0' : '#9fe0b0', wordWrap: { width: left - 16 } });
    (window as unknown as { __enemyGalleryReady?: boolean; __enemyGalleryMissing?: string[] }).__enemyGalleryMissing = missing;
    (window as unknown as { __enemyGalleryReady?: boolean }).__enemyGalleryReady = true;
  }
}

const root = document.getElementById('root')!;
new Phaser.Game({
  type: Phaser.AUTO, parent: root, backgroundColor: '#0b1020', banner: false, audio: { noAudio: true },
  scale: { mode: Phaser.Scale.NONE, width: root.clientWidth, height: root.clientHeight },
  render: { antialias: true }, scene: [GalleryScene],
});
