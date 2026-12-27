import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DESTROY_EVENT, safeTween } from './tweenSafety';

/** Spielobjekt-Attrappe mit Ereignissen wie Phaser (once/emit). */
class Obj {
  private handlers = new Map<string, (() => void)[]>();
  once(ev: string, fn: () => void) { this.handlers.set(ev, [...(this.handlers.get(ev) ?? []), fn]); }
  destroy() { const list = this.handlers.get(DESTROY_EVENT) ?? []; this.handlers.delete(DESTROY_EVENT); list.forEach((f) => f()); }
}

function host() {
  const live = new Set<{ targets: unknown[] }>();
  return {
    live,
    tweens: {
      add(cfg: never) { const t = { targets: ([] as unknown[]).concat((cfg as { targets: unknown }).targets) }; live.add(t); return t; },
      killTweensOf(target: unknown) { for (const t of [...live]) if (t.targets.includes(target)) live.delete(t); },
    },
  };
}

describe('safeTween (Task 26: endlose Tweens enden mit ihrem Ziel)', () => {
  it('Zerstören des Ziels beendet seinen endlosen Tween; andere Tweens laufen weiter', () => {
    const h = host();
    const ring = new Obj(), glow = new Obj();
    safeTween(h, { targets: ring, angle: 360, repeat: -1 });
    safeTween(h, { targets: glow, alpha: 0.3, yoyo: true, repeat: -1 });
    expect(h.live.size).toBe(2);
    ring.destroy();
    expect(h.live.size).toBe(1);
    expect([...h.live][0]!.targets).toEqual([glow]);
    glow.destroy();
    expect(h.live.size).toBe(0);
  });

  it('mehrere Ziele: das erste zerstörte beendet den gemeinsamen Tween', () => {
    const h = host();
    const pool = new Obj(), halo = new Obj();
    safeTween(h, { targets: [pool, halo], alpha: 0.2, repeat: -1 });
    halo.destroy();
    expect(h.live.size).toBe(0);
  });

  it('Ziele ohne Ereignisse (Zahlenobjekte, Kamera) und ein schon abgebauter Tween-Manager sind harmlos', () => {
    const h = host();
    const counter = { v: 0 };
    expect(() => safeTween(h, { targets: counter, v: 1 })).not.toThrow();
    const o = new Obj();
    const broken = { tweens: { add: () => ({}), killTweensOf: () => { throw new Error('zerstört'); } } };
    safeTween(broken, { targets: o, x: 1 });
    expect(() => o.destroy()).not.toThrow();
  });
});

describe('Kampfeffekte: jeder endlose Tween läuft über safeTween bzw. ein tw(), das safeTween nutzt', () => {
  it('kein repeat: -1 über scene.tweens.add direkt (client/src/battle/**)', () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (e.isDirectory()) walk(join(dir, e.name));
        else if (e.name.endsWith('.ts') && !e.name.endsWith('.test.ts')) files.push(join(dir, e.name));
      }
    };
    walk('client/src/battle');
    const offenders: string[] = [];
    for (const f of files) {
      const lines = readFileSync(f, 'utf8').split('\n');
      if (f.endsWith('tweenSafety.ts')) continue;
      lines.forEach((line, i) => {
        if (!line.includes('repeat: -1')) return;
        // Der nächstgelegene Tween-Aufruf darüber (höchstens 4 Zeilen) muss safeTween oder ein tw() sein.
        for (let j = i; j >= Math.max(0, i - 4); j--) {
          const l = lines[j]!;
          const at = Math.max(l.lastIndexOf('tweens.add('), l.lastIndexOf('safeTween('), l.lastIndexOf('this.tw('));
          if (at < 0) continue;
          if (l.lastIndexOf('tweens.add(') === at) offenders.push(`${f}:${i + 1}`);
          return;
        }
        offenders.push(`${f}:${i + 1}`);
      });
    }
    expect(offenders).toEqual([]);
    // Die tw()-Hilfen der Bossbühne und der Signaturen leiten über safeTween.
    for (const f of ['client/src/battle/bossFx.ts', 'client/src/battle/sigKit.ts']) expect(readFileSync(f, 'utf8')).toMatch(/tw\(cfg[^)]*\): void \{\s*(\/\/[^\n]*\s*)?safeTween\(/);
  });
});
