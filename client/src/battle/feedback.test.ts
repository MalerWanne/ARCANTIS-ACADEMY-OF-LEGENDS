import { describe, expect, it } from 'vitest';
import statusesJson from '@content/statuses.json';
import { FEEDBACK_KINDS, FeedbackMirror, feedbackOf, floatPath, stackOffset } from './feedback';
import { planPlayback, type PlaybackContext } from './eventPlayer';
import { StepRunner, type StepHost } from './stepRunner';
import { GENERIC_ICON, STATUS_ICON_URLS, statusIcon } from './icons';
import { parseChoreography } from './vfx/choreography';
import fallbackJson from './vfx/_fallback.json';
import type { CombatEvent, CombatEventType } from './types';
import type { GraphicsProfile } from '../state/graphicsProfile';

let seq = 100;
const ev = (type: CombatEventType, payload: Record<string, unknown> = {}): CombatEvent => ({ seq: ++seq, round: 1, type, payload });
const ctx = (o: Partial<PlaybackContext> = {}): PlaybackContext => ({
  speed: 1, profile: 'high', reducedMotion: false, choreos: new Map([['_fallback', parseChoreography(fallbackJson)]]), onUnknownEvent: () => undefined, youSlot: 0, ...o,
});

/** Leerer Zeichen-Host: nur der DOM-Spiegel zählt. */
function quietHost(): StepHost {
  const noop = () => undefined;
  return {
    slotPoint: (slot) => ({ x: slot * 100, y: 200 }), center: () => ({ x: 0, y: 0 }), feedback: noop, banner: noop, ring: noop, projectile: noop,
    beam: noop, particles: noop, area: noop, portal: noop, summonFx: noop, groundEffect: noop, flash: noop, shake: noop, darken: noop,
    slowmo: noop, cameraFocus: noop, cameraZoom: noop, sfx: noop, hitReact: noop, wait: () => Promise.resolve(),
  };
}

/** Spielt Ereignisse durch Planer und Engine und liefert den DOM-Spiegel als [art, text, slot]. */
async function mirrorOf(events: CombatEvent[], o: Partial<PlaybackContext> = {}): Promise<[string, string, string | undefined][]> {
  const mirror = new FeedbackMirror(document.body);
  const runner = new StepRunner(quietHost(), { cameraShake: true, mirror });
  for (const it of planPlayback(events, ctx(o))) await runner.run(it);
  const out = [...mirror.el.querySelectorAll<HTMLElement>('[data-feedback]')].map((e) => [e.dataset.feedback!, e.textContent ?? '', e.dataset.slot] as [string, string, string | undefined]);
  mirror.destroy();
  return out;
}

describe('Treffer-Rückmeldung (Planer → Engine → DOM-Spiegel)', () => {
  it('jede verlangte Art erscheint mit Text aus der Payload', async () => {
    const got = await mirrorOf([
      ev('cast', { actor: 0, spell: 'inferno.glutfunke', target: 1, essence: 2 }),
      ev('hit', { actor: 0, target: 1 }),
      ev('crit', { actor: 0, target: 1 }),
      ev('damage', { source: 0, target: 1, amount: 42, hp: 58, crit: true }),
      ev('absorb', { target: 1, key: 'shield', amount: 15, remaining: 0 }),
      ev('shield_break', { target: 1, key: 'shield' }),
      ev('status_add', { target: 1, key: 'burn', turns: 2, stacks: 1 }),
      ev('status_resist', { target: 1, status: 'stun', reason: 'immune' }),
      ev('cast', { actor: 1, spell: 'enemy.x.stoss', target: 0, essence: 1 }),
      ev('miss', { actor: 1, target: 0, reason: 'roll' }),
      ev('heal', { target: 0, amount: 7, hp: 77 }),
      ev('round_start', { round: 2 }),
      ev('essence_gain', { slot: 0, amount: 1, essence: 3 }),
      ev('status_expire', { target: 1, key: 'burn', reason: 'expired' }),
    ], { spellNames: { 'inferno.glutfunke': 'Glutfunke' } });
    expect(got).toEqual([
      ['banner', 'Glutfunke', undefined], ['essence_spend', '−2 Essenz', '0'], ['hit', 'Treffer', '1'], ['crit', 'Kritisch!', '1'],
      ['damage', '−42', '1'], ['absorb', 'Absorbiert 15', '1'], ['shield_break', 'Schild gebrochen', '1'], ['status_add', '+ Verbrennung', '1'],
      ['immune', 'Immun', '1'],
      ['banner', 'Gegnerzauber', undefined], ['essence_spend', '−1 Essenz', '1'], ['miss', 'Verfehlt', '0'], ['heal', '+7', '0'],
      ['banner', 'Runde 2', undefined], ['essence_gain', '+1 Essenz', '0'], ['status_expire', '− Verbrennung', '1'],
    ]);
  });

  it('Status-Ticks mit Betrag zeigen Schaden bzw. Heilung mit Symbol und tragen die LP aus dem Ereignis', async () => {
    const tick = ev('status_tick', { source: 0, target: 1, key: 'burn', amount: 6, school: null, hp: 31 });
    const regen = ev('status_tick', { source: 0, target: 0, key: 'regeneration', amount: 4, hp: 60 });
    const stun = ev('status_tick', { target: 1, key: 'stun', effect: 'skip_action' });
    expect(await mirrorOf([tick, regen, stun])).toEqual([['damage', '−6', '1'], ['heal', '+4', '0'], ['status_tick', '• Betäubung: setzt aus', '1']]);
    const items = planPlayback([tick], ctx()).filter((i) => i.info);
    expect(items[0]?.params).toMatchObject({ hp: 31, amount: 6, slot: 1 });
    expect(feedbackOf(items[0]!)?.icon).toBe('burn');
  });

  it('Krit-Schaden ist hervorgehoben, Statussymbole tragen ihr Symbol', async () => {
    const mirror = new FeedbackMirror(document.body);
    const runner = new StepRunner(quietHost(), { cameraShake: true, mirror });
    for (const it of planPlayback([ev('damage', { target: 1, amount: 9, crit: true }), ev('status_add', { target: 1, key: 'chilled' })], ctx())) await runner.run(it);
    expect(mirror.el.querySelector<HTMLElement>('[data-feedback="damage"]')?.dataset.crit).toBe('true');
    expect(mirror.el.querySelector<HTMLElement>('[data-feedback="status_add"]')?.dataset.icon).toBe('chilled');
    mirror.destroy();
  });

  it('gleiche Rückmeldung auf jeder Grafikstufe und bei reduzierter Bewegung', async () => {
    const events = [ev('cast', { actor: 0, spell: 'a.b', target: 1, essence: 1 }), ev('damage', { target: 1, amount: 5 }), ev('status_add', { target: 1, key: 'poison' })];
    const base = await mirrorOf(events);
    for (const profile of ['low', 'ultra'] as GraphicsProfile[]) {
      for (const reducedMotion of [false, true]) {
        for (const speed of [1, 2, 'short'] as const) expect(await mirrorOf(events, { profile, reducedMotion, speed })).toEqual(base);
      }
    }
  });

  it('erfindet nichts: ohne Zahl in der Payload steht keine Zahl da', async () => {
    const got = await mirrorOf([ev('damage', { target: 1 }), ev('heal', { target: 0 }), ev('essence_gain', { slot: 0 })]);
    expect(got).toEqual([['essence_gain', 'Essenz', '0']]);
    for (const [, text] of got) expect(text).not.toMatch(/\d/);
  });

  it('feedbackOf: Effekte ohne Ereignis liefern nichts, unbekannte Art fällt auf „hit“ zurück', () => {
    expect(feedbackOf({ seq: 1, group: 0, at: 0, dur: 1, kind: 'number', params: { text: '−5' }, info: false })).toBeNull();
    expect(feedbackOf({ seq: 1, group: 0, at: 0, dur: 1, kind: 'beam', params: {}, info: true })).toBeNull();
    expect(feedbackOf({ seq: 1, group: 0, at: 0, dur: 1, kind: 'number', params: { text: 'x', feedback: 'constructor' }, info: true })?.kind).toBe('hit');
    expect(FEEDBACK_KINDS).toContain('essence_spend');
  });
});

