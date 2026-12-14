import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { Appearance, SchoolKey } from '@shared/data';
import { Api, ApiError, type WorldState } from '../../net/api';
import { useSession } from '../../state/session';
import { ambienceQuality, particleBudget, useSettings } from '../../state/settings';
import { useWorld } from '../../state/world';
import { Button, NpcDialog, SchoolSigil } from '../../ui/components';
import { Modal } from '../../ui/Modal';
import { SettingsPanel } from './MenuPanels';
import { bus } from '../../game/bus';
import { MAPS, NPCS, TUTORIAL, npcsForMap, routeTarget } from '../../game/content';
import { toScreen } from '../../game/iso';
import { characterDataUrl, loadRig, type RigSet } from '../../game/sprites';
import { WorldController } from '../../game/WorldController';
import type { GameHandle } from '../../game/createGame';
import type { SceneInit } from '../../game/WorldScene';

const coarsePointer = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

function currentStep(current: string | null) {
  return TUTORIAL.steps.find((s) => s.key === current) ?? null;
}

/** Begehbare Akademie: Phaser-Welt mit React-HUD darüber. */
export function WorldScreen() {
  const { go, logout } = useSession();
  const settings = useSettings();
  const world = useWorld();
  const hostRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<GameHandle | null>(null);
  const ctrlRef = useRef<WorldController | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState<null | 'main' | 'settings'>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);

  const pixelRatio = settings.powerSaver ? 1 : Math.min(2, window.devicePixelRatio || 1);
  const particles = particleBudget(settings);
  const quality = ambienceQuality(settings);

  const sceneInit = useCallback((state: WorldState): SceneInit => {
    const step = currentStep(state.tutorial.current);
    return {
      map: MAPS[state.map.key]!,
      position: state.position,
      playerName: state.character.name,
      playerRig: 'player',
      playerSchool: state.character.school as SchoolKey,
      npcs: npcsForMap(state.map.key),
      targetNpc: step && step.target.map === state.map.key ? step.target.npc ?? null : null,
      particles,
      quality,
      pixelRatio,
    };
  }, [particles, quality, pixelRatio]);

  // Spielstart: Zustand laden, Figuren zeichnen, Phaser nachladen.
  useEffect(() => {
    let cancelled = false;
    const store = useWorld.getState();
    store.reset();
    let lastPosAt = 0;
    const offs = [
      bus.on('nearNpc', (n) => useWorld.getState().setNearNpc(n)),
      bus.on('enteredPortal', (name) => { void ctrlRef.current?.portal(name); }),
      bus.on('arrivedAtNpc', (npc) => { void ctrlRef.current?.talk(npc); }),
      bus.on('sceneReady', (mapKey) => {
        setBanner(MAPS[mapKey]?.name ?? null);
        // Die neue Szene meldet direkt danach ihre Startposition (playerMoved); die Drossel darf
        // diese Meldung nicht verwerfen, sonst rechnet der Zielpfeil mit der alten Karte.
        lastPosAt = 0;
      }),
    ];
    offs.push(bus.on('playerMoved', (p) => {
      const now = performance.now();
      if (now - lastPosAt > 120) { lastPosAt = now; setPos({ x: p.x, y: p.y }); }
    }));

    (async () => {
      try {
        const state = await Api.worldState();
        if (cancelled) return;
        store.setState(state);
        setPos({ x: state.position.x, y: state.position.y });
        // Figuren-Rigs (fünf Ansichten × Teile) einmal je Figur: Spieler + NPCs der aktuellen Karte,
        // weitere Karten beim Wechsel. Texturen legt createGame nach READY an.
        const loaded = new Set<string>();
        const npcRigs = (mapKey: string): Promise<RigSet[]> => Promise.all(npcsForMap(mapKey)
          .filter((n) => !loaded.has(n.key))
          .map((n) => { loaded.add(n.key); return loadRig(`npc-${n.key}`, n.appearance, n.school, n.extras); }));
        const rigs = await Promise.all([
          loadRig('player', state.character.appearance as Appearance, state.character.school as SchoolKey),
          npcRigs(state.map.key),
        ]).then(([player, npcs]) => [player, ...npcs]);
        const { createGame } = await import('../../game/createGame');
        if (cancelled || !hostRef.current) return;
        const ctrl = new WorldController({
          scene: () => gameRef.current?.scene() ?? null,
          // Die Szene bleibt eingefroren (busy), bis die NPC-Figuren der Zielkarte geladen sind.
          changeMap: async (s) => {
            const more = await npcRigs(s.map.key).catch((e: unknown) => { console.warn('NPC-Figuren nicht geladen', e); return []; });
            if (cancelled) return;
            gameRef.current?.addRigs(more);
            gameRef.current?.restart(sceneInit(s));
          },
          lost: (reason) => { if (reason === 'session') { void logout(); } else { go('characters'); } },
        });
        ctrlRef.current = ctrl;
        gameRef.current = createGame(hostRef.current, sceneInit(state), rigs);
        ctrl.start();
      } catch (e) {
        if (cancelled) return;
        if (e instanceof ApiError && e.code === 'no_character') { go('characters'); return; }
        if (e instanceof ApiError && e.status === 401) { void logout(); return; }
        setError(e instanceof Error ? e.message : 'Die Welt konnte nicht geladen werden.');
      }
    })();

    return () => {
      cancelled = true;
      offs.forEach((off) => off());
      void ctrlRef.current?.flush();
      ctrlRef.current?.stop();
      gameRef.current?.destroy();
      gameRef.current = null;
    };
    // Einmalig beim Betreten; Kartenwechsel laufen über den Controller.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Zielmarkierung nachführen, wenn sich der Tutorialschritt ändert.
  const step = currentStep(world.tutorial.current);
  const mapKey = world.state?.map.key ?? '';
  useEffect(() => {
    const target = step && step.target.map === mapKey ? step.target.npc ?? null : null;
    gameRef.current?.scene()?.setTarget(target);
  }, [step, mapKey]);

  useEffect(() => {
    if (!banner) return;
    const t = window.setTimeout(() => setBanner(null), 2800);
    return () => window.clearTimeout(t);
  }, [banner]);

  useEffect(() => {
    if (!world.toast) return;
    const t = window.setTimeout(() => useWorld.getState().showToast(null), 4200);
    return () => window.clearTimeout(t);
  }, [world.toast]);

  // Tastatur: E/Leertaste spricht an, Escape öffnet das Menü.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (menu || (e.target as HTMLElement)?.tagName === 'INPUT') return;
      const w = useWorld.getState();
      if ((e.key === 'e' || e.key === 'E' || e.key === ' ') && w.nearNpc && !w.dialogue && !w.busy) {
        e.preventDefault();
        void ctrlRef.current?.talk(w.nearNpc.key);
      }
      if (e.key === 'Escape' && !w.dialogue) setMenu('main');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menu]);

  // Menü und Gespräche halten die Figur an.
  useEffect(() => {
    gameRef.current?.scene()?.setFrozen(!!menu || !!world.dialogue);
  }, [menu, world.dialogue]);

  // DEV-Testschnittstelle für Playwright (nicht im Produktions-Build).
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { __arcantisTest?: unknown }).__arcantisTest = {
      walkTo: (x: number, y: number, npc?: string) => gameRef.current?.scene()?.walkTo(x, y, npc) ?? false,
      position: () => gameRef.current?.scene()?.position() ?? null,
      anim: () => gameRef.current?.scene()?.playerAnim() ?? null,
      fps: () => (gameRef.current?.scene() as unknown as { fps(): number } | null)?.fps() ?? 0,
      talk: (npc: string) => ctrlRef.current?.talk(npc),
    };
    return () => { delete (window as unknown as { __arcantisTest?: unknown }).__arcantisTest; };
  }, []);

  const target = useMemo(() => (step && mapKey ? routeTarget(mapKey, step.target) : null), [step, mapKey]);
  const arrow = useMemo(() => {
    if (!target || !pos) return null;
    const a = toScreen(pos.x, pos.y), b = toScreen(target.x, target.y);
    const dist = Math.hypot(target.x - pos.x, target.y - pos.y);
    return { angle: Math.atan2(b.y - a.y, b.x - a.x) * (180 / Math.PI), near: dist < 2.5 };
  }, [target, pos]);

  const character = world.state?.character;
  const dialogue = world.dialogue;
  const npcDef = dialogue ? NPCS.find((n) => n.key === dialogue.npc) : undefined;
  const portrait = npcDef?.portrait ?? (npcDef ? characterDataUrl(npcDef.appearance, npcDef.school, npcDef.extras) : '');

  return (
    <div className="world">
      <div className="world-canvas" ref={hostRef} aria-label="Spielwelt" />
      <div className="world-vignette" aria-hidden="true" />

      {error && (
        <div className="world-error" role="alert">
          <p>{error}</p>
          <Button onClick={() => go('characters')}>Zur Charakterauswahl</Button>
        </div>
      )}

      {!world.state && !error && <p className="world-loading" role="status">Die Akademie erwacht …</p>}

      {character && (
        <header className="hud-top">
          <div className="hud-plaque">
            <SchoolSigil school={character.school as SchoolKey} size={36} />
            <div>
              <p className="hud-name">{character.name}</p>
              <p className="hud-level">Stufe {character.level}</p>
            </div>
          </div>

          <section className="hud-quest" aria-label="Aktuelles Ziel" aria-live="polite">
            {step ? (
              <>
                <p className="hud-quest-title">{step.title}</p>
                <p className="hud-quest-hint">{step.hint}</p>
                {target && arrow && !arrow.near && (
                  <p className="hud-quest-target">
                    <svg viewBox="0 0 24 24" aria-hidden="true" style={{ transform: `rotate(${arrow.angle}deg)` }}><path d="M4 12 H18 M13 6 L19 12 L13 18" stroke="currentColor" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
                    {target.label}
                  </p>
                )}
              </>
            ) : (
              <>
                <p className="hud-quest-title">{TUTORIAL.completed.title}</p>
                <p className="hud-quest-hint">{TUTORIAL.completed.hint}</p>
              </>
            )}
          </section>

          <button className="hud-menu" onClick={() => setMenu('main')} aria-label="Menü öffnen">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7 H19 M5 12 H19 M5 17 H19" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
          </button>
        </header>
      )}

      {banner && <p className="hud-banner" key={banner}>{banner}</p>}
      {world.toast && <p className="hud-toast" role="status">{world.toast}</p>}

      {world.nearNpc && !dialogue && !menu && (
        <button className="hud-interact" disabled={world.busy} onClick={() => { void ctrlRef.current?.talk(world.nearNpc!.key); }}>
          <span className="hud-interact-key" aria-hidden="true">{coarsePointer ? '' : 'E'}</span>
          Mit {NPCS.find((n) => n.key === world.nearNpc!.key)?.short ?? world.nearNpc.name} sprechen
        </button>
      )}

      {coarsePointer && world.state && !dialogue && !menu && <Joystick />}

      {dialogue && npcDef && (
        <div className="world-dialog">
          <NpcDialog
            key={`${dialogue.npc}:${dialogue.node}`}
            speaker={dialogue.speaker}
            title={dialogue.title}
            portrait={portrait}
            portraitClass={npcDef.portrait ? '' : 'npc-portrait--doll'}
            text={dialogue.text}
            reducedMotion={settings.reducedMotion}
            choices={dialogue.choices.map((c) => ({ label: c.text, onSelect: () => { if (!world.busy) void ctrlRef.current?.choose(dialogue, c.id); } }))}
          />
        </div>
      )}

      {menu === 'main' && (
        <Modal title="Menü" onClose={() => setMenu(null)}>
          <div className="world-menu">
            <Button onClick={() => setMenu(null)}>Weiterspielen</Button>
            <Button variant="secondary" onClick={() => setMenu('settings')}>Einstellungen</Button>
            <Button variant="secondary" onClick={() => go('characters')}>Charakter wechseln</Button>
            <Button variant="ghost" onClick={() => { void logout(); }}>Abmelden</Button>
          </div>
        </Modal>
      )}
      {menu === 'settings' && <SettingsPanel onClose={() => setMenu(null)} />}
    </div>
  );
}

