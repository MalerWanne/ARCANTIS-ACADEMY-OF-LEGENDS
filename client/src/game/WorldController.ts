// Verbindet Szene und Server: bündelt Bewegung, reicht Portale und Gespräche weiter.
// Alle Anfragen laufen nacheinander, damit Wegpunkte in der richtigen Reihenfolge ankommen.
import { Api, ApiError, type DialogueNode, type WorldPosition, type WorldState } from '../net/api';
import { useWorld } from '../state/world';
import { SYNC_INTERVAL_MS } from './movement';
import type { SceneHandle } from './WorldScene';
import { bus, type NearEnemy } from './bus';
import { combatApi } from '../battle/combatApi';
import { useCombat } from '../battle/combatStore';
import type { CombatView } from '../battle/types';

export interface ControllerHooks {
  scene: () => SceneHandle | null;
  /** Lädt fehlende Figuren der Zielkarte und startet die Szene neu (Spiel bleibt bis dahin eingefroren). */
  changeMap: (state: WorldState) => void | Promise<void>;
  lost: (reason: 'session' | 'character') => void;
  /**
   * Der Server führt einen Kampf, von dem die Welt nichts weiß (Startantwort nach allen Wiederholungen verloren, oder
   * eine Weltanfrage meldet 409 in_combat): in die Arena. `fresh` = eben begonnen (voller Übergang, Startereignisse),
   * sonst Wiedereinstieg (nur Blende).
   */
  combat?: (view: CombatView, fresh: boolean) => void;
  /** Der Server meldet den laufenden Kampf als nicht ladbar (GET combat/state invalid) → Notausgang (E2). */
  invalid?: (combatRef: string) => void;
}

/** Nachfragen nach verlorener Startantwort (ms Wartezeit vor GET combat/state): sofort, dann 1 s, 2 s, 4 s. */
export const LOST_START_CHECKS_MS = [0, 1000, 2000, 4000] as const;

const sleep = (ms: number) => new Promise<void>((resolve) => { if (ms <= 0) resolve(); else setTimeout(resolve, ms); });

export class WorldController {
  private queue: Promise<unknown> = Promise.resolve();
  private timer = 0;
  private stopped = false;

  constructor(private readonly hooks: ControllerHooks) {}

  start(): void {
    this.stopped = false;
    this.timer = window.setInterval(() => { void this.flush(); }, SYNC_INTERVAL_MS);
  }

  stop(): void {
    this.stopped = true;
    window.clearInterval(this.timer);
  }

