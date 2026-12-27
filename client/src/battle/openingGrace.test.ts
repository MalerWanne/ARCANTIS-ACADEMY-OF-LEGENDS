import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { transitionDuration, transitionTimeline } from './transition';
import { introDuration } from './bossStaging';

// M3-C Task 26 (Befund Task 24): Die Frist von Runde 1 legt allein der Server fest (CombatEngine::openingGraceMs).
// Er rechnet die längste Fassung von Übergang und Boss-Erwachen ein; dieser Test hält die Zahlen beider Seiten gleich,
// damit eine längere Inszenierung im Client nicht wieder unbemerkt Entscheidungszeit frisst.
const php = readFileSync('backend/src/Domain/Combat/Engine/CombatEngine.php', 'utf8');
const constant = (name: string): number => {
  const m = new RegExp(`const ${name} = (\\d+);`).exec(php);
  if (!m) throw new Error(`${name} fehlt in CombatEngine.php`);
  return Number(m[1]);
};

describe('Abspielzugabe der ersten Runde (Server) deckt die Inszenierung des Clients', () => {
  it('Übergang Welt → Arena: volle Fassung ≤ OPENING_GRACE_MS, kurze und Blende darunter', () => {
    const grace = constant('OPENING_GRACE_MS');
    expect(transitionDuration(transitionTimeline({ short: false, reducedMotion: false }))).toBeLessThanOrEqual(grace);
    expect(transitionDuration(transitionTimeline({ short: true, reducedMotion: false }))).toBeLessThanOrEqual(grace);
    expect(transitionDuration(transitionTimeline({ short: false, reducedMotion: true }))).toBeLessThanOrEqual(grace);
    expect(grace).toBe(2200);
  });

  it('Erwachen des Bosses: jede Fassung (voll, kurz, reduzierte Bewegung) ≤ BOSS_INTRO_GRACE_MS', () => {
    const grace = constant('BOSS_INTRO_GRACE_MS');
    for (const short of [false, true]) for (const reducedMotion of [false, true]) {
      expect(introDuration({ short, reducedMotion })).toBeLessThanOrEqual(grace);
    }
    expect(introDuration({ short: false, reducedMotion: false })).toBe(grace);
  });
});
