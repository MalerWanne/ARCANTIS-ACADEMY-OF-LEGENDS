import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type Phaser from 'phaser';
import {
  ENEMY_ANIMS, ROOT, animDuration, composeRig, createEnemyRig, rigTop, sampleAnim, statusTintColor,
  type EnemyRigDef, type Keyframe,
} from './enemyRig';
import { ENEMY_RIGS, enemyPartFile, enemyPartTextures, enemyRigDef } from './enemyManifest';

const none: Keyframe[] = [];
function def(over: Partial<EnemyRigDef> = {}): EnemyRigDef {
  return {
    key: 'test',
    parts: [
      { id: 'body', texture: 'enemy:test:body', pivot: [0.5, 1], z: 1, size: [40, 60], at: [0, 0] },
      { id: 'arm', texture: 'enemy:test:arm', pivot: [0.5, 0], parent: 'body', z: 2, size: [10, 30], at: [10, -50] },
      { id: 'hand', texture: 'enemy:test:hand', pivot: [0.5, 0.5], parent: 'arm', z: 3, size: [8, 8], at: [0, 30] },
    ],
    anims: { idle: none, breathe: none, attack: none, cast: none, hit: none, heal: none, status: none, defeat: none },
    ...over,
  };
}

describe('Keyframe-Interpolation', () => {
  const d = def({ anims: {
    idle: none, breathe: none, cast: none, hit: none, heal: none, status: none,
    attack: [{ t: 0, part: 'arm', rot: 0 }, { t: 100, part: 'arm', rot: 1 }, { t: 0, part: ROOT, x: 0 }, { t: 200, part: ROOT, x: -20 }],
    defeat: [{ t: 0, part: ROOT, alpha: 1 }, { t: 400, part: ROOT, alpha: 0 }],
  } });

  it('Endpunkte exakt, Mitte halbiert, danach hält der letzte Wert', () => {
    expect(sampleAnim(d, 'attack', 0).get('arm')?.rot).toBe(0);
    expect(sampleAnim(d, 'attack', 50).get('arm')?.rot).toBeCloseTo(0.5, 9);
    expect(sampleAnim(d, 'attack', 100).get('arm')?.rot).toBe(1);
    expect(sampleAnim(d, 'attack', 150).get('arm')?.rot).toBe(1);
    expect(sampleAnim(d, 'attack', 100).get(ROOT)?.x).toBeCloseTo(-10, 9);
  });

  it('weich ein- und ausgeblendet (Smoothstep): ein Viertel der Zeit ergibt weniger als ein Viertel des Wegs', () => {
    const q = sampleAnim(d, 'attack', 25).get('arm')!.rot;
    expect(q).toBeGreaterThan(0);
    expect(q).toBeLessThan(0.25);
    expect(q).toBeCloseTo(0.15625, 9);
  });

  it('Kanäle ohne Keyframe bleiben in der Ruhelage', () => {
    const arm = sampleAnim(d, 'attack', 50).get('arm')!;
    expect(arm).toMatchObject({ x: 0, y: 0, sx: 1, sy: 1, alpha: 1 });
    expect(sampleAnim(d, 'attack', 50).get('body')).toMatchObject({ x: 0, y: 0, rot: 0, sx: 1, sy: 1, alpha: 1 });
  });

  it('Dauer = letzter Keyframe; idle läuft in Schleife', () => {
    expect(animDuration(d, 'attack')).toBe(200);
    expect(animDuration(d, 'defeat')).toBe(400);
    const loop = def({ anims: { ...d.anims, idle: [{ t: 0, part: ROOT, y: 0 }, { t: 500, part: ROOT, y: -4 }, { t: 1000, part: ROOT, y: 0 }] } });
    expect(sampleAnim(loop, 'idle', 1500).get(ROOT)?.y).toBeCloseTo(sampleAnim(loop, 'idle', 500).get(ROOT)!.y, 9);
  });
});

