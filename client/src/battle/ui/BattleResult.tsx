// Sieg- und Niederlagenbildschirm (Spec 9.4, M3-C Task 25) und Anzeige einer ausstehenden, eben ausgezahlten
// Belohnung (Entscheidung E1). Alle Werte stammen aus der Serverantwort (rewards / rewardsGranted / summary); der
// Bildschirm enthüllt sie nur nacheinander. Reduzierte Bewegung zeigt alles sofort und ohne Bewegung, „Kurze
// Animationen“ kürzt die Abfolge – keine Information fällt weg.
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { REVEAL_STEPS, revealTimes, summaryRows, unlockedList, xpBarPlan, type RevealStep, type RewardShown } from '../result';
import type { CombatSummary } from '../types';
import { SpellCardFace } from './SpellCard';

const MILESTONE_TEXT: Record<string, string> = {
  'tutorial.combat': 'Kampftutorial abgeschlossen',
  'boss.forgotten_guardian.first': 'Erster Sieg über den Vergessenen Wächter',
};

/** Welche Stufen sind schon enthüllt (Zeitplan aus revealTimes)? */
function useReveal(times: Record<RevealStep, number>): Set<RevealStep> {
  const [shown, setShown] = useState<Set<RevealStep>>(() => new Set(REVEAL_STEPS.filter((s) => times[s] === 0)));
  const key = REVEAL_STEPS.map((s) => times[s]).join(',');
  useEffect(() => {
    const timers = REVEAL_STEPS.filter((s) => times[s] > 0).map((s) => window.setTimeout(() => setShown((prev) => new Set(prev).add(s)), times[s]));
    return () => timers.forEach((t) => window.clearTimeout(t));
    // times ist je Anzeige fest (key)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return shown;
}

/**
 * Erfahrungsleiste: läuft vom Stand vor dem Sieg zum Stand danach; bei einem Stufenaufstieg erst bis zum Ende der alten
 * Stufe, dann Lichtstrahl und animierte Stufenzahl, danach in der neuen Stufe weiter. Ohne Bewegung: Endstand.
 */
function XpBar({ reward, active, still, short }: { reward: RewardShown; active: boolean; still: boolean; short: boolean }) {
  const plan = useMemo(() => xpBarPlan(reward.progress), [reward.progress]);
  const [stage, setStage] = useState<'from' | 'fill' | 'beam' | 'reset' | 'to'>(still ? 'to' : 'from');
  useEffect(() => {
    if (!active || still || !plan) return;
    const k = short ? 1 / 3 : 1;
    const t1 = window.setTimeout(() => setStage('fill'), 30);
    const t2 = plan.levelUp ? window.setTimeout(() => setStage('beam'), 900 * k) : 0;
    const t3 = plan.levelUp ? window.setTimeout(() => setStage('reset'), 2000 * k) : 0;
    const t4 = plan.levelUp ? window.setTimeout(() => setStage('to'), 2000 * k + 60) : 0;
    return () => { [t1, t2, t3, t4].forEach((t) => window.clearTimeout(t)); };
  }, [active, still, short, plan]);
  if (!plan) return <p className="br-line br-xp-plain">+{reward.xp.toLocaleString('de-DE')} EP</p>;
  const levelUp = plan.levelUp;
  let width: number;
  if (stage === 'from') width = plan.fromPct;
  else if (stage === 'fill') width = levelUp ? 100 : plan.toPct;
  else if (stage === 'beam') width = 100;
  else if (stage === 'reset') width = 0;
  else width = plan.toPct;
  // Neue Stufe: Leiste springt ohne Übergang auf 0 („reset“) und läuft dann („to“) auf den neuen Stand.
  const level = stage === 'to' || stage === 'reset' ? plan.levelTo : plan.levelFrom;
  // Zahlen passend zum gezeigten Stand: vorher, alte Stufe voll (Aufstieg) oder nachher.
  let shownXp = plan.inLevel, shownNeed = plan.needed;
  if (stage === 'from') { shownXp = plan.beforeIn; shownNeed = plan.beforeNeeded; }
  else if (levelUp && (stage === 'fill' || stage === 'beam')) { shownXp = plan.beforeNeeded; shownNeed = plan.beforeNeeded; }
  const showUp = levelUp && stage !== 'from' && stage !== 'fill';
  const instant = still || stage === 'reset';
  return (
    <div className={`br-xp ${showUp ? 'is-levelup' : ''}`} data-stage={stage}>
      <p className="br-line br-xp-gain"><strong>+{reward.xp.toLocaleString('de-DE')} EP</strong></p>
      <div
        className="rbar rbar--xp br-xp-bar" role="meter" aria-label={`Erfahrung Stufe ${plan.levelTo}`}
        aria-valuemin={0} aria-valuemax={plan.needed} aria-valuenow={plan.inLevel}
      >
        <div className="rbar-fill br-xp-fill" style={{ width: `${width}%`, transitionDuration: instant ? '0ms' : `${short ? 300 : 850}ms` }} />
        <span className="rbar-text">Stufe {level} · {shownXp.toLocaleString('de-DE')} / {shownNeed.toLocaleString('de-DE')} EP</span>
      </div>
      {showUp && (
        <div className="br-levelup" role="status">
          {!still && <span className="br-beam" aria-hidden="true" />}
          <span className="br-levelup-label">Stufenaufstieg!</span>
          <span className={`br-levelup-num ${still ? '' : 'is-pop'}`} aria-label={`Stufe ${plan.levelTo}`}>{plan.levelTo}</span>
        </div>
      )}
    </div>
  );
}

function Unlocks({ reward, shimmer, still }: { reward: RewardShown; shimmer: boolean; still: boolean }) {
  const list = unlockedList(reward.unlocks, reward.unlockedCards);
  if (list.length === 0) return null;
  return (
    <section className="br-unlocks" aria-label="Freigeschaltete Zauber">
      <h3 className="br-sub">{list.length === 1 ? 'Neuer Zauber' : 'Neue Zauber'}</h3>
      <ul className="br-cards">
        {list.map(({ key, card }, i) => (
          <li key={key} className={`br-card ${still ? '' : 'is-flying'}`} style={{ '--i': i } as CSSProperties}>
            {card ? (
              <>
                <div className="br-card-face"><SpellCardFace card={card} blocked={null} compact shimmer={shimmer} /></div>
                <span className="br-card-name">{card.name}</span>
              </>
            ) : <span className="br-card-name">{key}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Stats({ summary }: { summary: CombatSummary | undefined }) {
  const rows = summaryRows(summary);
  if (rows.length === 0) return null;
  return (
    <section className="br-stats" aria-label="Kampfstatistik">
      <h3 className="br-sub">Kampfstatistik</h3>
      <dl className="br-stats-grid">
        {rows.map((r) => <div key={r.key} data-stat={r.key}><dt>{r.label}</dt><dd>{r.value.toLocaleString('de-DE')}</dd></div>)}
      </dl>
    </section>
  );
}

export interface VictoryProps {
  reward: RewardShown | null;
  /** Belohnungsschritt gescheitert: folgt mit der nächsten Anfrage (rewardPending). */
  pending: boolean;
  /** Tutorial bereits abgeschlossen: keine erneute Belohnung. */
  alreadyDone: boolean;
  milestones: string[];
  summary: CombatSummary | undefined;
  reducedMotion: boolean;
  short: boolean;
  shimmer: boolean;
  onLeave: () => void;
}

export function VictoryScreen({ reward, pending, alreadyDone, milestones, summary, reducedMotion, short, shimmer, onLeave }: VictoryProps) {
  const times = useMemo(() => revealTimes({ reducedMotion, short, levelUp: reward?.leveled ?? false }), [reducedMotion, short, reward?.leveled]);
  const shown = useReveal(times);
  const is = (s: RevealStep) => shown.has(s);
  return (
    <div className={`bt-end-backdrop br-backdrop br-backdrop--victory ${reducedMotion ? 'is-still' : ''}`}>
      <section className="br br--victory" role="dialog" aria-modal="true" aria-labelledby="br-title" data-reveal={[...shown].join(' ')}>
        <header className="br-banner">
          {!reducedMotion && <span className="br-banner-rays" aria-hidden="true" />}
          <h2 id="br-title" className="br-title">Sieg</h2>
        </header>
        <div className="br-body">
          {reward && (
            <>
              <div className={`br-step ${is('xp') ? 'is-in' : ''}`} data-step="xp"><XpBar reward={reward} active={is('xp')} still={reducedMotion} short={short} /></div>
              <p className={`br-step br-line br-gold ${is('gold') ? 'is-in' : ''}`} data-step="gold">
                <span className="br-coin" aria-hidden="true" />+{reward.gold.toLocaleString('de-DE')} Gold
              </p>
              <div className={`br-step ${is('unlocks') ? 'is-in' : ''}`} data-step="unlocks"><Unlocks reward={reward} shimmer={shimmer} still={reducedMotion} /></div>
            </>
          )}
          {milestones.length > 0 && (
            <ul className={`br-step br-milestones ${is('gold') ? 'is-in' : ''}`} aria-label="Fortschritt">
              {milestones.map((m) => <li key={m}>{MILESTONE_TEXT[m] ?? m}</li>)}
            </ul>
          )}
          {pending && <p className="br-line">Die Belohnung wird mit deiner nächsten Aktion gutgeschrieben.</p>}
          {alreadyDone && <p className="br-line">Bereits abgeschlossen – keine erneute Belohnung.</p>}
          <div className={`br-step ${is('stats') ? 'is-in' : ''}`} data-step="stats"><Stats summary={summary} /></div>
        </div>
        <footer className={`br-step br-actions ${is('actions') ? 'is-in' : ''}`}>
          <button type="button" className="bt-seal bt-seal--wide" onClick={onLeave} autoFocus>
            <span className="bt-seal-label">Zurück in die Welt</span>
          </button>
        </footer>
      </section>
    </div>
  );
}

export function DefeatScreen({ summary, reducedMotion, onLeave }: { summary: CombatSummary | undefined; reducedMotion: boolean; onLeave: () => void }) {
  return (
    <div className={`bt-end-backdrop br-backdrop br-backdrop--defeat ${reducedMotion ? 'is-still' : ''}`}>
      <section className="br br--defeat" role="dialog" aria-modal="true" aria-labelledby="br-title" aria-describedby="br-defeat-text">
        <header className="br-banner">
          {!reducedMotion && <span className="br-mist" aria-hidden="true" />}
          <h2 id="br-title" className="br-title">Niederlage</h2>
        </header>
        <div className="br-body">
          <p id="br-defeat-text" className="br-line br-defeat-lead">Du wirst ohne Verlust in Sicherheit gebracht.</p>
          <p className="br-line br-defeat-note">Keine Erfahrung, kein Gold und kein Fortschritt gehen verloren. Du kehrst an einen sicheren Ort der Akademie zurück.</p>
          <Stats summary={summary} />
        </div>
        <footer className="br-actions is-in">
          <button type="button" className="bt-seal bt-seal--wide" onClick={onLeave} autoFocus>
            <span className="bt-seal-label">Zurück zur Akademie</span>
          </button>
        </footer>
      </section>
    </div>
  );
}

/**
 * Ausstehende Belohnung (E1), mit einer eigenen Anfrage eben ausgezahlt (z. B. ein Sieg, der während der Abwesenheit
 * durch Verbrennung endete): EP-Leiste, Gold, freigeschaltete Zauber – wie im Siegbildschirm, nur ohne Statistik.
 */
export function PendingRewardDialog({ reward, reducedMotion, short, shimmer, onClose }: { reward: RewardShown; reducedMotion: boolean; short: boolean; shimmer: boolean; onClose: () => void }) {
  return (
    <div className={`bt-end-backdrop br-backdrop br-backdrop--pending ${reducedMotion ? 'is-still' : ''}`}>
      <section className="br br--pending" role="dialog" aria-modal="true" aria-labelledby="br-pending-title">
        <header className="br-banner">
          <h2 id="br-pending-title" className="br-title br-title--small">Belohnung gutgeschrieben</h2>
        </header>
        <div className="br-body">
          <p className="br-line br-pending-lead">Ein Kampf endete während deiner Abwesenheit mit einem Sieg. Deine Belohnung:</p>
          <div className="br-step is-in"><XpBar reward={reward} active still={reducedMotion} short={short} /></div>
          <p className="br-step is-in br-line br-gold"><span className="br-coin" aria-hidden="true" />+{reward.gold.toLocaleString('de-DE')} Gold</p>
          <div className="br-step is-in"><Unlocks reward={reward} shimmer={shimmer} still={reducedMotion} /></div>
        </div>
        <footer className="br-actions is-in">
          <button type="button" className="bt-seal bt-seal--wide" onClick={onClose} autoFocus>
            <span className="bt-seal-label">Weiter</span>
          </button>
        </footer>
      </section>
    </div>
  );
}
