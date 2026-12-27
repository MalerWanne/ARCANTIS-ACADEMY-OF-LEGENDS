import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { defaultAppearance, type Appearance, type SchoolKey } from '@shared/data';
import { Api, ApiError, onRewardsGranted, type WorldState } from '../../net/api';
import { useSession } from '../../state/session';
import { useActiveGraphics, useSettings } from '../../state/settings';
import { frameLimit, renderPixelRatio, useAutoProfile, type GraphicsProfile, type ProfileParams } from '../../state/graphicsProfile';
import { AutoQuality, autoDowngradeText } from '../../game/autoQuality';
import { PerfOverlay, perfOverlayRequested } from '../hud/PerfOverlay';
import { useWorld } from '../../state/world';
import { Button, NpcDialog } from '../../ui/components';
import { Modal } from '../../ui/Modal';
import { SettingsPanel } from './MenuPanels';
import { bus } from '../../game/bus';
import { audio } from '../../audio/engine';
import { MAPS, NPCS, TUTORIAL, discoveriesForMap, foundDiscoveries, hiddenPortals, npcsForMap, questMarker, routeTarget, stepTarget } from '../../game/content';
import { arrivalSteps, runCutscene, type CutStep, type CutsceneHost, type CutsceneResult } from '../../game/cutscene';
import { toScreen } from '../../game/iso';
import { characterDataUrl, loadImage, loadRig, type Extras, type RigSet } from '../../game/sprites';
import { fetchManifest, type SpriteEntry, type WorldSprite } from '../../game/spriteManifest';
import { reportClientError } from '../../net/clientErrors';
import { LoadFailure, loadTimeouts, loadWithTimeout, runLoadPlan, type LoadItem } from '../loading/loadTasks';
import { LoadError } from '../loading/LoadError';
import { LoadingScreen } from './LoadingScreen';
import { WorldController } from '../../game/WorldController';
import type { GameHandle } from '../../game/createGame';
import type { SceneInit } from '../../game/WorldScene';
import { HudPlate } from '../hud/HudPlate';
import { Minimap } from '../hud/Minimap';
import { ZoomControls } from '../hud/ZoomControls';
import { interactionFor, interactionLabel, type Interaction } from '../hud/interact';
import { useCombat } from '../../battle/combatStore';
import { combatApi } from '../../battle/combatApi';
import { arenaForParticipants } from '../../battle/arenas';
import type { CombatView, RewardsGranted } from '../../battle/types';
import { PendingRewardDialog } from '../../battle/ui/BattleResult';
import { rewardFromGrant } from '../../battle/result';
import { DiscoveryReader } from '../hud/discovery';
import { BattleHud } from '../../battle/ui/BattleHud';
import { EmergencyExit, type ExitOutcome } from '../../battle/ui/EmergencyExit';
import { resyncCombat } from '../../battle/battleSync';
import { useConnection } from '../../net/connection';
import { cooldownLeft } from '../../game/worldEnemies';
import '../hud/hud.css';

const coarsePointer = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

function currentStep(current: string | null) {
  return TUTORIAL.steps.find((s) => s.key === current) ?? null;
}

/**
 * Serverantworten, die kein Ladefehler sind (kein Charakter, abgemeldet, Wartung, abgelehnt): keine
 * Wiederholung, keine Fehlerseite – die bisherige Behandlung (Weiterleitung bzw. Meldung) greift.
 */
function isServerVerdict(e: unknown): e is ApiError {
  return e instanceof ApiError && !e.isNetwork && e.code !== 'bad_response' && (e.status < 500 || e.code === 'maintenance');
}

/** Meldet gescheiterte entbehrliche Assets gesammelt als eine Meldung (Ersatzgrafik ist aktiv). */
function reportOptional(failures: LoadFailure[]): void {
  const first = failures[0];
  if (!first) return;
  const labels = failures.map((f) => f.label);
  void reportClientError({
    kind: first.kind,
    asset: failures.length === 1 ? first.label : `${first.label} (+${failures.length - 1})`,
    message: `${failures.length} entbehrliche(s) Asset(s) ersetzt: ${labels.join(', ')}`,
  });
}

/** NPC-Figur mit Zeitlimit; scheitert sie, steht eine schlichte Platzhalterfigur (Novizenrobe der Schule) an ihrer Stelle. */
function errorMessage(e: unknown): string {
  return e instanceof Error ? `${e.name}: ${e.message}` : String(e);
}

async function npcRigOrPlaceholder(n: { key: string; appearance: Appearance; school: SchoolKey; extras: Extras }, timeoutMs: number): Promise<{ rig: RigSet; failure: LoadFailure | null }> {
  const owner = `npc-${n.key}`;
  try {
    return { rig: await loadWithTimeout(() => loadRig(owner, n.appearance, n.school, n.extras), { timeoutMs, retries: 1, label: owner }), failure: null };
  } catch (e) {
    const failure = e instanceof LoadFailure ? e : new LoadFailure(owner, 'decode', 2);
    return { rig: await loadRig(owner, defaultAppearance(), n.school), failure };
  }
}