describe('Hierarchie', () => {
  it('Kinder erben Lage, Drehung und Deckkraft ihrer Eltern', () => {
    const d = def();
    const local = sampleAnim(d, 'idle', 0);
    local.set('body', { x: 5, y: 0, rot: Math.PI / 2, sx: 1, sy: 1, alpha: 0.5 });
    const w = composeRig(d, local);
    // Körperdrehpunkt bei (5, 0); Arm sitzt (10, −50) daneben → um 90° gedreht bei (5 + 50, 10).
    expect(w.get('body')!.x).toBeCloseTo(5, 9);
    expect(w.get('arm')!.x).toBeCloseTo(55, 9);
    expect(w.get('arm')!.y).toBeCloseTo(10, 9);
    expect(w.get('arm')!.rot).toBeCloseTo(Math.PI / 2, 9);
    // Hand (0, 30) unter dem Arm → nach der Drehung links davon.
    expect(w.get('hand')!.x).toBeCloseTo(25, 9);
    expect(w.get('hand')!.y).toBeCloseTo(10, 9);
    expect(w.get('hand')!.alpha).toBeCloseTo(0.5, 9);
  });

  it('der Wurzelknoten bewegt die ganze Figur', () => {
    const d = def();
    const local = sampleAnim(d, 'idle', 0);
    local.set(ROOT, { x: -12, y: -3, rot: 0, sx: 2, sy: 2, alpha: 1 });
    const w = composeRig(d, local);
    expect(w.get('body')).toMatchObject({ x: -12, y: -3 });
    expect(w.get('arm')!.x).toBeCloseTo(-12 + 20, 9);
    expect(w.get('arm')!.sx).toBeCloseTo(2, 9);
  });

  it('Teile mit minProfile high entfallen im Profil Niedrig', () => {
    const d = def({ parts: [...def().parts, { id: 'aura', texture: 'enemy:test:aura', pivot: [0.5, 0.5], z: 0, size: [60, 60], minProfile: 'high' }] });
    expect(composeRig(d, sampleAnim(d, 'idle', 0), { quality: 'high' }).has('aura')).toBe(true);
    expect(composeRig(d, sampleAnim(d, 'idle', 0), { quality: 'low' }).has('aura')).toBe(false);
  });
});

describe('Manifest der Gegner', () => {
  const enemies = (JSON.parse(readFileSync('content/enemies.json', 'utf8')) as { enemies: { key: string; school: string; kind: string }[] }).enemies;

  it('je Gegner aus content/enemies.json genau ein Rig mit passender Schule', () => {
    expect(Object.keys(ENEMY_RIGS).sort()).toEqual(enemies.map((e) => e.key).sort());
    for (const e of enemies) expect(ENEMY_RIGS[e.key]!.school, e.key).toBe(e.school);
  });

  it('Teile sind eindeutig, Eltern existieren, keine Zyklen, jede Animation vorhanden', () => {
    for (const d of Object.values(ENEMY_RIGS)) {
      const ids = d.parts.map((p) => p.id);
      expect(new Set(ids).size, d.key).toBe(ids.length);
      expect(ids).not.toContain(ROOT);
      for (const p of d.parts) {
        if (p.parent) expect(ids, `${d.key}.${p.id}`).toContain(p.parent);
        let cur = p.parent, steps = 0;
        while (cur && steps < 50) { cur = d.parts.find((x) => x.id === cur)!.parent; steps++; }
        expect(steps, `${d.key}.${p.id} ohne Zyklus`).toBeLessThan(50);
        expect(p.texture).toBe(`enemy:${d.key}:${p.id}`);
      }
      for (const a of ENEMY_ANIMS) {
        expect(d.anims[a], `${d.key}.${a}`).toBeDefined();
        for (const k of d.anims[a]) expect([ROOT, ...ids], `${d.key}.${a}`).toContain(k.part);
      }
    }
  });

  it('Proportionen: die Puppe ist nicht kleiner als die Spielfigur, Boss und Golem überragen sie', () => {
    expect(ENEMY_RIGS.training_dummy!.scale).toBeGreaterThanOrEqual(1);
    expect(ENEMY_RIGS.rune_golem!.scale).toBeGreaterThan(1.2);
    expect(ENEMY_RIGS.forgotten_guardian!.scale).toBeGreaterThan(ENEMY_RIGS.rune_golem!.scale!);
  });

  it('jede Silhouette ist unterscheidbar (Formen der Teile)', () => {
    const sig = Object.values(ENEMY_RIGS).map((d) => d.parts.map((p) => `${p.shape}:${p.size?.join('x')}`).sort().join('|'));
    expect(new Set(sig).size).toBe(sig.length);
  });

  it('jede Niederlage endet unsichtbar', () => {
    for (const d of Object.values(ENEMY_RIGS)) {
      const w = composeRig(d, sampleAnim(d, 'defeat', animDuration(d, 'defeat')));
      for (const [id, p] of w) expect(p.alpha, `${d.key}.${id}`).toBe(0);
    }
  });

  it('Texturen: Schlüssel je Teil, künftige Dateien unter battle/enemies/<key>/<teil>.webp', () => {
    expect(enemyPartTextures('frostling')).toContain('enemy:frostling:body');
    expect(enemyPartFile('frostling', 'body')).toBe('enemies/frostling/body.webp');
    // Unbekannter Gegner: schlichtes Ersatz-Rig, nie ein Absturz.
    expect(enemyRigDef('unbekannt').parts.length).toBeGreaterThan(0);
    expect(enemyRigDef('unbekannt').key).toBe('unbekannt');
  });
});

