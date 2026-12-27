// Vollständige Ereignisabdeckung (M3-C Task 23): Die Tabelle unten nennt jeden CombatEventType mit einer typischen
// Payload und der erwarteten Darstellung (Art im DOM-Spiegel `data-feedback`). Der Typ `Record<CombatEventType, …>`
// erzwingt beim Kompilieren einen Eintrag je Typ; zur Laufzeit wird die Liste zusätzlich gegen den Server
// (EventLog::TYPES) geprüft. Jede Darstellung muss auf jedem Grafikprofil, voll und kurz, mit und ohne reduzierte
// Bewegung erscheinen – nie als „Unbekanntes Ereignis“.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FeedbackMirror, type FeedbackKind } from './feedback';
import { planPlayback, type PlaybackContext, type PlaybackSpeed } from './eventPlayer';
import { StepRunner, castsOf, type StepHost } from './stepRunner';
import { COMBAT_EVENT_TYPES, type CombatEvent, type CombatEventType } from './types';
import { loadChoreographies } from './vfx/choreography';
import type { GraphicsProfile } from '../state/graphicsProfile';

interface Coverage { payload: Record<string, unknown>; shows: FeedbackKind; text?: RegExp }

const COVERAGE: Record<CombatEventType, Coverage> = {
  round_start: { payload: { round: 3 }, shows: 'banner', text: /Runde 3/ },
  essence_gain: { payload: { slot: 0, amount: 2 }, shows: 'essence_gain', text: /\+2 Essenz/ },
  draw: { payload: { slot: 0, count: 2 }, shows: 'banner', text: /2 Karten gezogen/ },
  mercy_draw: { payload: { slot: 0 }, shows: 'banner', text: /Notkarte/ },
  exchange: { payload: { slot: 0 }, shows: 'banner', text: /getauscht/ },
  cast: { payload: { actor: 0, target: 1, spell: 'inferno.glutfunke', school: 'inferno', essence: 1 }, shows: 'banner', text: /Glutfunke/ },
  hit: { payload: { actor: 0, target: 1 }, shows: 'hit', text: /Treffer/ },
  miss: { payload: { actor: 0, target: 1, reason: 'roll' }, shows: 'miss', text: /Verfehlt/ },
  crit: { payload: { actor: 0, target: 1 }, shows: 'crit', text: /Kritisch/ },
  damage: { payload: { source: 0, target: 1, amount: 28, hp: 77, school: 'inferno', crit: false }, shows: 'damage', text: /28/ },
  absorb: { payload: { target: 0, amount: 12, key: 'shield' }, shows: 'absorb', text: /Absorbiert 12/ },
  heal: { payload: { target: 0, amount: 13, hp: 90 }, shows: 'heal', text: /\+13/ },
  status_add: { payload: { target: 1, key: 'burn', turns: 2, stacks: 1, school: 'inferno' }, shows: 'status_add', text: /Verbrennung/ },
  status_tick: { payload: { target: 1, key: 'burn', amount: 4, hp: 60 }, shows: 'damage', text: /4/ },
  status_expire: { payload: { target: 1, key: 'burn', reason: 'duration' }, shows: 'status_expire', text: /Verbrennung/ },
  reaction: { payload: { key: 'wildfire', target: 1, contributors: [0], consumed: 'burn', pair: ['inferno', 'nature'] }, shows: 'banner', text: /Wildfeuer/ },
  summon: { payload: { slot: 2, name: 'Arkaner Kristall' }, shows: 'banner', text: /Arkaner Kristall erscheint/ },
  shield_break: { payload: { target: 0, key: 'shield' }, shows: 'shield_break', text: /Schild gebrochen/ },
  phase_change: { payload: { slot: 1, to: 2, name: 'Zorn des Wächters' }, shows: 'banner', text: /Zorn des Wächters/ },
  announce: { payload: { actor: 1, spell: 'enemy.x.y', inRounds: 1 }, shows: 'banner', text: /Ankündigung/ },
  defeat: { payload: { slot: 1 }, shows: 'banner', text: /Besiegt/ },
  flee: { payload: { slot: 0 }, shows: 'banner', text: /Flucht/ },
  pause: { payload: {}, shows: 'banner', text: /pausiert/ },
  resume: { payload: {}, shows: 'banner', text: /fortgesetzt/ },
  timeout: { payload: {}, shows: 'banner', text: /Zeit abgelaufen/ },
  result: { payload: { result: 'victory' }, shows: 'banner', text: /Sieg/ },
  reward: { payload: { xp: 32, gold: 7 }, shows: 'banner', text: /Belohnung/ },
  status_resist: { payload: { target: 1, status: 'stun', reason: 'immune' }, shows: 'immune', text: /Immun/ },
  announce_cancel: { payload: { source: 1, reason: 'stunned' }, shows: 'banner', text: /abgebrochen/ },
};