/** Virtueller Joystick für Touchgeräte (relativ zum Bildschirm, Norden = oben). */
function Joystick() {
  const baseRef = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const active = useRef<number | null>(null);
  const R = 48;
  const move = (e: ReactPointerEvent) => {
    const rect = baseRef.current!.getBoundingClientRect();
    let dx = e.clientX - (rect.left + rect.width / 2), dy = e.clientY - (rect.top + rect.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > R) { dx = (dx / len) * R; dy = (dy / len) * R; }
    setKnob({ x: dx, y: dy });
    const mag = Math.min(1, len / R);
    bus.emit('joystick', mag < 0.2 ? { x: 0, y: 0 } : { x: (dx / R), y: (dy / R) });
  };
  const end = () => {
    active.current = null;
    setKnob({ x: 0, y: 0 });
    bus.emit('joystick', { x: 0, y: 0 });
  };
  useEffect(() => () => bus.emit('joystick', { x: 0, y: 0 }), []);
  return (
    <div
      className="joystick"
      ref={baseRef}
      role="application"
      aria-label="Bewegungssteuerung"
      onPointerDown={(e) => { active.current = e.pointerId; e.currentTarget.setPointerCapture(e.pointerId); move(e); }}
      onPointerMove={(e) => { if (active.current === e.pointerId) move(e); }}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <span className="joystick-knob" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
    </div>
  );
}