describe('Reduzierte Bewegung', () => {
  it('Schweben wird zur statischen Pose', () => {
    const d = ENEMY_RIGS.runaway_fire_spirit!;
    const a = composeRig(d, sampleAnim(d, 'idle', 0));
    const b = composeRig(d, sampleAnim(d, 'idle', 700));
    expect(a.get('body')!.y).not.toBeCloseTo(b.get('body')!.y, 3);
    const ra = composeRig(d, sampleAnim(d, 'idle', 0, { reducedMotion: true }));
    const rb = composeRig(d, sampleAnim(d, 'idle', 700, { reducedMotion: true }));
    expect(rb).toEqual(ra);
  });

  it('Einmal-Animationen ohne Wege und Drehungen, Ausblenden bleibt', () => {
    for (const d of Object.values(ENEMY_RIGS)) {
      for (const anim of ['attack', 'cast', 'hit', 'heal', 'status'] as const) {
        const mid = sampleAnim(d, anim, animDuration(d, anim) / 2, { reducedMotion: true });
        for (const [id, p] of mid) expect({ id, x: p.x, y: p.y, rot: p.rot }, `${d.key}.${anim}`).toEqual({ id, x: 0, y: 0, rot: 0 });
      }
      const end = composeRig(d, sampleAnim(d, 'defeat', animDuration(d, 'defeat'), { reducedMotion: true }));
      for (const p of end.values()) expect(p.alpha).toBe(0);
    }
  });
});

describe('Statusfarben', () => {
  it('Verbrennung, Kälte und Gift färben, unbekannte Zustände nicht', () => {
    expect(statusTintColor('burn')).not.toBeNull();
    expect(statusTintColor('chilled')).not.toBeNull();
    expect(statusTintColor('poison')).not.toBeNull();
    expect(statusTintColor('burn')).not.toBe(statusTintColor('chilled'));
    expect(statusTintColor('cleanse')).toBeNull();
    expect(statusTintColor(null)).toBeNull();
  });
});

/* ------------------------------------------------------------ EnemyRig mit Szenen-Attrappe */