/** Zeichen-Host, der jeden Aufruf mitzählt (Informationselemente und Effekte). */
function countingHost(): { host: StepHost; drawn: string[] } {
  const drawn: string[] = [];
  const rec = (name: string) => () => { drawn.push(name); };
  const host = new Proxy({} as StepHost, {
    get: (_t, prop: string) => {
      if (prop === 'slotPoint') return (slot: number) => (slot >= 0 && slot < 4 ? { x: slot * 100, y: 200 } : null);
      if (prop === 'center') return () => ({ x: 200, y: 150 });
      if (prop === 'summonPoint') return () => null;
      if (prop === 'teamSlots') return (slot: number) => [slot];
      if (prop === 'foeSlots') return (slot: number) => (slot === 0 ? [1] : [0]);
      if (prop === 'wait') return () => Promise.resolve();
      if (prop === 'then') return undefined;
      return rec(prop);
    },
  });
  return { host, drawn };
}

let seq = 0;
const ev = (type: CombatEventType): CombatEvent => ({ seq: ++seq, round: 3, type, payload: COVERAGE[type].payload });
const PROFILES: GraphicsProfile[] = ['low', 'high', 'ultra'];
const SPEEDS: PlaybackSpeed[] = [1, 2, 'short'];

async function render(type: CombatEventType, profile: GraphicsProfile, speed: PlaybackSpeed, reducedMotion: boolean) {
  const unknown: string[] = [];
  const ctx: PlaybackContext = {
    speed, profile, reducedMotion, choreos: loadChoreographies(), youSlot: 0, spellNames: { 'inferno.glutfunke': 'Glutfunke' },
    onUnknownEvent: (e) => unknown.push(e.type),
  };
  const events = [ev(type)];
  const plan = planPlayback(events, ctx);
  const mirror = new FeedbackMirror(document.body);
  const { host, drawn } = countingHost();
  const runner = new StepRunner(host, { cameraShake: !reducedMotion, mirror, particleBudget: reducedMotion ? 0 : 15 });
  runner.setCasts(castsOf(events));
  for (const it of plan) await runner.run(it);
  const shown = [...mirror.el.querySelectorAll<HTMLElement>('[data-feedback]')].map((e) => ({ kind: e.dataset.feedback, text: e.textContent ?? '' }));
  mirror.destroy();
  return { plan, unknown, shown, drawn };
}

describe('Ereignisabdeckung: jeder CombatEventType hat eine Darstellung', () => {
  it('die Tabelle nennt genau die Ereignistypen des Clients und des Servers (EventLog::TYPES)', () => {
    expect(Object.keys(COVERAGE).sort()).toEqual([...COMBAT_EVENT_TYPES].sort());
    const php = readFileSync(join(process.cwd(), 'backend/src/Domain/Combat/Engine/EventLog.php'), 'utf8');
    const block = /public const TYPES = \[([\s\S]*?)\];/.exec(php)?.[1] ?? '';
    const server = [...block.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect(server.length).toBeGreaterThan(0);
    expect([...server].sort()).toEqual([...COMBAT_EVENT_TYPES].sort());
  });

  it.each([...COMBAT_EVENT_TYPES])('%s: erscheint auf jedem Profil, jeder Geschwindigkeit, mit und ohne reduzierte Bewegung', async (type) => {
    const want = COVERAGE[type];
    for (const profile of PROFILES) {
      for (const speed of SPEEDS) {
        for (const reduced of [false, true]) {
          const label = `${type} ${profile} ${speed} ${reduced ? 'reduziert' : 'Bewegung'}`;
          const r = await render(type, profile, speed, reduced);
          expect(r.unknown, label).toEqual([]);
          expect(r.plan.some((i) => i.info), label).toBe(true);
          expect(r.shown.some((s) => s.kind === want.shows && (want.text === undefined || want.text.test(s.text))), `${label}: ${JSON.stringify(r.shown)}`).toBe(true);
          expect(r.shown.some((s) => /Unbekanntes Ereignis/.test(s.text)), label).toBe(false);
          // Gezeichnet wird mindestens die Rückmeldung bzw. das Banner selbst.
          expect(r.drawn.some((d) => d === 'feedback' || d === 'banner'), label).toBe(true);
        }
      }
    }
  });

  it('Gegenprobe: ein erfundener Typ fällt als „Unbekanntes Ereignis“ auf und wird gemeldet', async () => {
    const unknown: string[] = [];
    const plan = planPlayback([{ seq: 1, round: 1, type: 'teleport' as CombatEventType, payload: {} }], {
      speed: 1, profile: 'high', reducedMotion: false, choreos: loadChoreographies(), onUnknownEvent: (e) => unknown.push(e.type),
    });
    expect(unknown).toEqual(['teleport']);
    expect(plan.some((i) => i.params.text === 'Unbekanntes Ereignis')).toBe(true);
  });
});
