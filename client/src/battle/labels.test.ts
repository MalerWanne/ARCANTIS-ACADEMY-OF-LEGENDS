import { describe, expect, it } from 'vitest';
import statusesJson from '@content/statuses.json';
import reactionsJson from '@content/reactions.json';
import { cardDetailLines, conditionText, effectText, reactionLabel, statusLabel, valueText } from './labels';
import type { CardDef } from './types';

describe('Anzeigenamen', () => {
  it('jeder Status im Content hat einen deutschen Namen (kein Rohschlüssel)', () => {
    for (const s of statusesJson.statuses) {
      expect(statusLabel(s.key)).toBe(s.name);
      expect(statusLabel(s.key)).not.toBe(s.key);
    }
  });
  it('jede Reaktion im Content hat einen deutschen Namen', () => {
    for (const r of reactionsJson.reactions) expect(reactionLabel(r.key)).toBe(r.name);
  });
  it('unbekannte oder gefährliche Schlüssel fallen auf neutrale Wörter zurück', () => {
    expect(statusLabel('__proto__')).toBe('Effekt');
    expect(statusLabel(undefined)).toBe('Effekt');
    expect(reactionLabel('toString')).toBe('Reaktion');
    expect(statusLabel('rune_shield')).toBe('Runenschild');
  });
});

describe('Kartentexte aus strukturierten Daten', () => {
  it('Bedingungen auf Deutsch', () => {
    expect(conditionText({ resonance_at_least: 1 })).toBe('bei Resonanz ≥ 1');
    expect(conditionText({ target_has_status: 'burn' })).toBe('gegen brennende Ziele');
    expect(conditionText({ hp_below_pct: 35 })).toBe('bei LP unter 35 %');
    expect(conditionText({ target_has_status: 'stun' })).toBe('gegen betäubte Ziele');
    expect(conditionText({ target_has_status: 'regeneration' })).toBe('gegen Ziele mit Regeneration');
  });
  it('bedingter Zusatzschaden', () => {
    expect(effectText({ kind: 'damage', target: 'enemy', amount: 16, condition: { resonance_at_least: 1 } }, 'enemy')).toBe('+16 Schaden bei Resonanz ≥ 1');
    expect(effectText({ kind: 'damage', target: 'enemy', amount: 40, condition: { target_has_status: 'burn' } }, 'enemy')).toBe('+40 Schaden gegen brennende Ziele');
  });
  it('Status, Schild, Ziehen, Essenz, Dauer, Reinigung', () => {
    expect(effectText({ kind: 'status', target: 'enemy', status: 'burn', amount: 8, turns: 3, stacks: 2 }, 'enemy')).toBe('Verbrennung 8 ×2 · 3 Runden');
    expect(effectText({ kind: 'shield', target: 'self', amount: 40, turns: 2 }, 'enemy')).toBe('Schild 40 auf dich · 2 Runden');
    expect(effectText({ kind: 'draw', target: 'self', amount: 1 }, 'enemy')).toBe('Ziehe 1 Karte');
    expect(effectText({ kind: 'essence', target: 'self', amount: 2 }, 'enemy')).toBe('+2 Essenz');
    expect(effectText({ kind: 'modify_duration', target: 'enemy', amount: 1, side: 'debuffs' }, 'enemy')).toBe('Negative Effekte (Ziel) +1 Runde');
    expect(effectText({ kind: 'cleanse', target: 'self', amount: 2 }, 'enemy')).toBe('Entfernt 2 negative Effekte auf dich');
    expect(effectText({ kind: 'heal_pct', target: 'self', amount: 50 }, 'enemy')).toBe('Heilt dich um 50 % des Schadens');
    expect(effectText({ kind: 'neu', target: 'self' }, 'enemy')).toBe('Weiterer Effekt');
  });
  it('Detailzeilen: Hauptwert zuerst, dann Effekte', () => {
    const c: CardDef = {
      key: 'x', name: 'X', school: 'inferno', rarity: 'signature', essence: 7, mana: 20, accuracy: 85, target: 'enemy', speed: 'slow',
      value: { kind: 'damage', amount: 205 },
      effects: [{ kind: 'damage', target: 'enemy', amount: 40, condition: { target_has_status: 'burn' } }, { kind: 'status', target: 'enemy', status: 'burn', amount: 8, turns: 3, stacks: 2 }],
      text: '',
    };
    expect(cardDetailLines(c)).toEqual(['205 Schaden', '+40 Schaden gegen brennende Ziele', 'Verbrennung 8 ×2 · 3 Runden']);
    expect(valueText({ value: { kind: 'none', amount: 0 } })).toBeNull();
  });
});