  private enqueue<T>(job: () => Promise<T>): Promise<T | undefined> {
    const run = this.queue.then(() => (this.stopped ? undefined : job()));
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Gesammelte Wegpunkte an den Server; bei Korrektur springt die Figur auf die Serverposition. */
  flush(): Promise<void> {
    return this.enqueue(async () => {
      const move = this.hooks.scene()?.takeMove();
      if (!move) return;
      try {
        const res = await Api.worldSync(move);
        if (res.corrected) this.hooks.scene()?.snap(res.position);
      } catch (e) {
        this.handle(e);
      }
    }).then(() => undefined);
  }

  /**
   * Szene derselben Karte neu aufbauen (Grafikprofil gewechselt): in der Warteschlange, also nie während eines
   * Portalwechsels oder Gesprächsaufrufs; vorher werden die gesammelten Wegpunkte abgeglichen, damit der Server die
   * Position kennt, an der die neue Szene beginnt.
   */
  rebuild(restart: () => void): Promise<void> {
    return this.enqueue(async () => {
      const scene = this.hooks.scene();
      // Anhalten und den letzten Punkt markieren: kein Schritt geht zwischen Abgleich und Neuaufbau verloren.
      scene?.setFrozen(true);
      scene?.mark();
      const move = scene?.takeMove();
      if (move) {
        try {
          const res = await Api.worldSync(move);
          if (res.corrected) this.hooks.scene()?.snap(res.position);
        } catch (e) {
          this.handle(e);
        }
      }
      restart();
    }).then(() => undefined);
  }

  portal(name: string): Promise<void> {
    return this.enqueue(async () => {
      const scene = this.hooks.scene();
      if (!scene) return;
      scene.setFrozen(true);
      scene.mark();
      const move = scene.takeMove() ?? undefined;
      useWorld.getState().setBusy(true);
      try {
        const state = await Api.worldPortal(name, move);
        // Erst nach der Zusage des Servers verschwindet die Figur (kurz, < 0,5 s); abgelehnte Portale zeigen keinen Teleport.
        await scene.teleport();
        useWorld.getState().setState(state);
        await this.hooks.changeMap(state);
      } catch (e) {
        scene.setFrozen(false);
        if (e instanceof ApiError && e.code === 'portal_locked') {
          useWorld.getState().showToast(e.message);
          scene.stepBack();
        } else {
          this.handle(e);
          scene.stepBack();
        }
      } finally {
        useWorld.getState().setBusy(false);
      }
    }).then(() => undefined);
  }

  talk(npc: string): Promise<void> {
    return this.enqueue(async () => {
      const scene = this.hooks.scene();
      const store = useWorld.getState();
      // Nie zwei Modale übereinander: während Dialog oder Lesefenster wird nicht angesprochen (wie discover()).
      if (!scene || store.dialogue || store.reading) return;
      scene.interact(npc);
      scene.mark();
      const move = scene.takeMove() ?? undefined;
      scene.setFrozen(true);
      useWorld.getState().setBusy(true);
      try {
        const res = await Api.worldTalk(npc, move);
        useWorld.getState().setDialogue(res.dialogue);
      } catch (e) {
        scene.setFrozen(false);
        this.handle(e);
      } finally {
        useWorld.getState().setBusy(false);
      }
    }).then(() => undefined);
  }

  /**
   * Entdeckung lesen/untersuchen: Figur wendet sich dem Ort zu (Animation interact), schickt die letzten Wegpunkte mit
   * und öffnet bei Erfolg das Lesefenster. Die Szene bleibt bis zum Schließen angehalten (closeReading).
   */
  discover(key: string, at: { x: number; y: number }): Promise<void> {
    return this.enqueue(async () => {
      const scene = this.hooks.scene();
      const store = useWorld.getState();
      if (!scene || store.dialogue || store.reading) return;
      scene.interactAt(at.x, at.y);
      scene.mark();
      const move = scene.takeMove() ?? undefined;
      scene.setFrozen(true);
      store.setBusy(true);
      try {
        const res = await Api.worldDiscover(key, move);
        // Flag und Zähler übernimmt der Store; der Bildschirm reicht den Fundzustand an die Szene weiter (setFound).
        useWorld.getState().openReading(res);
      } catch (e) {
        scene.setFrozen(false);
        this.handle(e);
      } finally {
        useWorld.getState().setBusy(false);
      }
    }).then(() => undefined);
  }

  /**
   * Gegner herausfordern: Figur wendet sich ihm zu und die Welt hält an (bus challenge); die letzten Wegpunkte gehen
   * zuerst an den Server (er prüft die Reichweite an seiner Position), dann POST combat/start. Erst nach der Zusage
   * übergibt `enter` den Kampf an die Arena; bei Ablehnung erscheint die Servermeldung und die Welt läuft weiter.
   */
  challenge(enemy: NearEnemy, enter: (view: CombatView) => void): Promise<void> {
    return this.enqueue(async () => {
      const scene = this.hooks.scene();
      const store = useWorld.getState();
      // Doppelklick/Taste E während der ersten Herausforderung: die zweite läuft in der Warteschlange hinterher und
      // fände sonst einen schon begonnenen Kampf vor (Server: 409 in_combat). Nur aus der Welt ohne laufenden Kampf.
      if (!scene || store.dialogue || store.reading || store.busy || useCombat.getState().ui !== 'idle') return;
      bus.emit('challenge', enemy);
      scene.mark();
      const move = scene.takeMove();
      store.setBusy(true);
      try {
        if (move) {
          const res = await Api.worldSync(move);
          if (res.corrected) this.hooks.scene()?.snap(res.position);
        }
        const view = await combatApi.start(`${scene.position().map}:${enemy.name}`);
        enter(view);
      } catch (e) {
        // Startantwort nach allen Wiederholungen (gleicher Idempotency-Key) verloren: Der Server kann den Kampf schon
        // begonnen haben. Erst nachfragen (GET combat/state) – die Welt bleibt solange angehalten, statt weiterzulaufen,
        // während der Server schon kämpft (Befund Task 9). Bleibt es offen, prüft checkCombat() nach der Wiederverbindung.
        if (e instanceof ApiError && e.isNetwork) {
          store.showToast('Verbindung unterbrochen – es wird geprüft, ob der Kampf begonnen hat …');
          for (const wait of LOST_START_CHECKS_MS) {
            await sleep(wait);
            if (this.stopped) return;
            const found = await this.findCombat(true, enter);
            if (found === 'entered') { useWorld.getState().showToast(null); return; }
            if (found === 'none') {
              // Der Server hat geantwortet und kämpft nicht: keine allgemeine Netzmeldung, sondern was wirklich geschah.
              this.hooks.scene()?.setFrozen(false);
              useWorld.getState().showToast('Die Verbindung war kurz unterbrochen – der Kampf hat nicht begonnen. Versuche es noch einmal.');
              return;
            }
            if (found === 'failed') break;
          }
          if (this.combatUnknown) {
            this.hooks.scene()?.setFrozen(false);
            useWorld.getState().showToast('Keine Verbindung zum Spielserver. Sobald er wieder erreichbar ist, geht es in einen begonnenen Kampf zurück.');
            return;
          }
        }
        this.hooks.scene()?.setFrozen(false);
        this.handle(e);
      } finally {
        useWorld.getState().setBusy(false);
      }
    }).then(() => undefined);
  }

  /** Ob nach einer verlorenen Startantwort noch offen ist, ob der Server kämpft (bis zur nächsten Antwort). */
  private combatUnknown = false;
  get combatPending(): boolean {
    return this.combatUnknown;
  }

  /**
   * Läuft serverseitig ein Kampf? GET combat/state (rein lesend). Ja → Arena (bzw. Notausgang bei `invalid`).
   * 'none' = der Server antwortet: kein Kampf; 'failed' = Serverfehler (Antwort ohne Kampfstand);
   * 'unknown' = keine Verbindung (combatUnknown bleibt gesetzt).
   */
  private async findCombat(fresh: boolean, enter?: (view: CombatView) => void): Promise<'entered' | 'none' | 'failed' | 'unknown'> {
    try {
      const view = await combatApi.state();
      this.combatUnknown = false;
      if (!view.inCombat || !view.combatRef) return 'none';
      if (useCombat.getState().ui !== 'idle') return 'entered';
      if (view.invalid) { this.hooks.invalid?.(view.combatRef); return 'entered'; }
      if (fresh && enter) enter(view);
      else this.hooks.combat?.(view, fresh);
      return 'entered';
    } catch (e) {
      if (e instanceof ApiError && e.isNetwork) { this.combatUnknown = true; return 'unknown'; }
      this.combatUnknown = false;
      return 'failed';
    }
  }

  /**
   * Nach der Wiederverbindung bzw. wenn eine Weltanfrage 409 in_combat meldet: Kampf des Servers aufnehmen, falls einer
   * läuft. Nur außerhalb der Arena; in der Warteschlange hinter laufenden Anfragen.
   */
  checkCombat(): Promise<void> {
    return this.enqueue(async () => {
      if (useCombat.getState().ui !== 'idle') return;
      const found = await this.findCombat(false);
      if (found === 'entered') useWorld.getState().showToast(null);
    }).then(() => undefined);
  }

  /**
   * Nach dem Kampf: Weltzustand neu vom Server (Niederlage setzt die Figur auf den Spawn zurück, ein Sieg ändert
   * Gold/EP/Stufe; Flucht lässt sie stehen). Andere Karte → Kartenwechsel, sonst nur die Position übernehmen.
   */
  afterBattle(): Promise<void> {
    return this.enqueue(async () => {
      try {
        const state = await Api.worldState();
        const scene = this.hooks.scene();
        useWorld.getState().setState(state);
        if (!scene || scene.position().map !== state.position.map) await this.hooks.changeMap(state);
        else {
          // Rückkehr auf die Serverposition (Niederlage: sicherer Ort; Sieg/Flucht: Platz vor dem Gegner).
          scene.snap(state.position);
          // Nach einem Sieg erholt sich der Gegner (Abklingzeit laut Server).
          scene.setEnemyCooldowns(useWorld.getState().cooldowns.until);
        }
        // Ausstehende Belohnung (E1): mit der nächsten schreibenden Anfrage abholen (siehe claimPendingReward).
        if (state.rewardPending) await this.claimNow();
      } catch (e) {
        this.handle(e);
      }
    }).then(() => undefined);
  }

  /**
   * Ausstehende Siegbelohnung abholen (Entscheidung E1, Task 25): GET world/state meldet sie nur (rein lesend); die
   * Auszahlung geschieht serverseitig in der nächsten schreibenden Anfrage. Dafür reicht ein Abgleich ohne Wegpunkte
   * (POST world/sync mit leerem Pfad) – die Antwort trägt `rewardsGranted`, das api() an den Bildschirm meldet.
   */
  claimPendingReward(): Promise<void> {
    return this.enqueue(() => this.claimNow()).then(() => undefined);
  }

  private async claimNow(): Promise<void> {
    const scene = this.hooks.scene();
    if (!scene) return;
    // Erst gesammelte Wegpunkte, sonst ein leerer Abgleich an der aktuellen Position.
    const p = scene.position();
    const move = scene.takeMove() ?? { map: p.map, path: [], dir: p.dir };
    this.claiming = true;
    try {
      const res = await Api.worldSync(move);
      if (res.corrected) this.hooks.scene()?.snap(res.position);
      // Ausgezahlt: Stufe, Werte und Gold laut Server übernehmen (die Sync-Antwort trägt sie nicht).
      if ((res as { rewardsGranted?: unknown }).rewardsGranted) useWorld.getState().applyProgress(await Api.worldState());
    } catch (e) {
      this.handle(e);
    } finally {
      this.claiming = false;
    }
  }

  /** Läuft gerade die Abholung einer ausstehenden Belohnung (claimNow übernimmt den Fortschritt dann selbst)? */
  private claiming = false;
  get isClaiming(): boolean {
    return this.claiming;
  }

  /**
   * Nach der Auszahlung einer ausstehenden Belohnung (rewardsGranted in irgendeiner eigenen Antwort): Stufe, Werte und
   * Gold neu vom Server lesen (GET world/state, rein lesend) und in die Anzeige übernehmen – die Antworten selbst tragen
   * keinen vollständigen Fortschritt. Reiht sich hinter laufende Anfragen ein.
   */
  refreshProgress(): Promise<void> {
    return this.enqueue(async () => {
      try {
        useWorld.getState().applyProgress(await Api.worldState());
      } catch (e) {
        this.handle(e);
      }
    }).then(() => undefined);
  }

  /** Lesefenster schließen; die Figur darf wieder laufen. */
  closeReading(): void {
    useWorld.getState().closeReading();
    this.hooks.scene()?.setFrozen(false);
  }

  choose(dialogue: DialogueNode, choice: number): Promise<void> {
    return this.enqueue(async () => {
      useWorld.getState().setBusy(true);
      try {
        const res = await Api.worldChoose(dialogue.npc, dialogue.node, choice);
        const store = useWorld.getState();
        store.setProgress(res.flags, res.tutorial);
        store.setDialogue(res.dialogue);
        if (!res.dialogue) this.hooks.scene()?.setFrozen(false);
      } catch (e) {
        useWorld.getState().setDialogue(null);
        this.hooks.scene()?.setFrozen(false);
        this.handle(e);
      } finally {
        useWorld.getState().setBusy(false);
      }
    }).then(() => undefined);
  }

  /** Gespräch ohne Antwort schließen (der Server verwirft den Zustand beim nächsten Ansprechen). */
  closeDialogue(): void {
    useWorld.getState().setDialogue(null);
    this.hooks.scene()?.setFrozen(false);
  }

  private handle(e: unknown): void {
    const store = useWorld.getState();
    if (!(e instanceof ApiError)) {
      store.showToast('Etwas ist schiefgelaufen. Bitte versuche es erneut.');
      return;
    }
    if (e.status === 401) { this.hooks.lost('session'); return; }
    if (e.code === 'no_character') { this.hooks.lost('character'); return; }
    // Der Server kämpft, die Welt weiß es nicht (z. B. verlorene Startantwort): zurück in den Kampf statt Meldung.
    if (e.code === 'in_combat' && useCombat.getState().ui === 'idle') { void this.checkCombat(); return; }
    const pos = (e.details as { position?: WorldPosition }).position;
    if (e.code === 'wrong_map') {
      // Client und Server sind auseinander: vollständigen Zustand neu laden.
      void Api.worldState().then((s) => { store.setState(s); return this.hooks.changeMap(s); }).catch(() => undefined);
      return;
    }
    if (pos && pos.map === this.hooks.scene()?.position().map) this.hooks.scene()?.snap(pos);
    if (e.isNetwork) {
      store.showToast('Verbindung unterbrochen – deine letzten Schritte werden erneut abgeglichen.');
      return;
    }
    store.showToast(e.message);
  }
}