interface FakeObj { x: number; y: number; rotation: number; scaleX: number; scaleY: number; alpha: number; visible: boolean; tint: number | null; width: number; height: number; children: FakeObj[]; destroyed: boolean; key?: string }
function fakeScene(textures: string[] = []) {
  const made: FakeObj[] = [];
  const obj = (key?: string): FakeObj & Record<string, unknown> => {
    const o: FakeObj & Record<string, unknown> = {
      x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, alpha: 1, visible: true, tint: null, width: 40, height: 80, children: [], destroyed: false, key,
    };
    Object.assign(o, {
      add(c: FakeObj | FakeObj[]) { o.children.push(...(Array.isArray(c) ? c : [c])); return o; },
      setOrigin() { return o; }, setDepth() { return o; },
      setPosition(x: number, y: number) { o.x = x; o.y = y; return o; },
      setRotation(r: number) { o.rotation = r; return o; },
      setScale(x: number, y?: number) { o.scaleX = x; o.scaleY = y ?? x; return o; },
      setAlpha(a: number) { o.alpha = a; return o; },
      setVisible(v: boolean) { o.visible = v; return o; },
      setTint(t: number) { o.tint = t; return o; },
      clearTint() { o.tint = null; return o; },
      destroy() { o.destroyed = true; },
    });
    made.push(o);
    return o;
  };
  const scene = {
    add: { container: () => obj() },
    make: { image: (cfg: { key: string }) => obj(cfg.key) },
    textures: { exists: (k: string) => textures.includes(k) },
    events: { once: () => undefined },
  };
  return { scene: scene as unknown as Phaser.Scene, made };
}

