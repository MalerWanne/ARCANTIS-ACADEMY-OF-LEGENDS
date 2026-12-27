import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CUES, ENEMIES, LOOPING_MUSIC, MUSIC_CROSSFADE_S, REACTIONS, SPELLS, isCueKey, type CueKey } from './cues';

const ROOT = join(__dirname, '..', '..', '..');
const AUDIO_DIR = join(ROOT, 'client', 'public', 'audio');

const readJson = <T>(rel: string): T => JSON.parse(readFileSync(join(ROOT, rel), 'utf8')) as T;

function contentSpells(): string[] {
  return readdirSync(join(ROOT, 'content/spells')).filter((f) => f.endsWith('.json'))
    .flatMap((f) => readJson<{ spells: { key: string }[] }>(`content/spells/${f}`).spells.map((s) => s.key));
}

function listAudio(dir: string, prefix = ''): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? listAudio(join(dir, d.name), `${prefix}${d.name}/`) : [`${prefix}${d.name}`]);
}

describe('Klang-Hinweise (CUES)', () => {
  it('jeder CueKey hat einen prozeduralen Rückfall mit hörbarer, begrenzter Hüllkurve', () => {
    const keys = Object.keys(CUES) as CueKey[];
    // 24 Zauber × 2 + 10 Gegner × 3 + 4 Reaktionen + 6 Oberfläche + 5 Musik + Stufenaufstieg + Übergang
    // + Feuerwyrm (Brüllen, Atem) + Frosttitan, Wächter, Schattenhand (je 2) + 8 Effektklänge der Signaturzauber
    // + Task 22: Sonnenphönix, Uhr (je 2) + 5 Effektklänge (Chor, Riss, Einschlag, Zeitstillstand, Zerspringen)
    // + Task 23: 9 Effektklänge der Grund- und Zweitzauber = 129
    expect(keys.length).toBe(129);
    for (const k of keys) {
      const p = CUES[k]!.procedural;
      expect(p, k).toBeDefined();
      expect(p.dur, k).toBeGreaterThan(0);
      expect(p.gain, k).toBeGreaterThan(0);
      expect(p.gain, k).toBeLessThanOrEqual(0.5);
      expect(p.freq, k).toBeGreaterThan(20);
    }
  });

  it('deckt alle Zauber aus content/spells ab (Wirken und Treffer), keine erfundenen', () => {
    const spells = contentSpells();
    expect(spells.length).toBe(24);
    expect(Object.values(SPELLS).flat().sort()).toEqual([...spells].sort());
    for (const s of spells) {
      expect(isCueKey(`spell.${s}.cast`), s).toBe(true);
      expect(isCueKey(`spell.${s}.hit`), s).toBe(true);
    }
    const cueSpells = new Set(Object.keys(CUES).filter((k) => k.startsWith('spell.')).map((k) => k.replace(/^spell\./, '').replace(/\.(cast|hit)$/, '')));
    expect([...cueSpells].sort()).toEqual([...spells].sort());
  });

  it('jede Elementarreaktion hat eine eigene prozedurale Klangfarbe (Task 23)', () => {
    const specs = REACTIONS.map((r) => JSON.stringify(CUES[`reaction.${r}`]?.procedural));
    expect(new Set(specs).size).toBe(REACTIONS.length);
  });

  it('deckt alle Gegner (Angriff, Treffer, Besiegt) und alle Reaktionen ab', () => {
    const enemies = readJson<{ enemies: { key: string }[] }>('content/enemies.json').enemies.map((e) => e.key);
    expect([...ENEMIES].sort()).toEqual([...enemies].sort());
    for (const e of enemies) for (const a of ['attack', 'hit', 'defeat']) expect(isCueKey(`enemy.${e}.${a}`), `${e}.${a}`).toBe(true);
    const reactions = readJson<{ reactions: { key: string }[] }>('content/reactions.json').reactions.map((r) => r.key);
    expect([...REACTIONS].sort()).toEqual([...reactions].sort());
    for (const r of reactions) expect(isCueKey(`reaction.${r}`), r).toBe(true);
  });

  it('enthält die Oberflächen-, Musik-, Ergebnis- und Übergangs-Cues', () => {
    for (const k of ['ui.draw', 'ui.select', 'ui.confirm', 'ui.essence_gain', 'ui.essence_spend', 'ui.exchange',
      'music.battle', 'music.boss', 'music.victory', 'music.defeat', 'music.tutorial', 'result.levelup', 'transition.enter',
      'summon.feuerwyrm.roar', 'summon.feuerwyrm.breath', 'summon.frost_titan.roar', 'summon.frost_titan.smash',
      'summon.world_tree_guardian.rise', 'summon.world_tree_guardian.lash', 'summon.shadow_hand.rise', 'summon.shadow_hand.grasp',
      'spellfx.frost.freeze', 'spellfx.frost.shatter', 'spellfx.tempest.thunder', 'spellfx.tempest.wind', 'spellfx.nature.roots',
      'spellfx.nature.bloom', 'spellfx.umbra.rift', 'spellfx.umbra.curse',
      'summon.sun_phoenix.cry', 'summon.sun_phoenix.dive', 'summon.giant_clock.tick', 'summon.giant_clock.toll',
      'spellfx.celestial.choir', 'spellfx.astral.rift', 'spellfx.astral.impact', 'spellfx.chronos.freeze', 'spellfx.chronos.shatter',
      'spellfx.inferno.blaze', 'spellfx.frost.tinkle', 'spellfx.tempest.crackle', 'spellfx.nature.rustle', 'spellfx.umbra.slash',
      'spellfx.umbra.whisper', 'spellfx.celestial.chime', 'spellfx.astral.twinkle', 'spellfx.chronos.tick']) {
      expect(isCueKey(k), k).toBe(true);
    }
    expect(isCueKey('spell.inferno.gibtsnicht.cast')).toBe(false);
  });

  it('Musik läuft über den Musikbus, alles andere über den Effektbus; Schleifen mit Überblendung', () => {
    for (const [k, def] of Object.entries(CUES)) expect(def.bus, k).toBe(k.startsWith('music.') ? 'music' : 'sfx');
    expect([...LOOPING_MUSIC].sort()).toEqual(['battle', 'boss', 'tutorial']);
    expect(MUSIC_CROSSFADE_S).toBeGreaterThan(0);
    for (const m of ['battle', 'boss', 'tutorial'] as const) expect(CUES[`music.${m}`]!.procedural.loop, m).toBe(true);
  });

  it('jede genannte Datei liegt als .ogg und .m4a vor, und jede ausgelieferte Datei wird benutzt', () => {
    const referenced = new Set(Object.values(CUES).flatMap((d) => (d.file ? [d.file] : [])));
    expect(referenced.size).toBe(23);
    for (const f of referenced) {
      expect(existsSync(join(AUDIO_DIR, `${f}.ogg`)), `${f}.ogg`).toBe(true);
      expect(existsSync(join(AUDIO_DIR, `${f}.m4a`)), `${f}.m4a`).toBe(true);
    }
    const shipped = listAudio(AUDIO_DIR).map((f) => f.replace(/\.(ogg|m4a)$/, ''));
    for (const f of shipped) expect(referenced.has(f), `ungenutzt: ${f}`).toBe(true);
  });

  it('Schuldateien gelten für alle Zauber der Schule; Eissplitter hat eine eigene Wirkdatei', () => {
    expect(CUES['spell.inferno.ruf_des_feuerwyrms.cast']!.file).toBe('sfx/inferno-cast');
    expect(CUES['spell.inferno.glutfunke.hit']!.file).toBe('sfx/inferno-hit');
    expect(CUES['spell.frost.eissplitter.cast']!.file).toBe('sfx/frost-eissplitter-cast');
    expect(CUES['spell.frost.eissplitter.hit']!.file).toBe('sfx/frost-hit');
    expect(CUES['music.boss']!.file).toBe('music/boss-draft');
    expect(CUES['enemy.training_dummy.attack']!.file).toBeUndefined();
    expect(CUES['ui.select'].file).toBeUndefined();
  });

  it('keine Speicher-URLs im Code der Cues (nur relative Dateinamen)', () => {
    const src = readFileSync(join(__dirname, 'cues.ts'), 'utf8');
    expect(src).not.toMatch(/https?:\/\//);
    for (const def of Object.values(CUES)) if (def.file) expect(def.file).toMatch(/^(sfx|music)\/[a-z0-9-]+$/);
  });
});
