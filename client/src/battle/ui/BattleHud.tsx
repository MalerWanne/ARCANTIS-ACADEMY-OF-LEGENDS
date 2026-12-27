// Kampfoberfläche über der Arena (React über Phaser): Teilnehmerleisten, Rundentimer, Essenz, Kartenhand, Zielwahl,
// Aktionen (Wirken, Aussetzen, Tauschen, Flucht) und die Ergebnis-Bildschirme (Sieg/Niederlage, Task 25, BattleResult). Angezeigt wird `shown` (Serverstand bis zum zuletzt abgespielten Ereignis); gesendet wird über
// combatActions, der Server entscheidet.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { GraphicsProfile } from '../../state/graphicsProfile';
import { ResourceBar } from '../../ui/components';
import { playCue } from '../../audio/combatAudio';
import { combatActions } from '../combatActions';
import { useCombat } from '../combatStore';
import { schoolLabel, statusLabel } from '../labels';
import { judgmentIn, type BossShown } from '../bossStaging';
import { STATUS_ICON_URLS, statusIcon } from '../icons';
import { autoTarget, cardBlockReason, castReadiness, exchangeState, fleeState, PASS_HINT, targetCandidates } from './cardRules';
import { CardDetail } from './CardDetail';
import { CardHand } from './CardHand';
import { EssenceCrystals } from './EssenceCrystals';
import { Glyph } from './SpellCard';
import { TurnTimer } from './TurnTimer';
import { DefeatScreen, VictoryScreen } from './BattleResult';
import { rewardFromCombat } from '../result';
import { useConnection } from '../../net/connection';
import type { CardDef, CombatParticipant, CombatView } from '../types';
import './battle.css';

type Locate = (slot: number) => { x: number; head: number; foot: number } | null;

export interface BattleHudProps {
  /** Bildschirmposition einer Figur (BattleScene.slotScreen) für die Zielmarker. */
  locate: Locate;
  reducedMotion: boolean;
  profile: GraphicsProfile;
  /** Einstellung „Kurze Animationen“: Ergebnis-Bildschirm enthüllt schneller. */
  shortAnimations?: boolean;
  /** Einstellungen öffnen (Kampfgeschwindigkeit, Grafik, Klang) – auch mitten im Kampf, ohne Tastatur (Task 26). */
  onSettings?: () => void;
}

/**
 * Verbindungsanzeige der Arena (Task 26): offline mit Countdown bis zum nächsten Versuch, nach der Wiederverbindung kurz
 * „Wieder verbunden“, während der Kampfstand per GET combat/state abgeglichen wird. Das Banner oben ruht so lange.
 */
function ConnectionPill() {
  const { online, retryIn, restoredAt } = useConnection(useShallow((s) => ({ online: s.online, retryIn: s.retryIn, restoredAt: s.restoredAt })));
  // „Wieder verbunden“ 2,5 s lang: abgelaufen ist die Meldung, deren Zeitpunkt in `expired` steht.
  const [expired, setExpired] = useState<number | null>(null);
  const fresh = restoredAt !== null && expired !== restoredAt;
  useEffect(() => {
    const off = useConnection.getState().setSuppressed;
    off(1);
    return () => off(-1);
  }, []);
  useEffect(() => {
    if (restoredAt === null) return;
    const t = window.setTimeout(() => setExpired(restoredAt), 2500);
    return () => window.clearTimeout(t);
  }, [restoredAt]);
  if (online && !fresh) return null;
  return (
    <p className={`bt-conn ${online ? 'is-back' : 'is-lost'}`} role="status" aria-live="polite" data-online={online}>
      <span className="bt-conn-dot" aria-hidden="true" />
      {online ? 'Wieder verbunden – Abgleich mit dem Server' : `Verbindung unterbrochen · neuer Versuch in ${retryIn} s`}
    </p>
  );
}

