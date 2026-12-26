// Typisierter Ereigniskanal zwischen React-HUD und Phaser-Szene.
import type { Dir } from './iso';
import type { ArenaKey } from '../battle/arenas';
import type { CombatView } from '../battle/types';

/** Nächster Durchgang in Reichweite (Mitte der Fläche in Kacheln); barrier = versperrter Bereich ohne Zielkarte. */
export interface NearPortal { name: string; label: string; barrier: boolean; x: number; y: number }

export interface NpcPosition { key: string; x: number; y: number }

/** Entdeckung in Reichweite (content/discoveries.json); found = laut Serverflags schon gefunden. */
export interface NearDiscovery { key: string; title: string; kind: 'book' | 'inscription' | 'crystal' | 'viewpoint' | 'secret'; x: number; y: number; found: boolean }

/** Gegner-Startpunkt in Reichweite (in M2 nur Übungspuppen der Arena); label = Anzeigename. */
export interface NearEnemy { name: string; enemyKey: string; label: string; x: number; y: number }

/**
 * Server hat den Kampf begonnen (POST combat/start bzw. laufender Kampf nach Neuladen): Übergang in die Arena.
 * resume = Wiedereinstieg ohne Kamerafahrt (nur Blende), bereits erlebte Ereignisse werden nicht erneut abgespielt.
 */
export interface BattleEnter {
  view: CombatView;
  arena: ArenaKey;
  resume?: boolean;
  /** Arena konnte nicht starten (Spiel noch nicht bereit/abgebaut): der Bildschirm darf nicht eingefroren bleiben. */
  onFail?: () => void;
}

export interface BusEvents {
  /** Szene → HUD */
  nearNpc: { key: string; name: string } | null;
  /** Nächster Durchgang in Reichweite (Mitte der Fläche in Kacheln). */
  nearPortal: NearPortal | null;
  /** Nächste Entdeckung in Reichweite (Lesen/Untersuchen). */
  nearDiscovery: NearDiscovery | null;
  /** Nächster Gegner-Startpunkt in Reichweite (Interaktion „Herausfordern“). */
  nearEnemy: NearEnemy | null;
  /** Zoomstufe geändert (Mausrad, Zwei-Finger-Geste oder Knöpfe). */
  zoomChanged: number;
  arrivedAtNpc: string;
  enteredPortal: string;
  playerMoved: { x: number; y: number; dir: Dir };
  /** Aktuelle (kosmetische) NPC-Positionen der Karte, gedrosselt (~150 ms) und nur bei Bewegung. */
  npcsMoved: NpcPosition[];
  sceneReady: string;
  /** HUD → Szene */
  joystick: { x: number; y: number };
  interact: undefined;
  snap: { x: number; y: number; dir?: string };
  stepBack: undefined;
  freeze: boolean;
  walkTo: { x: number; y: number; npc?: string };
  /** Herausforderung abgeschickt: Figur wendet sich dem Gegner zu, die Welt hält an, bis der Server antwortet. */
  challenge: NearEnemy;
  /** Bildschirm → Spiel: Übergang Welt → Arena (BattleScene). */
  battleEnter: BattleEnter;
  /** Bildschirm → Spiel: Arena schließen, die Welt läuft weiter. */
  battleLeave: undefined;
}

type Handler<T> = (payload: T) => void;

class Bus {
  private handlers = new Map<keyof BusEvents, Set<Handler<never>>>();
  on<K extends keyof BusEvents>(event: K, fn: Handler<BusEvents[K]>): () => void {
    let set = this.handlers.get(event);
    if (!set) this.handlers.set(event, (set = new Set()));
    set.add(fn as Handler<never>);
    return () => set.delete(fn as Handler<never>);
  }
  emit<K extends keyof BusEvents>(event: K, ...payload: BusEvents[K] extends undefined ? [] : [BusEvents[K]]): void {
    this.handlers.get(event)?.forEach((fn) => (fn as Handler<unknown>)(payload[0]));
  }
  clear(): void {
    this.handlers.clear();
  }
}

export const bus = new Bus();
