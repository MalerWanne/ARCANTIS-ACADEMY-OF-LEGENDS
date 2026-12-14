import { useMemo } from 'react';
import type { Appearance, SchoolKey } from '@shared/data';
import type { CharacterStats } from '../../net/api';
import { characterDataUrl } from '../../game/sprites';
import { barFraction, formatGold, xpFraction } from './format';

interface Props {
  name: string;
  level: number;
  school: SchoolKey;
  appearance: Appearance;
  /** Werte nur aus der Serverantwort (GET /world/state bzw. Portal-Antwort). */
  stats: CharacterStats;
  gold: number;
}

const num = (n: number) => n.toLocaleString('de-DE');

function Bar({ kind, label, value, max }: { kind: 'health' | 'mana'; label: string; value: number; max: number }) {
  return (
    <div className={`hudbar hudbar--${kind}`} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} aria-valuetext={`${num(value)} von ${num(max)}`}>
      <span className="hudbar-fill" style={{ transform: `scaleX(${barFraction(value, max)})` }} />
      <span className="hudbar-key" aria-hidden="true">{kind === 'health' ? 'LP' : 'MP'}</span>
      <span className="hudbar-text">{num(value)} / {num(max)}</span>
    </div>
  );
}

/** Plakette oben links: Porträt (Kopf der Rig-Ansicht „s“), Name, Stufe, LP/Mana, Erfahrung, Gold. */
export function HudPlate({ name, level, school, appearance, stats, gold }: Props) {
  // Dieselbe Zeichnung wie das Rig in der Welt (Ansicht von vorn); der Rahmen schneidet den Kopf aus.
  const portrait = useMemo(() => characterDataUrl(appearance, school, {}, 's'), [appearance, school]);
  const xpInLevel = stats.xp - stats.xpLevelStart, xpSpan = stats.xpNext - stats.xpLevelStart;
  return (
    <section className="hud-plate" aria-label="Charakter">
      <div className="hud-portrait" aria-hidden="true">
        <img src={portrait} alt="" draggable={false} />
        <span className="hud-portrait-level">{level}</span>
      </div>
      <div className="hud-plate-body">
        <p className="hud-plate-head">
          <span className="hud-name">{name}</span>
          <span className="hud-level">Stufe {level}</span>
        </p>
        <Bar kind="health" label="Lebenspunkte" value={stats.hp} max={stats.hpMax} />
        <Bar kind="mana" label="Mana" value={stats.mana} max={stats.manaMax} />
        <div className="hud-plate-foot">
          <span className="hud-xp-key" aria-hidden="true">EP</span>
          <div className="hud-xp" role="meter" aria-label="Erfahrung" aria-valuemin={0} aria-valuemax={xpSpan} aria-valuenow={xpInLevel}
            aria-valuetext={`${num(stats.xp)} von ${num(stats.xpNext)} Erfahrungspunkten`} title={`Erfahrung ${num(stats.xp)} / ${num(stats.xpNext)}`}>
            <span className="hud-xp-fill" style={{ transform: `scaleX(${xpFraction(stats)})` }} />
          </div>
          <p className="hud-gold" aria-label={`Gold: ${formatGold(gold)}`}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.2" fill="url(#hud-coin)" stroke="#6b4a1c" strokeWidth="1" /><circle cx="8" cy="8" r="3.8" fill="none" stroke="#6b4a1c" strokeWidth="0.7" opacity="0.7" />
              <defs><radialGradient id="hud-coin" cx="40%" cy="35%" r="70%"><stop offset="0%" stopColor="#fff1cf" /><stop offset="55%" stopColor="#ddb66b" /><stop offset="100%" stopColor="#a9823f" /></radialGradient></defs></svg>
            <span className="hud-gold-value">{formatGold(gold)}</span>
          </p>
        </div>
      </div>
    </section>
  );
}
