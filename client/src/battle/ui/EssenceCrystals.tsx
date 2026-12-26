// Essenz als Kristallreihe (0–10, Wert aus CombatView). Die Zahl steht immer daneben (profilunabhängig).
import { COMBAT_CONFIG } from '@shared/data';

export function EssenceCrystals({ value, max = COMBAT_CONFIG.essence.max, cost = 0 }: { value: number; max?: number; cost?: number }) {
  const v = Math.max(0, Math.min(max, value));
  return (
    <div className="bt-essence" role="meter" aria-label="Essenz" aria-valuemin={0} aria-valuemax={max} aria-valuenow={v} aria-valuetext={`${v} von ${max} Essenz`}>
      <span className="bt-essence-row" aria-hidden="true">
        {Array.from({ length: max }, (_, i) => {
          // Kosten der gewählten Karte: diese Kristalle würden verbraucht (nur Hinweis, der Server rechnet).
          const spend = cost > 0 && i < v && i >= v - cost;
          return (
            <svg key={i} className={`bt-crystal ${i < v ? 'is-on' : ''} ${spend ? 'is-spend' : ''}`} viewBox="0 0 10 16">
              <path d="M5 0.6 L9.2 5.6 L5 15.4 L0.8 5.6 Z" />
              <path d="M0.8 5.6 H9.2 M5 0.6 V15.4" className="bt-crystal-facet" />
            </svg>
          );
        })}
      </span>
      <span className="bt-essence-num"><strong>{v}</strong><span>/{max}</span></span>
    </div>
  );
}