/** Begehbare Akademie: Phaser-Welt mit React-HUD darüber. */
export function WorldScreen() {
  const { go, logout } = useSession();
  const settings = useSettings();
  // Ausstehende Belohnung (E1), eben vom Server ausgezahlt; nur außerhalb des Kampfes zeigen (Task 25).
  const granted = useWorld((s) => s.granted);
  const grantedShown = useMemo(() => rewardFromGrant(granted), [granted]);
  const world = useWorld();
  const hostRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<GameHandle | null>(null);
  const ctrlRef = useRef<WorldController | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Kritischer Ladefehler → Fehlerseite (statt schwarzem Bild). */
  const [failure, setFailure] = useState<LoadFailure | null>(null);
  /** Echter Ladefortschritt 0–1 (abgeschlossene Ladeaufgaben); null = Welt steht. */
  const [loadProgress, setLoadProgress] = useState<number | null>(0);
  const [menu, setMenu] = useState<null | 'main' | 'settings'>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  /** Ankunftssequenz: 'playing' = Bilder laufen (überspringbar), 'dialogue' = Vaelorians Begrüßung. */
  const [arrival, setArrivalState] = useState<'off' | 'playing' | 'dialogue'>('off');
  /**
   * Gleicher Wert sofort (ohne auf das nächste Effekt-Durchlaufen zu warten): Die Tastatur liest ihn, damit Escape
   * direkt nach dem Erscheinen des Überspringen-Knopfs überspringt statt das Menü zu öffnen.
   */
  const arrivalRef = useRef<'off' | 'playing' | 'dialogue'>('off');
  const setArrival = useCallback((v: 'off' | 'playing' | 'dialogue') => { arrivalRef.current = v; setArrivalState(v); }, []);
  const skipRef = useRef<(() => void) | null>(null);
  const cutStepRef = useRef<CutStep['kind'] | null>(null);
  /** Kampf läuft (Arena über der Welt): Welt-HUD weg, Welt angehalten. Ref für Tastatur und Controller-Rückrufe. */
  const [inBattle, setInBattleState] = useState(false);
  const inBattleRef = useRef(false);
  const setInBattle = useCallback((v: boolean) => { inBattleRef.current = v; setInBattleState(v); }, []);
  /** Server hat den Kampf begonnen (bzw. läuft noch nach Neuladen): Zustand übernehmen, Übergang in die Arena. */
  const enterBattle = useCallback((view: CombatView, resume = false) => {
    useCombat.getState().applyResponse(view);
    setInBattle(true);
    bus.emit('battleEnter', {
      view, arena: arenaForParticipants(view.participants), resume,
      // Spiel nicht bereit: nicht in einer eingefrorenen Welt ohne Arena hängen bleiben.
      onFail: () => {
        useCombat.getState().reset();
        setInBattle(false);
        gameRef.current?.scene()?.setFrozen(false);
        useWorld.getState().showToast('Die Arena konnte nicht geöffnet werden. Lade die Seite neu, um in den Kampf zurückzukehren.');
      },
    });
  }, [setInBattle]);

  /** Interaktionsknopf/Taste E: Gespräch beginnen, Entdeckung lesen/untersuchen oder in den Durchgang laufen (der Server entscheidet). */
  const interact = useCallback((action: Interaction) => {
    if (action.kind === 'npc') void ctrlRef.current?.talk(action.npc);
    else if ('discovery' in action) void ctrlRef.current?.discover(action.discovery.key, action.discovery);
    else if ('enemy' in action) {
      // Herausfordern: der Server entscheidet (Reichweite, Stufe, Abklingzeit); erst nach seiner Zusage folgt die Arena.
      if (!inBattleRef.current) void ctrlRef.current?.challenge(action.enemy, (view) => enterBattle(view));
    }
    else gameRef.current?.scene()?.enterPortal(action.portal.name);
  }, [enterBattle]);
  const closeReading = useCallback(() => ctrlRef.current?.closeReading(), []);

  // Notausgang (E2): nur auf die Serverantwort `invalid` hin sichtbar (combatStore.invalidRef).
  const invalidRef = useCombat((s) => s.invalidRef);
  const onExit = useCallback((out: ExitOutcome) => {
    const combat = useCombat.getState();
    combat.clearInvalid();
    if (out.kind === 'resume') {
      // Der Server sagt: der Kampf läuft fehlerfrei → zurück hinein, mit seinem Stand.
      if (inBattleRef.current) { combat.applyResponse(out.view); gameRef.current?.battle()?.catchUp(); }
      else enterBattle(out.view, true);
      useWorld.getState().showToast('Der Server hat den Kampf geprüft: er läuft fehlerfrei weiter.');
      return;
    }
    useWorld.getState().showToast(out.kind === 'abandoned' ? 'Der Kampf wurde beendet – ohne Belohnung und ohne Verlust.' : 'Der Kampf ist bereits beendet.');
    // In der Arena: über „leaving“ zurück (Abo unten ruft afterBattle); sonst Welt direkt neu vom Server.
    if (inBattleRef.current) combat.setUi('leaving');
    else { gameRef.current?.scene()?.setFrozen(false); void ctrlRef.current?.afterBattle(); }
  }, [enterBattle]);

  // WebGL-Kontextverlust (Task 26): ehrlicher Hinweis mit „Neu laden“; verschwindet, wenn Phaser wiederherstellt.
  const [contextLost, setContextLost] = useState<null | 'lost' | 'failed'>(null);
  useEffect(() => {
    if (!contextLost || contextLost === 'failed') return;
    const t = window.setTimeout(() => setContextLost('failed'), 6000);
    return () => window.clearTimeout(t);
  }, [contextLost]);
  const currentScene = useCallback(() => gameRef.current?.scene() ?? null, []);
  const locateSlot = useCallback((slot: number) => gameRef.current?.battle()?.slotScreen(slot) ?? null, []);
  const openSettings = useCallback(() => setMenu('settings'), []);
  // Nach dem Lesen zurück auf den (neu eingehängten) Interaktionsknopf, damit Tastaturnutzer nicht neu durchs HUD tabben.
  const interactRef = useRef<HTMLButtonElement>(null);
  const returnInteractFocus = useCallback(() => interactRef.current, []);

  // Grafikprofil: geltendes Profil (Energiesparen → Niedrig, Automatik → ermittelte Stufe) und seine Werte.
  const graphics = useActiveGraphics();
  const pixelRatio = renderPixelRatio(graphics.params, window.devicePixelRatio || 1);
  const quality = graphics.profile === 'low' ? 'low' : 'high';
  const limit = frameLimit(settings);
  /** Ändert sich, sobald sich etwas an der Darstellung ändert → Szene derselben Karte neu aufbauen. */
  const graphicsKey = `${graphics.profile}|${JSON.stringify(graphics.params)}|${pixelRatio}`;
  /** Immer die aktuellen Werte (sceneInit wird auch aus dem einmal angelegten Controller aufgerufen). */
  const graphicsRef = useRef<{ profile: GraphicsProfile; params: ProfileParams; pixelRatio: number; key: string }>({ profile: graphics.profile, params: graphics.params, pixelRatio, key: graphicsKey });
  const appliedGraphics = useRef<string | null>(null);
  /** Nächstes sceneReady stammt aus einem Profil-Neuaufbau (kein Kartenbanner, kein neues Automatik-Fenster). */
  const profileRestartRef = useRef(false);
  const frozenRef = useRef(false);
  const limitRef = useRef(limit);
  /** Einstellungen der Arena (gelesen beim Betreten): Kurze Animationen, reduzierte Bewegung. */
  const motionRef = useRef({ short: settings.shortAnimations, reducedMotion: settings.reducedMotion });
  // Vor allen anderen Effekten: Refs tragen die Werte dieses Renderdurchgangs.
  useLayoutEffect(() => {
    graphicsRef.current = { profile: graphics.profile, params: graphics.params, pixelRatio, key: graphicsKey };
    limitRef.current = limit;
    motionRef.current = { short: settings.shortAnimations, reducedMotion: settings.reducedMotion };
  });
  // Automatik (nur Einstellung „Automatisch“): höchstens ein Abstieg je Karte, Hinweis im HUD.
  const autoRef = useRef<AutoQuality | null>(null);
  autoRef.current ??= new AutoQuality((to) => {
    useAutoProfile.getState().setAutoProfile(to);
    useWorld.getState().showToast(autoDowngradeText(to));
  }, useAutoProfile.getState().autoProfile);

  const sceneInit = useCallback((state: WorldState): SceneInit => {
    const marker = questMarker(state.tutorial.current, state.flags, state.character.school, state.map.key);
    return {
      map: MAPS[state.map.key]!,
      position: state.position,
      playerName: state.character.name,
      playerRig: 'player',
      playerSchool: state.character.school as SchoolKey,
      npcs: npcsForMap(state.map.key),
      discoveries: discoveriesForMap(state.map.key),
      found: foundDiscoveries(state.flags),
      targetNpc: marker?.npc ?? null,
      targetMarker: marker?.kind ?? '!',
      profile: graphicsRef.current.profile,
      graphics: graphicsRef.current.params,
      pixelRatio: graphicsRef.current.pixelRatio,
      enemyCooldowns: (() => { const c = useWorld.getState().cooldowns; return c.map === state.map.key ? c.until : {}; })(),
    };
  }, []);

  // Spielstart: Zustand laden, Figuren zeichnen, Phaser nachladen.
  useEffect(() => {
    let cancelled = false;
    const store = useWorld.getState();
    store.reset();
    let lastPosAt = 0;
    /** Aufräumen offener Warteschleifen der Ankunft beim Verlassen. */
    const waits: (() => void)[] = [];
    let arrivalAbort: AbortController | null = null;
    /** Ankunft steht an/läuft: kein Kartenbanner über der Sequenz; Überspringen vor dem Szenenstart wird vorgemerkt. */
    let arrivalPending = false;
    let earlySkip = false;
    const offs = [
      bus.on('nearNpc', (n) => useWorld.getState().setNearNpc(n)),
      bus.on('nearPortal', (p) => useWorld.getState().setNearPortal(p)),
      bus.on('nearDiscovery', (d) => useWorld.getState().setNearDiscovery(d)),
      bus.on('nearEnemy', (e) => useWorld.getState().setNearEnemy(e)),
      // Ausstehende Belohnung (E1), ausgezahlt in irgendeiner eigenen Antwort: anzeigen, sobald die Welt frei ist.
      onRewardsGranted((g) => {
        useWorld.getState().setGranted(g as unknown as RewardsGranted);
        // HUD auf den Serverstand nach der Auszahlung bringen; im Kampf holt afterBattle den Zustand ohnehin neu.
        if (useCombat.getState().ui === 'idle' && !ctrlRef.current?.isClaiming) void ctrlRef.current?.refreshProgress();
      }),
      bus.on('enteredPortal', (name) => { void ctrlRef.current?.portal(name); }),
      bus.on('arrivedAtNpc', (npc) => { void ctrlRef.current?.talk(npc); }),
      bus.on('sceneReady', (mapKey) => {
        if (profileRestartRef.current) {
          // Profil-Neuaufbau derselben Karte: kein Banner, das Automatik-Messfenster der Karte läuft weiter.
          profileRestartRef.current = false;
        } else {
          if (!arrivalPending) setBanner(MAPS[mapKey]?.name ?? null);
          autoRef.current?.reset(useAutoProfile.getState().autoProfile);
        }
        // Die neue Szene meldet direkt danach ihre Startposition (playerMoved); die Drossel darf
        // diese Meldung nicht verwerfen, sonst rechnet der Zielpfeil mit der alten Karte.
        lastPosAt = 0;
      }),
    ];
    offs.push(bus.on('playerMoved', (p) => {
      const now = performance.now();
      if (now - lastPosAt > 120) { lastPosAt = now; setPos({ x: p.x, y: p.y }); }
    }));

    /** Vaelorians Begrüßung (Server-Gespräch); true, wenn sie gezeigt und bis zum Ende geführt bzw. geschlossen wurde. */
    const arrivalDialogue = async (ctrl: WorldController): Promise<boolean> => {
      setArrival('dialogue');
      await ctrl.talk('vaelorian');
      if (cancelled || !useWorld.getState().dialogue) return false;
      await new Promise<void>((resolve) => {
        const unsub = useWorld.subscribe((s) => { if (!s.dialogue) { unsub(); resolve(); } });
        waits.push(() => { unsub(); resolve(); });
      });
      return !cancelled;
    };

    /**
     * Ankunftssequenz: Bilder (überspringbar per Knopf oder Escape) → Vaelorian-Dialog → arrival-complete (genau einmal,
     * auch wenn der Dialog nicht geladen werden konnte – Überspringen setzt das Flag immer).
     * Verlassen oder Neuladen vorher setzt kein Flag: die Sequenz kommt beim nächsten Betreten wieder.
     */
    const playArrival = async (ctrl: WorldController): Promise<void> => {
      const scene = gameRef.current?.scene();
      if (!scene) { arrivalPending = false; skipRef.current = null; setArrival('off'); return; }
      scene.setFrozen(true);
      const abort = new AbortController();
      arrivalAbort = abort;
      skipRef.current = () => abort.abort();
      // Schon vor dem Szenenstart übersprungen: sofort abbrechen (runCutscene räumt auf, der Dialog folgt).
      if (earlySkip) abort.abort();
      let dialogue: Promise<boolean> | null = null;
      const host: CutsceneHost = {
        play: (step) => {
          cutStepRef.current = step.kind;
          if (step.kind === 'dialogue') { dialogue = arrivalDialogue(ctrl); return dialogue.then(() => undefined); }
          return scene.playCut(step);
        },
        cancel: () => scene.cancelCut(),
      };
      const result = await new Promise<CutsceneResult>((resolve) => {
        void runCutscene(host, arrivalSteps(useSettings.getState().reducedMotion), resolve, abort.signal);
      });
      skipRef.current = null;
      cutStepRef.current = null;
      if (cancelled) return;
      // Übersprungen: der Dialog kommt trotzdem (läuft er schon, wird er zu Ende geführt).
      await (dialogue ?? (result === 'aborted' ? arrivalDialogue(ctrl) : Promise.resolve(false)));
      if (cancelled) return;
      try {
        const res = await Api.arrivalComplete();
        if (!cancelled) useWorld.getState().setProgress(res.flags, useWorld.getState().tutorial);
      } catch (e) {
        if (!cancelled) useWorld.getState().showToast(e instanceof Error ? e.message : 'Die Ankunft konnte nicht gespeichert werden.');
      }
      if (cancelled) return;
      arrivalPending = false;
      setArrival('off');
      // Kartenbanner erst nach der Sequenz.
      const mapKey = useWorld.getState().state?.map.key;
      if (mapKey) setBanner(MAPS[mapKey]?.name ?? null);
    };

    /**
     * Wartet auf das erste sceneReady. Lehnt ab mit LoadFailure('scene', 'timeout') nach timeoutMs bzw. sofort mit
     * LoadFailure('scene', 'scene') bei einem unbehandelten Fehler im Fenster bis READY.
     */
    const watchScene = (timeoutMs: number): { ready: Promise<void>; cancel: () => void } => {
      let cancel: () => void = () => undefined;
      const ready = new Promise<void>((resolve, reject) => {
        const onError = (ev: ErrorEvent) => { cleanup(); reject(new LoadFailure('scene', 'scene', 1, errorMessage(ev.error ?? ev.message))); };
        const timer = window.setTimeout(() => { cleanup(); reject(new LoadFailure('scene', 'timeout', 1, `Szene nicht bereit nach ${Math.round(timeoutMs)} ms`)); }, timeoutMs);
        const off = bus.on('sceneReady', () => { cleanup(); resolve(); });
        function cleanup() { window.clearTimeout(timer); off(); window.removeEventListener('error', onError); }
        window.addEventListener('error', onError);
        offs.push(cleanup);
        cancel = cleanup;
      });
      return { ready, cancel };
    };

    (async () => {
      try {
        // Ladeplan mit Zeitlimits (15 s je Asset, 60 s gesamt, eine Wiederholung; ?loadTimeout= kann nur verkürzen).
        // Kritisch: Kartendaten, eigene Figur, Spielgrafik-Modul (Phaser). Entbehrlich: Weltgrafiken (prozeduraler
        // Rückfall) und NPC-Figuren (Platzhalterfigur).
        const timeouts = loadTimeouts(window.location.search);
        const deadline = performance.now() + timeouts.totalMs;
        const planOpts = () => ({ totalTimeoutMs: Math.max(0, deadline - performance.now()), assetTimeoutMs: timeouts.assetMs });
        let shown = 0;
        const progress = (fraction: number) => {
          if (cancelled) return;
          shown = Math.max(shown, fraction);
          setLoadProgress(shown);
        };
        const optionalFailures: LoadFailure[] = [];

        // Stufe 1: Kartendaten (Serverzustand) und Sprite-Manifest.
        const stage1: { state?: WorldState; verdict?: ApiError; manifest: SpriteEntry[] } = { manifest: [] };
        const first = await runLoadPlan({
          critical: [{ label: 'world/state', run: async () => {
            try { stage1.state = await Api.worldState(); } catch (e) { if (isServerVerdict(e)) { stage1.verdict = e; return; } throw e; }
          } }],
          optional: [{ label: 'world/manifest.json', run: async () => { stage1.manifest = await fetchManifest(); } }],
        // Stufe 2 hat mindestens zwei Aufgaben (Figur, Phaser): so wächst der Balken nie rückwärts.
        }, (done, total) => progress(done / (total + 2)), planOpts());
        optionalFailures.push(...first.optionalFailures);
        if (cancelled) return;
        if (stage1.verdict) throw stage1.verdict;
        const loadedState = stage1.state;
        if (!loadedState) throw new LoadFailure('world/state', 'decode', 1);
        const manifest = stage1.manifest;
        setPos({ x: loadedState.position.x, y: loadedState.position.y });

        // Stufe 2: Figuren, Phaser und Weltgrafiken parallel.
        // Figuren-Rigs (fünf Ansichten × Teile) einmal je Figur: Spieler + NPCs der aktuellen Karte,
        // weitere Karten beim Wechsel. Texturen legt createGame nach READY an.
        const loaded = new Set<string>();
        const npcRigs = async (mapKey: string): Promise<RigSet[]> => {
          const list = await Promise.all(npcsForMap(mapKey)
            .filter((n) => !loaded.has(n.key))
            .map((n) => { loaded.add(n.key); return npcRigOrPlaceholder(n, timeouts.assetMs); }));
          reportOptional(list.flatMap((r) => (r.failure ? [r.failure] : [])));
          return list.map((r) => r.rig);
        };
        const stage2: { player?: RigSet; game?: typeof import('../../game/createGame') } = {};
        /** Nach Besitzer: ein verspätet doch noch fertiger erster Versuch überschreibt nur denselben Eintrag. */
        const npcRigsByOwner = new Map<string, RigSet>();
        const sprites: (WorldSprite | null)[] = manifest.map(() => null);
        const mapNpcs = npcsForMap(loadedState.map.key);
        mapNpcs.forEach((n) => loaded.add(n.key));
        const npcItems: LoadItem[] = mapNpcs.map((n) => ({
          label: `npc-${n.key}`,
          run: async () => { npcRigsByOwner.set(`npc-${n.key}`, await loadRig(`npc-${n.key}`, n.appearance, n.school, n.extras)); },
        }));
        const spriteItems: LoadItem[] = manifest.map((entry, i) => ({
          label: `world/${entry.file}`,
          run: async () => { sprites[i] = { entry, img: await loadImage(`/world/${entry.file}`) }; },
        }));
        const second = await runLoadPlan({
          critical: [
            // Phaser zuerst: bei überschrittenem Gesamtlimit nennt die Fehlerseite die erste offene kritische Aufgabe.
            { label: 'phaser', run: async () => { stage2.game = await import('../../game/createGame'); } },
            { label: 'figur', run: async () => { stage2.player = await loadRig('player', loadedState.character.appearance as Appearance, loadedState.character.school as SchoolKey); } },
          ],
          optional: [...npcItems, ...spriteItems],
        }, (done, total) => progress((2 + done) / (2 + total)), planOpts());
        if (cancelled) return;
        // Gescheiterte NPC-Figuren: Platzhalterfigur (Novizenrobe der Schule) statt unsichtbarer Figur.
        const npcList: RigSet[] = [];
        for (const n of mapNpcs) {
          const owner = `npc-${n.key}`;
          const failed = second.optionalFailures.some((f) => f.label === owner);
          const rig = failed ? await loadRig(owner, defaultAppearance(), n.school) : npcRigsByOwner.get(owner);
          if (rig) npcList.push(rig);
        }
        optionalFailures.push(...second.optionalFailures);
        reportOptional(optionalFailures);
        if (cancelled || !hostRef.current || !stage2.player || !stage2.game) return;
        const { createGame } = stage2.game;
        const rigs: RigSet[] = [stage2.player, ...npcList];
        store.setState(loadedState);
        // Der Ladebildschirm bleibt (bei 100 %), bis die Szene READY meldet – sonst bliebe ein Fehler im Szenenaufbau schwarz.
        const ctrl = new WorldController({
          scene: () => gameRef.current?.scene() ?? null,
          // Die Szene bleibt eingefroren (busy), bis die NPC-Figuren der Zielkarte geladen sind.
          changeMap: async (s) => {
            const more = await npcRigs(s.map.key);
            if (cancelled) return;
            gameRef.current?.addRigs(more);
            // Neue Karte mit den aktuellen Profilwerten (auch der Leinwandauflösung) – kein zweiter Neuaufbau danach.
            appliedGraphics.current = graphicsRef.current.key;
            gameRef.current?.setPixelRatio(graphicsRef.current.pixelRatio);
            gameRef.current?.restart(sceneInit(s));
          },
          lost: (reason) => { if (reason === 'session') { void logout(); } else { go('characters'); } },
          // Server kämpft, die Welt wusste es nicht (verlorene Startantwort, 409 in_combat): in die Arena.
          combat: (view, fresh) => { if (!inBattleRef.current) enterBattle(view, !fresh); },
          invalid: (ref) => useCombat.getState().markInvalid(ref),
        });
        ctrlRef.current = ctrl;
        // Ohne arrival_seen beginnt die Welt mit der Ankunftssequenz (der Server hat die Figur an den Ankunftspunkt gestellt).
        const needsArrival = !loadedState.flags.includes('arrival_seen');
        const sceneReady = needsArrival ? new Promise<void>((resolve) => { const off = bus.on('sceneReady', () => { off(); resolve(); }); offs.push(off); }) : null;
        // Szenen-Wächter (Spec 6.4 „nie endlos schwarz“): Die Szene muss innerhalb des restlichen Gesamtlimits (60 s ab
        // Ladebeginn) READY melden. Wirft createGame (z. B. kein WebGL) oder fällt während des Aufbaus ein unbehandelter
        // Fehler (Phaser-READY, WorldScene.create), erscheint sofort die Fehlerseite.
        const firstReady = watchScene(Math.max(0, deadline - performance.now()));
        if (needsArrival) {
          arrivalPending = true;
          // Knopf ist ab sofort sichtbar; bis die Szene steht, merkt er sich das Überspringen nur vor.
          skipRef.current = () => { earlySkip = true; };
          setArrival('playing');
        }
        appliedGraphics.current = graphicsRef.current.key;
        try {
          const battleOptions = () => {
            const st = useWorld.getState().state;
            if (!st) return null;
            const g = graphicsRef.current;
            return { profile: g.profile, graphics: g.params, pixelRatio: g.pixelRatio, ...motionRef.current, playerSchool: st.character.school as SchoolKey };
          };
          gameRef.current = createGame(hostRef.current, { ...sceneInit(loadedState), arrival: needsArrival }, rigs, sprites.filter((x): x is WorldSprite => x !== null), limitRef.current, battleOptions);
        } catch (e) {
          firstReady.cancel();
          throw new LoadFailure('scene', 'scene', 1, errorMessage(e));
        }
        ctrl.start();
        offs.push(gameRef.current.onContextChange((lost) => {
          setContextLost(lost ? 'lost' : null);
          if (lost) void reportClientError({ kind: 'scene', asset: 'webgl:context', message: 'WebGL-Kontext verloren' });
        }));
        await firstReady.ready;
        if (cancelled) return;
        setLoadProgress(null);
        // Laufender Kampf (z. B. nach Neuladen): zurück in die Arena, nur Blende, keine alten Ereignisse erneut.
        if (!needsArrival && loadedState.combat?.status === 'in_combat') {
          try {
            const view = await combatApi.state();
            // Beschädigter Kampf (Server: invalid): keine leere Arena, sondern der Notausgang (E2).
            if (!cancelled && view.inCombat && view.combatRef && view.invalid) useCombat.getState().markInvalid(view.combatRef);
            else if (!cancelled && view.inCombat && view.combatRef) {
              enterBattle(view, true);
              // Zurückkehren nach dem Neuladen zählt wie die Rückkehr aus dem Hintergrund: resume + state(since); neue
              // Ereignisse reihen sich hinter den Wiedereinstieg (kein Überspringen – die Arena baut sich gerade auf).
              void resyncCombat();
            }
          } catch (e) {
            if (!cancelled) useWorld.getState().showToast(e instanceof Error ? e.message : 'Der laufende Kampf konnte nicht geladen werden.');
          }
        }
        // Ausstehende Siegbelohnung (E1) beim Betreten: GET meldet sie nur, ein leerer Abgleich zahlt sie aus (Task 25).
        if (!needsArrival && loadedState.rewardPending && loadedState.combat?.status !== 'in_combat') void ctrl.claimPendingReward();
        if (sceneReady) {
          await sceneReady;
          if (!cancelled) await playArrival(ctrl);
        }
      } catch (e) {
        if (cancelled) return;
        if (e instanceof LoadFailure) {
          if (e.label === 'scene') {
            // Halb gestartete Spielgrafik abbauen: keine weiteren Fehler je Bild, kein Abgleich mit dem Server.
            ctrlRef.current?.stop();
            try { gameRef.current?.destroy(); } catch { /* Phaser war schon defekt */ }
            gameRef.current = null;
          }
          setFailure(e);
          void reportClientError({ kind: e.kind, asset: e.label, message: e.message });
          return;
        }
        if (e instanceof ApiError && e.code === 'no_character') { go('characters'); return; }
        if (e instanceof ApiError && e.status === 401) { void logout(); return; }
        setError(e instanceof Error ? e.message : 'Die Welt konnte nicht geladen werden.');
      }
    })();

    return () => {
      cancelled = true;
      arrivalAbort?.abort();
      waits.forEach((w) => w());
      offs.forEach((off) => off());
      useCombat.getState().reset();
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

  // Gebietsmusik und Umgebungsklang: beim Laden und bei jedem Kartenwechsel (Portal-Antwort setzt den
  // Kartenschlüssel) mit Überblendung; Profil Niedrig (auch Energiesparen) halbiert die Schichten.
  useEffect(() => {
    const m = mapKey ? MAPS[mapKey] : undefined;
    audio.setAmbienceQuality(quality);
    if (m) audio.startWorld(m.music, m.ambient);
  }, [mapKey, quality]);
  useEffect(() => () => audio.stopWorld(), []);
  const school = world.state?.character.school ?? '';
  const stepGoal = useMemo(() => (step ? stepTarget(step, school) : null), [step, school]);
  // Questmarker „!“/„?“ nur aus Serverzustand (aktueller Schritt + Flags).
  const marker = questMarker(world.tutorial.current, world.flags, school, mapKey);
  const markerNpc = marker?.npc ?? null, markerKind = marker?.kind ?? '!';
  useEffect(() => {
    gameRef.current?.scene()?.setTarget(markerNpc, markerKind);
  }, [markerNpc, markerKind]);
  // Fundzustand der Entdeckungen nur aus den Serverflags: Funkeln dämpfen, versteckte Durchgänge zeigen.
  const foundKey = foundDiscoveries(world.flags).join(',');
  useEffect(() => {
    gameRef.current?.scene()?.setFound(foundKey ? foundKey.split(',') : []);
  }, [foundKey]);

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
      // Während der Ankunft: Escape überspringt die Bilder; Menü und Ansprechen ruhen.
      const phase = arrivalRef.current;
      if (phase !== 'off') {
        if (e.key === 'Escape' && phase === 'playing') { e.preventDefault(); skipRef.current?.(); }
        return;
      }
      const w = useWorld.getState();
      // Das Lesefenster fängt seine Tasten selbst ab (BookWindow); hier zur Sicherheit nichts auslösen.
      if (w.reading) return;
      // In der Arena gibt es keine Welt-Interaktion (Kampfsteuerung: Task 10); Escape öffnet weiter das Menü.
      if (inBattleRef.current) { if (e.key === 'Escape') setMenu('main'); return; }
      const action = interactionFor(w.nearNpc, w.nearPortal, w.nearDiscovery, w.nearEnemy);
      // Gegner erholt sich noch: Taste E wie der gesperrte Knopf (der Server lehnte ohnehin mit 409 ab).
      const resting = action && 'enemy' in action && w.cooldowns.map === w.state?.map.key && cooldownLeft(w.cooldowns.until[action.enemy.name], Date.now()) > 0;
      if ((e.key === 'e' || e.key === 'E' || e.key === ' ') && action && !w.dialogue && !w.busy && !resting && !useCombat.getState().invalidRef) {
        e.preventDefault();
        interact(action);
      }
      if (e.key === 'Escape' && !w.dialogue) setMenu('main');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menu, arrival, interact]);

  // Menü, Gespräche und das Lesefenster halten die Figur an.
  useEffect(() => {
    frozenRef.current = !!menu || !!world.dialogue || !!world.reading || arrival !== 'off' || inBattle || !!invalidRef;
    gameRef.current?.scene()?.setFrozen(frozenRef.current);
  }, [menu, world.dialogue, world.reading, arrival, inBattle, invalidRef]);

  // Arena verlassen: sobald der Kampfzustand „leaving“ meldet (Ergebnis/Flucht, Task 10/25), läuft die Welt weiter.
  useEffect(() => useCombat.subscribe((c) => {
    if (c.ui !== 'leaving' || !inBattleRef.current) return;
    setInBattle(false);
    bus.emit('battleLeave');
    useCombat.getState().reset();
    // Position (Niederlage: Spawn), Gold/EP und Kampfstatus neu vom Server.
    void ctrlRef.current?.afterBattle();
  }), [setInBattle]);

  // App-Wechsel in der Arena (Task 26, Review Focus 2): im Hintergrund die laufende Choreografie abbrechen (Klang
  // ruht ohnehin: App.tsx hält den Audiokontext an); zurück im Vordergrund GET combat/state?since abgleichen und genau
  // diesen Stand zeigen. Außerhalb der Arena: ein begonnener Kampf, von dem die Welt nichts weiß, wird aufgenommen.
  useEffect(() => {
    const onVis = () => {
      if (!inBattleRef.current) { if (!document.hidden && ctrlRef.current?.combatPending) void ctrlRef.current.checkCombat(); return; }
      if (document.hidden) { gameRef.current?.battle()?.catchUp(); return; }
      void resyncCombat().then((out) => { if (out === 'synced') gameRef.current?.battle()?.catchUp(); });
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);
  // Wiederverbindung (net/connection.ts): Arena gleicht ab, die Welt prüft auf einen begonnenen Kampf.
  const restoredAt = useConnection((s) => s.restoredAt);
  useEffect(() => {
    if (restoredAt === null) return;
    // Eine Netzmeldung aus der Offline-Zeit ist überholt (die Anzeige erklärte sie); nicht kurz aufblitzen lassen.
    if (inBattleRef.current) useCombat.getState().clearError();
    if (inBattleRef.current) void resyncCombat().then((out) => { if (out === 'synced') gameRef.current?.battle()?.catchUp(); });
    else if (ctrlRef.current?.combatPending) void ctrlRef.current.checkCombat();
  }, [restoredAt]);

  // Profilwechsel wirkt sofort: Szene derselben Karte mit den neuen Werten neu aufbauen (Leinwandauflösung,
  // Lichter, Partikel, Schatten, Umgebung werden beim Aufbau festgelegt). Nicht während der Ankunftssequenz oder
  // eines Kartenwechsels – dann danach. Position, Blickrichtung und Zoomstufe bleiben, die Figur erscheint nicht neu.
  const busy = world.busy;
  useEffect(() => {
    const game = gameRef.current, ctrl = ctrlRef.current;
    if (!game || !ctrl || appliedGraphics.current === graphicsKey || arrival !== 'off' || busy || inBattle) return;
    appliedGraphics.current = graphicsKey;
    void ctrl.rebuild(() => {
      const scene = game.scene();
      const state = useWorld.getState().state;
      if (!scene) return;
      const pos = scene.position();
      // Karte wechselt gerade (Zustand und Szene uneins): der Kartenwechsel baut ohnehin mit den neuen Werten auf.
      if (!state || pos.map !== state.map.key) { scene.setFrozen(frozenRef.current); return; }
      profileRestartRef.current = true;
      game.setPixelRatio(graphicsRef.current.pixelRatio);
      game.restart({ ...sceneInit(state), position: { ...state.position, x: pos.x, y: pos.y, dir: pos.dir }, resume: true, frozen: frozenRef.current });
    });
  }, [graphicsKey, arrival, busy, inBattle, sceneInit]);

  // Energiesparmodus: Welt auf 30 Bilder/s begrenzen (wirkt ohne Neuaufbau).
  useEffect(() => { gameRef.current?.setFrameLimit(limit); }, [limit]);

  // Automatik: gezählte Bildrate alle 500 ms (gezeichnete Spielschritte), nur bei „Automatisch“ und ohne Energiesparen.
  const autoActive = settings.graphicsProfile === 'auto' && !settings.powerSaver;
  useEffect(() => {
    if (!autoActive) return;
    let lastFrame = -1, lastT = 0;
    const id = window.setInterval(() => {
      const scene = gameRef.current?.scene();
      // Im Hintergrund ruht die Bildschleife: solche Werte wären keine Bildrate.
      if (!scene || document.visibilityState !== 'visible') { lastFrame = -1; return; }
      const frame = scene.frameCount(), t = performance.now();
      if (lastFrame >= 0 && t > lastT) autoRef.current?.sample(((frame - lastFrame) * 1000) / (t - lastT), t);
      lastFrame = frame;
      lastT = t;
    }, 500);
    return () => window.clearInterval(id);
  }, [autoActive]);

  // DEV-Testschnittstelle für Playwright (nicht im Produktions-Build).
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { __arcantisTest?: unknown }).__arcantisTest = {
      walkTo: (x: number, y: number, npc?: string) => gameRef.current?.scene()?.walkTo(x, y, npc) ?? false,
      position: () => gameRef.current?.scene()?.position() ?? null,
      anim: () => gameRef.current?.scene()?.playerAnim() ?? null,
      fps: () => (gameRef.current?.scene() as unknown as { fps(): number } | null)?.fps() ?? 0,
      /** Leistungszähler (tools/perf/profile-world.mjs): fps, Zeichenaufrufe, Objekte, Partikel, Lichter, Texturen, Heap. */
      perfStats: () => (gameRef.current?.scene() as unknown as { perfStats(): unknown } | null)?.perfStats() ?? null,
      /** Faktor für eine Ursachenmessung ab-/anschalten (lights, overlay, particles, animation, offscreen, ground, actors, labels, all). */
      perfFactor: (factor: string, off: boolean) => (gameRef.current?.scene() as unknown as { perfFactor(f: string, o: boolean): number } | null)?.perfFactor(factor, off) ?? 0,
      talk: (npc: string) => ctrlRef.current?.talk(npc),
      /** Laufender Schritt der Ankunftssequenz (null = keine Sequenz). */
      cutStep: () => cutStepRef.current,
      zoom: () => gameRef.current?.scene()?.zoomLevel() ?? null,
      /** Aktueller (kosmetischer) Zustand eines NPCs der Karte. */
      npc: (key: string) => gameRef.current?.scene()?.npcState(key) ?? null,
      /** Questmarker über einem NPC: { npc, kind: '!' | '?' } oder null. */
      marker: () => gameRef.current?.scene()?.markerInfo() ?? null,
      /** Läuft neben die aktuelle Position eines NPCs (ohne ihn anzusprechen). */
      approachNpc: (key: string) => gameRef.current?.scene()?.approachNpc(key) ?? false,
      /** Funkeln der Karte: { key, found, particles } je Entdeckung (Fundzustand aus den Serverflags). */
      discoveries: () => gameRef.current?.scene()?.discoveryState() ?? [],
      /** Gewünschter Weltklang: { music, ambient, recipe, playing }. */
      sound: () => audio.worldState(),
      /** Seitenkoordinaten eines Kachelpunkts (zum echten Antippen). */
      pagePoint: (x: number, y: number) => gameRef.current?.scene()?.pagePoint(x, y) ?? null,
      /** Seitenkoordinaten der Robenmitte der Spielfigur (Pixelprobe). */
      robePoint: () => gameRef.current?.scene()?.robePoint() ?? null,
      /** Arena: Name, Übergang fertig, Teilnehmer (Position, sichtbar), prozedural ersetzte Grafiken; null außerhalb. */
      battle: () => gameRef.current?.battle()?.probe() ?? null,
      /** Gegner der Karte (Task 25): Name, Gegnerart, sichtbar, Animation, Abklingzeit (s), Deckkraft, Schildtext. */
      worldEnemies: () => gameRef.current?.scene()?.enemies() ?? [],
      /** Ausstehende, eben ausgezahlte Belohnung (E1) im Bildschirm; null = keine Anzeige. */
      granted: () => useWorld.getState().granted,
      /** Task 26: Notausgang offen (Kampfreferenz) oder null; Audiokontext; Kontextverlust auslösen/beenden. */
      invalidRef: () => useCombat.getState().invalidRef,
      audioState: () => audio.contextState(),
      loseContext: (lose: boolean) => gameRef.current?.loseContext(lose) ?? false,
      /** Zustand der Kampfoberfläche (combatStore: idle|entering|choosing|…). */
      combatUi: () => useCombat.getState().ui,
      /** Statusschlüssel einer Figur laut CombatView (Strategie im Reaktions-E2E, Task 23). */
      statuses: (slot: number) => useCombat.getState().view?.participants?.find((p) => p.slot === slot)?.statuses.map((x) => x.key) ?? [],
      /** Als Textur geladene Weltgrafiken (leer = alles prozedural). */
      spriteKeys: () => gameRef.current?.spriteKeys() ?? [],
      /** Grafikprofil: Einstellung, geltendes Profil, Leinwandpixel je CSS-Pixel. */
      graphics: () => ({ setting: useSettings.getState().graphicsProfile, profile: graphicsRef.current.profile, pixelRatio: graphicsRef.current.pixelRatio }),
      /** Automatik prüfen: neues Messfenster mit 21 künstlichen Werten (fps) über 10 s – entscheidet sofort. */
      autoSamples: (fps: number) => {
        const q = autoRef.current;
        if (!q || useSettings.getState().graphicsProfile !== 'auto') return false;
        q.reset(useAutoProfile.getState().autoProfile);
        for (let t = 0; t <= 10000; t += 500) q.sample(fps, t);
        return true;
      },
    };
    return () => { delete (window as unknown as { __arcantisTest?: unknown }).__arcantisTest; };
  }, []);

  // Ziel-NPC auf dieser Karte: Pfeil (und Minimap-Raute) folgen seiner aktuellen Position statt dem Heimatpunkt.
  const targetNpcKey = stepGoal && stepGoal.map === mapKey ? stepGoal.npc ?? null : null;
  const [liveNpc, setLiveNpc] = useState<{ map: string; key: string; x: number; y: number } | null>(null);
  useEffect(() => {
    if (!targetNpcKey) return;
    // Gedrosselt wie die Spielerposition (≥ 120 ms); die Szene meldet ohnehin nur bei Bewegung (≤ 1× je 150 ms).
    let last = 0;
    return bus.on('npcsMoved', (list) => {
      const n = list.find((e) => e.key === targetNpcKey);
      const now = performance.now();
      if (!n || now - last < 120) return;
      last = now;
      setLiveNpc({ map: mapKey, key: n.key, x: n.x, y: n.y });
    });
  }, [targetNpcKey, mapKey]);
  const target = useMemo(() => {
    const t = stepGoal && mapKey ? routeTarget(mapKey, stepGoal) : null;
    if (!t || !liveNpc || liveNpc.map !== mapKey || liveNpc.key !== targetNpcKey) return t;
    return { ...t, x: liveNpc.x, y: liveNpc.y };
  }, [stepGoal, mapKey, liveNpc, targetNpcKey]);
  const arrow = useMemo(() => {
    if (!target || !pos) return null;
    const a = toScreen(pos.x, pos.y), b = toScreen(target.x, target.y);
    const dist = Math.hypot(target.x - pos.x, target.y - pos.y);
    return { angle: Math.atan2(b.y - a.y, b.x - a.x) * (180 / Math.PI), near: dist < 2.5 };
  }, [target, pos]);

  const character = world.state?.character;
  const dialogue = world.dialogue;
  const map = mapKey ? MAPS[mapKey] : undefined;
  const mapNpcs = useMemo(() => npcsForMap(mapKey), [mapKey]);
  const startPos = world.state?.position;
  const minimapStart = useMemo(() => (startPos ? { x: startPos.x, y: startPos.y } : { x: 0, y: 0 }), [startPos]);
  const minimapTarget = useMemo(() => (target ? { x: target.x, y: target.y } : null), [target]);
  const minimapWidth = useMinimapWidth();
  const action = interactionFor(world.nearNpc, world.nearPortal, world.nearDiscovery, world.nearEnemy);
  const reading = world.reading;
  const playing = arrival === 'off' && !dialogue && !menu && !reading && !inBattle && !invalidRef;
  // Gegner erholt sich (Abklingzeit laut Server): Knopf zeigt das und ist gesperrt; der Server entscheidet weiter (409).
  const cooling = useCooldownLeft(action && 'enemy' in action ? action.enemy.name : null, mapKey);
  const hiddenKey = map ? hiddenPortals(map, world.flags).join(',') : '';
  const minimapHidden = useMemo(() => (hiddenKey ? hiddenKey.split(',') : []), [hiddenKey]);
  const showPerf = useMemo(() => perfOverlayRequested(window.location.search), []);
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

      {loadProgress !== null && !error && !failure && <LoadingScreen progress={loadProgress} label="Die Akademie erwacht" />}
      {failure && <LoadError failure={failure} onReload={() => window.location.reload()} onMenu={() => go('characters')} />}

      {arrival === 'playing' && <div className="arrival-bars" aria-hidden="true" />}
      {arrival === 'playing' && (
        <button className="arrival-skip" onClick={() => skipRef.current?.()} autoFocus>
          Überspringen<span className="arrival-skip-key" aria-hidden="true">Esc</span>
        </button>
      )}

      {character && world.state && arrival === 'off' && !inBattle && (
        <header className="hud-top">
          <div className="hud-left">
            <HudPlate
              name={character.name}
              level={character.level}
              school={character.school as SchoolKey}
              appearance={character.appearance as Appearance}
              stats={world.state.stats}
              gold={world.state.gold}
            />
            {map && <Minimap map={map} npcs={mapNpcs} target={minimapTarget} targetNpc={targetNpcKey} start={minimapStart} width={minimapWidth} hidden={minimapHidden} />}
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

          {/* Spielmenüs (Inventar, Zauberbuch …) bekommen erst Knöpfe, wenn sie umgesetzt sind (hud/menus.ts, visibleMenus). */}
          <button className="hud-menu" onClick={() => setMenu('main')} aria-label="Menü öffnen">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7 H19 M5 12 H19 M5 17 H19" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
          </button>
        </header>
      )}

      {banner && <p className="hud-banner" key={banner}>{banner}</p>}
      {world.toast && <p className="hud-toast" role="status">{world.toast}</p>}

      {action && playing && (
        <button
          ref={interactRef} className={`hud-interact ${cooling > 0 ? 'is-cooling' : ''}`} disabled={world.busy || cooling > 0} onClick={() => interact(action)}
          aria-label={cooling > 0 ? `${action.name} erholt sich noch ${cooling} s` : interactionLabel(action)} data-kind={action.kind} data-cooldown={cooling > 0 ? cooling : undefined}
        >
          <span className="hud-interact-key" aria-hidden="true">{coarsePointer || cooling > 0 ? '' : 'E'}</span>
          <span className="hud-interact-text" aria-hidden="true">
            <span className="hud-interact-verb">{cooling > 0 ? `Erholt sich · ${cooling} s` : action.verb}</span>
            {action.name && <span className="hud-interact-name">{action.kind === 'npc' ? NPCS.find((n) => n.key === action.npc)?.short ?? action.name : action.name}</span>}
          </span>
        </button>
      )}

      {world.state && playing && <ZoomControls scene={() => gameRef.current?.scene() ?? null} />}
      {showPerf && world.state && <PerfOverlay scene={currentScene} setting={settings.graphicsProfile} profile={graphics.profile} pixelRatio={pixelRatio} />}

      {coarsePointer && world.state && playing && <Joystick />}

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

      {inBattle && <BattleHud locate={locateSlot} reducedMotion={settings.reducedMotion} profile={graphics.profile} shortAnimations={settings.shortAnimations} onSettings={openSettings} />}
      {invalidRef && <div className="bt"><EmergencyExit combatRef={invalidRef} onDone={onExit} onReload={() => window.location.reload()} /></div>}
      {contextLost && (
        <div className="world-context-lost" role="alertdialog" aria-modal="true" aria-labelledby="ctx-title">
          <section>
            <h2 id="ctx-title">{contextLost === 'lost' ? 'Grafik wird wiederhergestellt …' : 'Grafik konnte nicht wiederhergestellt werden'}</h2>
            <p>
              {contextLost === 'lost'
                ? 'Das Gerät hat die Spielgrafik zurückgesetzt (z. B. wegen Speichermangel oder eines App-Wechsels). Sie wird gerade neu aufgebaut.'
                : 'Lade die Seite neu. Dein Fortschritt und ein laufender Kampf liegen sicher auf dem Server – du kehrst an dieselbe Stelle zurück.'}
            </p>
            <Button onClick={() => window.location.reload()} autoFocus>Neu laden</Button>
          </section>
        </div>
      )}
      {!inBattle && grantedShown && (
        <PendingRewardDialog
          reward={grantedShown} reducedMotion={settings.reducedMotion} short={settings.shortAnimations}
          shimmer={graphics.profile !== 'low' && !settings.reducedMotion} onClose={() => useWorld.getState().setGranted(null)}
        />
      )}

      {reading && <DiscoveryReader reading={reading} total={world.state?.discoveries.total ?? reading.count} onClose={closeReading} returnFocus={returnInteractFocus} />}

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

/** Restliche Abklingzeit (s) eines Gegners der aktuellen Karte laut Server, sekündlich heruntergezählt; 0 = bereit. */
function useCooldownLeft(name: string | null, mapKey: string): number {
  const until = useWorld((s) => (name && s.cooldowns.map === mapKey ? s.cooldowns.until[name] : undefined));
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until === undefined || until <= Date.now()) return;
    const first = window.setTimeout(() => setNow(Date.now()), 0);
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => { window.clearTimeout(first); window.clearInterval(t); };
  }, [until]);
  return cooldownLeft(until, now);
}

/** Breite der Minimap-Raute: klein auf niedrigen Querformaten, größer ab Tablet. */
function useMinimapWidth(): number {
  const pick = () => (window.innerHeight <= 430 ? 132 : window.innerWidth >= 1100 && window.innerHeight >= 700 ? 236 : 156);
  const [w, setW] = useState(pick);
  useEffect(() => {
    const on = () => setW(pick());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return w;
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