describe('EnemyRig', () => {
  const d = ENEMY_RIGS.training_dummy!;
  const all = d.parts.map((p) => p.texture);

  it('baut ein Bild je Teil mit vorhandener Textur und nimmt die Ruhepose ein', () => {
    const { scene, made } = fakeScene(all);
    const rig = createEnemyRig(scene, d);
    expect(made.filter((o) => o.key).map((o) => o.key).sort()).toEqual([...all].sort());
    expect(rig.anim).toBe('idle');
  });

  it('attack spielt einmal und kehrt in idle zurück; onComplete wird gerufen', () => {
    const { scene } = fakeScene(all);
    const rig = createEnemyRig(scene, d);
    let done = 0;
    rig.play('attack', { onComplete: () => done++ });
    expect(rig.anim).toBe('attack');
    rig.update(animDuration(d, 'attack') + 10);
    expect(rig.anim).toBe('idle');
    expect(done).toBe(1);
  });

  it('defeat endet unsichtbar und bleibt es', () => {
    const { scene } = fakeScene(all);
    const rig = createEnemyRig(scene, d);
    rig.play('defeat');
    rig.update(animDuration(d, 'defeat') + 10);
    rig.update(5000);
    expect(rig.anim).toBe('defeat');
    expect(rig.visible).toBe(false);
    expect(rig.container.visible).toBe(false);
  });

  it('eine begonnene Niederlage wird von Treffern nicht unterbrochen; settle(false) holt die Figur zurück', () => {
    const { scene } = fakeScene(all);
    const rig = createEnemyRig(scene, d);
    rig.play('defeat');
    rig.update(100);
    rig.play('hit');
    expect(rig.anim).toBe('defeat');
    rig.settle(false);
    expect(rig.anim).toBe('idle');
    expect(rig.visible).toBe(true);
  });

  it('settle(true) springt ohne Animation in die Endlage (Wiedereinstieg)', () => {
    const { scene } = fakeScene(all);
    const rig = createEnemyRig(scene, d);
    rig.settle(true);
    expect(rig.visible).toBe(false);
    rig.settle(false);
    expect(rig.visible).toBe(true);
    expect(rig.container.visible).toBe(true);
  });

  it('Statusfarbe tönt alle Teile, null hebt sie auf', () => {
    const { scene, made } = fakeScene(all);
    const rig = createEnemyRig(scene, d);
    rig.setStatusTint('burn');
    rig.update(16);
    const imgs = made.filter((o) => o.key);
    for (const img of imgs) expect(img.tint).toBe(statusTintColor('burn'));
    rig.setStatusTint(null);
    rig.update(16);
    for (const img of imgs) expect(img.tint).toBeNull();
  });

  it('reducedMotion: idle steht still', () => {
    const { scene } = fakeScene(all);
    const rig = createEnemyRig(scene, ENEMY_RIGS.runaway_fire_spirit!, { reducedMotion: true });
    const ys: number[] = [];
    for (let i = 0; i < 5; i++) { rig.update(300); ys.push(rig.partPose('body')?.y ?? NaN); }
    expect(new Set(ys.map((y) => y.toFixed(4))).size).toBe(1);
  });

  it('Atmen/Schweben läuft unter dem Angriff weiter (kein Sprung zum Boden) und friert in der Niederlage ein', () => {
    const spirit = ENEMY_RIGS.shadow_spirit!;
    const { scene } = fakeScene(spirit.parts.map((p) => p.texture));
    const rig = createEnemyRig(scene, spirit);
    rig.update(600); // Viertel der Periode: deutlich über dem Boden
    const before = rig.partPose('cloak')!.y;
    rig.play('attack');
    rig.update(1);
    // Der Angriff bewegt die Wurzel nur waagerecht; die Schwebehöhe bleibt (Abweichung < 0,5 Einheiten).
    expect(Math.abs(rig.partPose('cloak')!.y - before)).toBeLessThan(0.5);
    rig.play('defeat');
    rig.update(200);
    const frozen = composeRig(spirit, sampleAnim(spirit, 'defeat', 200, { breatheMs: 601 }));
    expect(rig.partPose('hood')!.y).toBeCloseTo(frozen.get('hood')!.y, 6);
  });

  it('Status: kurzes Zucken, danach zurück in den Leerlauf; reduzierte Bewegung hält still', () => {
    const { scene } = fakeScene(all);
    const rig = createEnemyRig(scene, d);
    let done = 0;
    rig.play('status', { onComplete: () => done++ });
    rig.update(animDuration(d, 'status') / 3);
    expect(rig.anim).toBe('status');
    rig.update(animDuration(d, 'status'));
    expect(rig.anim).toBe('idle');
    expect(done).toBe(1);
    const calm = sampleAnim(d, 'status', animDuration(d, 'status') / 3, { reducedMotion: true });
    for (const [id, p] of calm) expect({ id, x: p.x, rot: p.rot }).toEqual({ id, x: 0, rot: 0 });
  });

  it('pose friert eine Animation auf einem Zeitpunkt ein (Entwicklerübersicht)', () => {
    const { scene } = fakeScene(all);
    const rig = createEnemyRig(scene, d);
    rig.pose('attack', 330);
    const want = composeRig(d, sampleAnim(d, 'attack', 330, { breatheMs: 330 }));
    expect(rig.partPose('head')!.x).toBeCloseTo(want.get('head')!.x, 9);
    expect(rig.anim).toBe('attack');
  });

  it('destroy räumt auf, danach sind Aufrufe wirkungslos', () => {
    const { scene, made } = fakeScene(all);
    const rig = createEnemyRig(scene, d);
    rig.destroy();
    expect(made.every((o) => o.destroyed)).toBe(true);
    expect(() => { rig.play('hit'); rig.update(16); rig.setStatusTint('burn'); }).not.toThrow();
  });
});

describe('rigTop', () => {
  it('Höhe über dem Fußpunkt ohne Lichtschein; der Boss überragt die Puppe', () => {
    const top = (k: string) => rigTop(ENEMY_RIGS[k]!) * ENEMY_RIGS[k]!.scale!;
    expect(rigTop(ENEMY_RIGS.training_dummy!)).toBeGreaterThan(85);
    expect(rigTop(ENEMY_RIGS.training_dummy!)).toBeLessThan(110);
    expect(top('forgotten_guardian')).toBeGreaterThan(top('training_dummy') * 1.5);
  });
});