describe('Platzierung', () => {
  it('Zahlen steigen nie über die Kampfleiste: Start und Ziel werden darunter gehalten', () => {
    // Anker weit unten: freier Aufstieg.
    expect(floatPath(300, 40, 30, 100)).toEqual({ from: 300, to: 260 });
    // Anker knapp unter der Leiste: Aufstieg verkürzt, Oberkante (to − Texthöhe) bleibt ≥ Leiste.
    const near = floatPath(140, 40, 30, 100);
    expect(near.to - 30).toBeGreaterThanOrEqual(100);
    expect(near).toEqual({ from: 140, to: 130 });
    // Anker in der Leiste (große Figur): nach unten geschoben, kein Aufstieg in die Leiste.
    expect(floatPath(80, 40, 30, 100)).toEqual({ from: 130, to: 130 });
    // Ohne Bewegung (reduzierte Bewegung): bleibt stehen.
    expect(floatPath(300, 0, 30, 100)).toEqual({ from: 300, to: 300 });
  });

  it('gleichzeitige Rückmeldungen beginnen stufenweise tiefer (Spalte statt Überlagerung)', () => {
    expect([0, 1, 2].map((n) => stackOffset(n, 0.5))).toEqual([0, 15, 30]);
    expect(stackOffset(-3, 1)).toBe(0);
    expect(stackOffset(Number.NaN, 1)).toBe(0);
  });
});

describe('Statussymbole', () => {
  it('jeder Status aus dem Content hat ein eigenes SVG, dazu Runenschild und ein allgemeines Symbol', () => {
    for (const s of (statusesJson as { statuses: { key: string }[] }).statuses) {
      expect(STATUS_ICON_URLS[s.key], s.key).toBeTruthy();
      expect(statusIcon(s.key).icon).toBe(s.key);
    }
    expect(statusIcon('rune_shield')).toEqual({ icon: 'rune_shield', side: 'buff' });
    expect(STATUS_ICON_URLS[GENERIC_ICON]).toBeTruthy();
  });

  it('Seite aus dem Content; Unbekanntes und Prototyp-Schlüssel → allgemeines Symbol', () => {
    expect(statusIcon('burn').side).toBe('debuff');
    expect(statusIcon('regeneration').side).toBe('buff');
    for (const k of ['constructor', '__proto__', 'unbekannt', '', null]) expect(statusIcon(k).icon, String(k)).toBe(GENERIC_ICON);
  });
});

describe('DOM-Spiegel', () => {
  it('ist zugänglich (role=log, aria-live) und begrenzt', () => {
    const m = new FeedbackMirror(document.body, 3);
    expect(m.el.getAttribute('role')).toBe('log');
    expect(m.el.getAttribute('aria-live')).toBe('polite');
    for (let i = 0; i < 5; i++) m.push({ kind: 'damage', text: `−${i}`, tone: 'damage', slot: 1, seq: i, strong: false, icon: null, side: null });
    expect([...m.el.querySelectorAll('[data-feedback]')].map((e) => e.textContent)).toEqual(['−2', '−3', '−4']);
    expect(m.el.textContent).toBe('−2 −3 −4 ');
    m.destroy();
    expect(document.body.contains(m.el)).toBe(false);
  });
});