function Statuses({ p }: { p: CombatParticipant }) {
  if (p.statuses.length === 0) return null;
  return (
    <ul className="bt-statuses" aria-label={`Effekte auf ${p.name}`}>
      {p.statuses.map((s) => (
        <li key={s.key} className={`bt-status bt-status--${statusIcon(s.key).side ?? 'neutral'}`} title={statusLabel(s.key)}>
          <img className="bt-status-icon" src={STATUS_ICON_URLS[statusIcon(s.key).icon]} alt="" aria-hidden="true" />
          <span className="bt-status-label">{statusLabel(s.key)}{s.stacks > 1 ? ` ×${s.stacks}` : ''}</span><span className="bt-status-turns">{s.turns}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Zustandszeile des Bosses (Task 24): Phase (mit Namen aus dem letzten Phasenwechsel), Schule des Runenschilds und
 * Rundenzähler des Urteils – alles aus dem angezeigten Bossstand (Serverereignisse, CombatView.boss).
 */
function BossChips({ boss }: { boss: BossShown }) {
  const j = judgmentIn(boss);
  return (
    <ul className="bt-boss-chips" aria-label="Zustand des Bosses">
      <li className="bt-boss-chip bt-boss-chip--phase" data-phase={boss.phase}>Phase {boss.phase}{boss.phaseName ? ` · ${boss.phaseName}` : ''}</li>
      {boss.shieldSchool && (
        <li className={`bt-boss-chip bt-boss-chip--shield bt-school-${boss.shieldSchool}`} data-school={boss.shieldSchool}>Runenschild: {schoolLabel(boss.shieldSchool)}</li>
      )}
      {j !== null && !boss.defeated && (
        <li className="bt-boss-chip bt-boss-chip--judgement" data-in={j}>Urteil {j <= 0 ? 'diese Runde' : `in ${j} ${j === 1 ? 'Runde' : 'Runden'}`}</li>
      )}
    </ul>
  );
}

function Plate({ p, you, mana, boss, minor }: { p: CombatParticipant; you: boolean; mana?: { value: number; max: number }; boss?: BossShown; minor?: boolean }) {
  return (
    <section
      className={`bt-plate ${you ? 'bt-plate--you' : 'bt-plate--foe'} ${boss ? 'bt-plate--boss' : ''} ${minor ? 'bt-plate--minor' : ''} ${p.defeated ? 'is-defeated' : ''}`}
      aria-label={you ? 'Du' : `${boss ? 'Boss' : 'Gegner'} ${p.name}`} data-slot={p.slot}
    >
      <p className="bt-plate-name"><span>{p.name}</span>{!minor && <span className="bt-plate-level">Stufe {p.level}</span>}</p>
      <ResourceBar kind="health" value={p.hp} max={p.hpMax} label={`Lebenspunkte ${p.name}`} />
      {mana && <ResourceBar kind="mana" value={mana.value} max={mana.max} label="Mana" />}
      {p.announce && <p className="bt-plate-announce">Kündigt einen Angriff an</p>}
      {boss ? (
        // Bosszustand und Effekte in einer umbrechenden Zeile, damit die Leiste die große Figur nicht verdeckt.
        <div className="bt-boss-row"><BossChips boss={boss} /><Statuses p={p} /></div>
      ) : <Statuses p={p} />}
    </section>
  );
}

/** Positionen der Figuren für die Zielmarker; folgt Größenänderungen (die Arena baut sich dann neu auf). */
function useSlotPositions(locate: Locate, slots: number[], active: boolean) {
  const [pos, setPos] = useState<Record<number, { x: number; head: number; foot: number }>>({});
  const key = slots.join(',');
  useEffect(() => {
    if (!active) return;
    const read = () => {
      const next: Record<number, { x: number; head: number; foot: number }> = {};
      for (const s of key.split(',').filter((x) => x !== '').map(Number)) {
        const p = locate(s);
        if (p) next[s] = p;
      }
      setPos((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    };
    read();
    const t = window.setInterval(read, 400);
    window.addEventListener('resize', read);
    return () => { window.clearInterval(t); window.removeEventListener('resize', read); };
  }, [locate, key, active]);
  return pos;
}

function TargetMarkers({ view, card, chosen, interactive, locate, onChoose }: {
  view: CombatView; card: CardDef; chosen: number | null; interactive: boolean; locate: Locate; onChoose: (slot: number) => void;
}) {
  const auto = autoTarget(card, view);
  const parts = view.participants ?? [];
  // Betroffene Figuren: Wahl (anklickbar), automatisches Ziel oder alle Gegner.
  let slots: number[];
  if (auto.kind === 'choose') slots = auto.slots;
  else if (auto.kind === 'slot') slots = [auto.slot];
  else if (card.target === 'all_enemies' || card.target === 'random_enemy') slots = parts.filter((p) => p.team === 'enemy' && !p.defeated).map((p) => p.slot);
  else slots = targetCandidates(card, view);
  const pos = useSlotPositions(locate, slots, true);
  const choosing = auto.kind === 'choose';
  return (
    <div className="bt-targets">
      {slots.map((slot) => {
        const p = pos[slot];
        const part = parts.find((x) => x.slot === slot);
        if (!p || !part) return null;
        const picked = choosing ? chosen === slot : true;
        const style = { left: `${p.x}px`, top: `${(p.head + p.foot) / 2}px` };
        if (!choosing) {
          return <span key={slot} className={`bt-target is-auto ${picked ? 'is-picked' : ''}`} style={style} aria-hidden="true"><span className="bt-target-ring" /></span>;
        }
        return (
          <button
            key={slot} type="button" className={`bt-target ${picked ? 'is-picked' : ''}`} style={style}
            aria-label={`Ziel: ${part.name}`} aria-pressed={picked} disabled={!interactive} data-target-slot={slot}
            onClick={() => onChoose(slot)}
          >
            <span className="bt-target-ring" />
            <span className="bt-target-name">{part.name}</span>
          </button>
        );
      })}
    </div>
  );
}

const RESULT_TITLE: Record<string, string> = { victory: 'Sieg', defeat: 'Niederlage', fled: 'Geflohen', aborted: 'Kampf abgebrochen' };

/**
 * Kampfende ohne eigenen Bildschirm (abgebrochen, oder vom Server beendet, während der Client weg war): Ergebnis und
 * Rückweg. Sieg/Niederlage mit eigener Figur in der Sicht: BattleResult.tsx. Die Sieg-/Niederlage-Zeilen hier sind
 * kein toter Code: sie greifen, wenn der Kampf endete, bevor je ein voller Zustand mit eigener Figur kam (`!you` in
 * BattleHud) – dann gibt es keinen Ergebnisbildschirm, nur diesen Abschluss.
 */
function BattleEnd({ view, onLeave, onServer = false }: { view: CombatView; onLeave: () => void; onServer?: boolean }) {
  const rewards = view.rewards;
  if (onServer) {
    return (
      <div className="bt-end-backdrop">
        <section className="bt-end bt-end--server" role="dialog" aria-modal="true" aria-labelledby="bt-end-title">
          <h2 id="bt-end-title" className="bt-end-title">Kampf beendet</h2>
          <p className="bt-end-line">Der Server hat diesen Kampf beendet, während die Verbindung unterbrochen war. Ein fälliger Sieg wird mit deiner nächsten Aktion gutgeschrieben.</p>
          <button type="button" className="bt-seal bt-seal--wide" onClick={onLeave} autoFocus>
            <span className="bt-seal-label">Zurück in die Welt</span>
          </button>
        </section>
      </div>
    );
  }
  const r = view.result ?? 'aborted';
  return (
    <div className="bt-end-backdrop">
      <section className={`bt-end bt-end--${r}`} role="dialog" aria-modal="true" aria-labelledby="bt-end-title">
        <h2 id="bt-end-title" className="bt-end-title">{RESULT_TITLE[r] ?? 'Kampfende'}</h2>
        {r === 'victory' && rewards && (
          <p className="bt-end-line">+{rewards.xp} EP · +{rewards.gold} Gold{rewards.levelUp ? ' · Stufenaufstieg!' : ''}</p>
        )}
        {r === 'victory' && view.rewardPending && <p className="bt-end-line">Die Belohnung wird mit deiner nächsten Aktion gutgeschrieben.</p>}
        {r === 'defeat' && <p className="bt-end-line">Keine Verluste. Du kehrst mit vollen Lebenspunkten an einen sicheren Ort zurück.</p>}
        {r === 'aborted' && <p className="bt-end-line">Der Kampf wurde ohne Belohnung und ohne Verlust beendet.</p>}
        <button type="button" className="bt-seal bt-seal--wide" onClick={onLeave} autoFocus>
          <span className="bt-seal-label">Zurück in die Welt</span>
        </button>
      </section>
    </div>
  );
}

export function BattleHud({ locate, reducedMotion, profile, shortAnimations = false, onSettings }: BattleHudProps) {
  const { view, shown, ui, selectedCard, selectedTarget, pending, error, handRevealed, bossShown, endedOnServer } = useCombat(useShallow((s) => ({
    view: s.view, shown: s.shown, ui: s.ui, selectedCard: s.selectedCard, selectedTarget: s.selectedTarget, pending: s.pending, error: s.error,
    handRevealed: s.handRevealed, bossShown: s.boss, endedOnServer: s.endedOnServer,
  })));
  const [detail, setDetail] = useState<string | null>(null);
  const [fleeAsk, setFleeAsk] = useState(false);
  // Offline erklärt die Verbindungsanzeige den Zustand; eine zweite Meldung (meist „Keine Verbindung …“) darunter
  // stapelte sich nur (Review Task 26). Nach dem Abgleich räumt resyncCombat die Meldung ohnehin.
  const online = useConnection((s) => s.online);
  const shimmer = profile !== 'low' && !reducedMotion;

  const leave = useCallback(() => useCombat.getState().setUi('leaving'), []);
  const closeDetail = useCallback(() => setDetail(null), []);

  // Flucht: nach dem Abspielen von „Flucht“ direkt zurück in die Welt (der Spieler hat sie ausdrücklich bestätigt).
  useEffect(() => {
    if (ui !== 'result' || view?.result !== 'fled') return;
    const t = window.setTimeout(leave, reducedMotion ? 0 : 500);
    return () => window.clearTimeout(t);
  }, [ui, view?.result, leave, reducedMotion]);

  // Meldungen verschwinden nach einigen Sekunden.
  useEffect(() => {
    if (!error) return;
    const t = window.setTimeout(() => useCombat.getState().clearError(), 5000);
    return () => window.clearTimeout(t);
  }, [error]);

  const cards = useMemo(() => view?.cards ?? {}, [view?.cards]);
  const you = shown?.you ?? null;
  const parts = shown?.participants ?? [];
  const me = parts.find((p) => p.slot === you?.slot);
  const foes = parts.filter((p) => p.team !== (me?.team ?? 'player'));
  const choosing = ui === 'choosing';
  const handVisible = choosing || ui === 'confirming';
  const selectedEntry = you?.hand.find((c) => c.id === selectedCard) ?? null;
  const selectedDef = selectedEntry ? cards[selectedEntry.spell] ?? null : null;
  const paused = !!shown?.paused;

  if (!view || !shown) return null;
  // Ohne eigene Figur in der Sicht (beendet, bevor je ein voller Zustand kam): wenigstens Abschluss und Rückweg.
  if (!you) return ui === 'result' ? <div className="bt" data-ui={ui}><BattleEnd view={view} onLeave={leave} onServer={endedOnServer} /><ConnectionPill /></div> : null;

  const ready = castReadiness(selectedDef, selectedTarget, shown);
  const exch = exchangeState(you, selectedDef !== null);
  const flee = fleeState(shown);
  const detailEntry = detail ? you.hand.find((c) => c.id === detail) : undefined;
  const detailDef = detailEntry ? cards[detailEntry.spell] : undefined;
  const busy = ui === 'confirming';

  let hint: string;
  if (paused) hint = 'Der Kampf ist pausiert – setze ihn fort oder fliehe.';
  else if (ui === 'resolving' || ui === 'entering') hint = 'Der Zug wird ausgespielt …';
  else if (ui === 'result') hint = 'Der Kampf ist beendet.';
  else if (busy) hint = pending === 'flee' ? 'Flucht …' : pending === 'exchange' ? 'Karte wird getauscht …' : 'Der Zauber wird gewirkt …';
  else if (!selectedDef) hint = `Wähle eine Karte · ${PASS_HINT}`;
  else if (!ready.ok) hint = ready.reason;
  else hint = `Bereit: ${selectedDef.name}`;

  return (
    <div className={`bt ${reducedMotion ? 'is-still' : ''}`} data-ui={ui}>
      <header className="bt-top">
        {/* Nach einem Sieg mit Stufenaufstieg die neue Stufe laut Server (rewards.levelUp), nicht die Stufe beim Kampfstart. */}
        {me && <Plate p={typeof view.rewards?.levelUp === 'number' ? { ...me, level: view.rewards.levelUp } : me} you mana={{ value: you.mana, max: you.manaMax }} />}
        <TurnTimer deadlineAt={shown.deadlineAt} paused={paused} round={shown.round ?? 1} />
        <div className="bt-foes">
          {bossShown ? (
            <>
              {foes.filter((p) => p.slot === bossShown.slot).map((p) => <Plate key={p.slot} p={p} you={false} boss={bossShown} />)}
              {/* Beschwörungen des Bosses (Kristalle); zersprungene verschwinden auch aus der Leiste. */}
              {foes.some((p) => p.slot !== bossShown.slot && !p.defeated) && (
                <div className="bt-minions">
                  {foes.filter((p) => p.slot !== bossShown.slot && !p.defeated).map((p) => <Plate key={p.slot} p={p} you={false} minor />)}
                </div>
              )}
            </>
          ) : foes.map((p) => <Plate key={p.slot} p={p} you={false} />)}
        </div>
        <div className="bt-flee">
          <div className="bt-corner">
          {onSettings && (
            <button type="button" className="bt-seal bt-seal--small bt-seal--menu" onClick={onSettings} aria-label="Einstellungen (Kampfgeschwindigkeit, Grafik, Klang)">
              <svg className="bt-seal-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8Zm8.2 4.6-1.9.4a6.6 6.6 0 0 1-.7 1.7l1.1 1.6-1.6 1.6-1.6-1.1a6.6 6.6 0 0 1-1.7.7l-.4 1.9h-2.3l-.4-1.9a6.6 6.6 0 0 1-1.7-.7l-1.6 1.1-1.6-1.6 1.1-1.6a6.6 6.6 0 0 1-.7-1.7l-1.9-.4v-2.3l1.9-.4c.15-.6.4-1.2.7-1.7L4.8 7.1l1.6-1.6 1.6 1.1c.5-.3 1.1-.55 1.7-.7l.4-1.9h2.3l.4 1.9c.6.15 1.2.4 1.7.7l1.6-1.1 1.6 1.6-1.1 1.6c.3.5.55 1.1.7 1.7l1.9.4v2.3Z" fill="currentColor" /></svg>
            </button>
          )}
          <button
            type="button" className="bt-seal bt-seal--small bt-seal--flee"
            disabled={!flee.enabled || !choosing && !paused || busy} aria-describedby={flee.reason ? 'bt-flee-reason' : undefined}
            onClick={() => setFleeAsk(true)}
          >
            <Glyph name="flee" className="bt-seal-icon" /><span className="bt-seal-label">Flucht</span>
          </button>
          </div>
          {flee.reason && <span id="bt-flee-reason" className="bt-reason">{flee.reason}</span>}
        </div>
      </header>

      {selectedDef && handVisible && (
        <TargetMarkers
          view={shown} card={selectedDef} chosen={selectedTarget} interactive={choosing} locate={locate}
          onChoose={(slot) => useCombat.getState().selectTarget(slot)}
        />
      )}

      <div className={`bt-bottom ${handVisible ? '' : 'is-away'}`}>
        <div className="bt-left">
          <EssenceCrystals value={you.essence} cost={selectedDef && !cardBlockReason(selectedDef, you) ? selectedDef.essence : 0} />
          <p className="bt-deck" aria-label={`Stapel: ${you.deckCount} Karten, Ablage: ${you.discardCount}`}>
            <span className="bt-deck-pile" aria-hidden="true"><span>{you.deckCount}</span></span>
            <span className="bt-deck-text">Stapel · Ablage {you.discardCount}</span>
          </p>
        </div>
        <p className="bt-hint" role="status" aria-live="polite">{hint}</p>
        <div className="bt-actions">
          <div className="bt-actions-col">
            <button type="button" className="bt-seal bt-seal--pass" disabled={!choosing || paused} onClick={() => { void combatActions.pass(); }} aria-describedby="bt-pass-hint">
              <span className="bt-seal-label">Aussetzen</span>
              <span id="bt-pass-hint" className="bt-seal-sub">spart Essenz</span>
            </button>
            <button
              type="button" className="bt-seal bt-seal--exchange" disabled={!choosing || paused || !exch.enabled}
              aria-describedby="bt-exchange-reason" onClick={() => { void combatActions.exchange(); }} data-left={exch.left}
            >
              <span className="bt-seal-label">Tauschen <span className="bt-seal-count">{exch.left}</span></span>
              <span id="bt-exchange-reason" className="bt-seal-sub">{exch.reason ?? `${exch.left} übrig`}</span>
            </button>
          </div>
          {paused ? (
            <button type="button" className="bt-cast" disabled={busy} onClick={() => { void combatActions.resume(); }}>
              <span className="bt-cast-label">Fortsetzen</span>
            </button>
          ) : (
            <button
              type="button" className={`bt-cast ${ready.ok ? 'is-ready' : ''}`} disabled={!choosing || !ready.ok}
              aria-describedby="bt-cast-why" onClick={() => { if (ready.ok) void combatActions.cast(ready.targetSlot); }}
            >
              <span className="bt-cast-label">Wirken</span>
              <span id="bt-cast-why" className="visually-hidden">{ready.ok ? `${selectedDef?.name ?? ''} wirken` : ready.reason}</span>
            </button>
          )}
        </div>
      </div>

      <CardHand
        you={you} cards={cards} selectedId={selectedCard} visible={handVisible || (ui === 'resolving' && handRevealed)} interactive={choosing && !paused}
        reducedMotion={reducedMotion} shimmer={shimmer}
        onSelect={(id) => { if (id !== null) playCue('ui.select'); useCombat.getState().selectCard(id); }} onDetail={setDetail}
      />

      <ConnectionPill />
      {error && online && <p className="bt-toast" role="alert">{error}</p>}

      {detailDef && <CardDetail card={detailDef} blocked={cardBlockReason(detailDef, you)} shimmer={shimmer} onClose={closeDetail} />}

      {fleeAsk && (
        <div className="bt-end-backdrop" onClick={() => setFleeAsk(false)}>
          <section className="bt-end bt-ask" role="alertdialog" aria-modal="true" aria-labelledby="bt-ask-title" onClick={(e) => e.stopPropagation()}>
            <h2 id="bt-ask-title" className="bt-end-title">Fliehen?</h2>
            <p className="bt-end-line">Du verlässt den Kampf sofort – ohne Belohnung, ohne Verlust.</p>
            <div className="bt-ask-row">
              <button type="button" className="bt-seal bt-seal--wide" autoFocus onClick={() => setFleeAsk(false)}><span className="bt-seal-label">Bleiben</span></button>
              <button type="button" className="bt-seal bt-seal--wide bt-seal--danger" onClick={() => { setFleeAsk(false); void combatActions.flee(); }}><span className="bt-seal-label">Fliehen</span></button>
            </div>
          </section>
        </div>
      )}

      {ui === 'result' && !endedOnServer && view.result === 'victory' && (
        <VictoryScreen
          reward={rewardFromCombat(view.rewards)} pending={!!view.rewardPending} alreadyDone={!!view.rewards?.alreadyDone}
          milestones={view.rewards?.milestones ?? []} summary={view.summary}
          reducedMotion={reducedMotion} short={shortAnimations} shimmer={shimmer} onLeave={leave}
        />
      )}
      {ui === 'result' && !endedOnServer && view.result === 'defeat' && <DefeatScreen summary={view.summary} reducedMotion={reducedMotion} onLeave={leave} />}
      {ui === 'result' && (endedOnServer || view.result === 'aborted' || view.result === undefined) && <BattleEnd view={view} onLeave={leave} onServer={endedOnServer} />}
    </div>
  );
}
