// Typisierter API-Client. Der Server ist die einzige Wahrheit; der Client zeigt nur an.

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
  get fieldErrors(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(this.details)) if (typeof v === 'string') out[k] = v;
    return out;
  }
  get isNetwork(): boolean {
    return this.status === 0;
  }
}

function readCookie(name: string): string {
  const match = document.cookie.split('; ').find((c) => c.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : '';
}

let csrfReady: Promise<void> | null = null;

async function ensureCsrf(): Promise<void> {
  if (readCookie('arc_csrf').length >= 32) return;
  csrfReady ??= fetch('/api/v1/auth/csrf', { credentials: 'same-origin' }).then(() => undefined).finally(() => { csrfReady = null; });
  await csrfReady;
}

/** CSRF-Token für eigene Anfragen außerhalb von api() (z. B. Fehlerprotokoll mit leerer 204-Antwort). */
export async function csrfToken(): Promise<string> {
  await ensureCsrf();
  return readCookie('arc_csrf');
}

export interface ConnectionListener { (online: boolean): void }
const listeners = new Set<ConnectionListener>();
export function onConnectionChange(fn: ConnectionListener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function notify(online: boolean) {
  listeners.forEach((fn) => fn(online));
}

/**
 * Ausstehende Siegbelohnung (Entscheidung E1, M3-C Task 25): Der Server zahlt sie mit der nächsten eigenen schreibenden
 * Anfrage aus und hängt sie als `rewardsGranted` an genau diese Antwort (Welt: oberste Ebene; Kampf: in der Sicht bzw.
 * bei einer Ablehnung in `details.state`). api() reicht jede solche Meldung an die Zuhörer weiter, damit der Bildschirm
 * sie unabhängig vom Endpunkt zeigt. Der Client erfindet nichts: angezeigt wird nur, was in der Antwort steht.
 */
export type GrantListener = (granted: Record<string, unknown>) => void;
const grantListeners = new Set<GrantListener>();
export function onRewardsGranted(fn: GrantListener): () => void {
  grantListeners.add(fn);
  return () => grantListeners.delete(fn);
}
function grantedIn(v: unknown): Record<string, unknown> | null {
  if (!v || typeof v !== 'object') return null;
  const g = (v as { rewardsGranted?: unknown }).rewardsGranted;
  return g && typeof g === 'object' && !Array.isArray(g) ? (g as Record<string, unknown>) : null;
}
function announceGrant(data: unknown, details?: Record<string, unknown>): void {
  const g = grantedIn(data) ?? grantedIn(details?.state);
  if (g) grantListeners.forEach((fn) => { try { fn(g); } catch { /* Anzeige blockiert nie die Anfrage */ } });
}

export async function api<T>(method: 'GET' | 'POST', path: string, body?: unknown, timeoutMs = 12000, extraHeaders: Record<string, string> = {}): Promise<T> {
  if (method !== 'GET') await ensureCsrf();
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method,
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        ...extraHeaders,
        ...(method !== 'GET' ? { 'Content-Type': 'application/json', 'X-CSRF-Token': readCookie('arc_csrf') } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl.signal,
    });
  } catch {
    notify(false);
    throw new ApiError(0, 'network', 'Keine Verbindung zum Spielserver. Bitte prüfe deine Internetverbindung.');
  } finally {
    window.clearTimeout(timer);
  }
  notify(true);
  let payload: { ok: boolean; data?: T; error?: { code: string; message: string; details?: Record<string, unknown> } };
  try {
    payload = await res.json();
  } catch {
    throw new ApiError(res.status, 'bad_response', 'Der Spielserver hat unerwartet geantwortet.');
  }
  if (!res.ok || !payload.ok) {
    const e = payload.error ?? { code: 'unknown', message: 'Unbekannter Fehler.' };
    announceGrant(undefined, e.details);
    throw new ApiError(res.status, e.code, e.message, e.details ?? {});
  }
  announceGrant(payload.data);
  return payload.data as T;
}

/* ---------- Typen der Endpunkte ---------- */

export interface AccountRank { key: string; name: string; primary: string; secondary: string; symbol: string }
export interface Account {
  id: number;
  email: string;
  rank: AccountRank;
  chatSafety: 'strict' | 'standard';
  premiumUntil: string | null;
  lastCharacterId: number | null;
  has2fa: boolean;
  permissions: string[];
}
export interface Character {
  id: number;
  name: string;
  school: string;
  level: number;
  xp: number;
  appearance: Record<string, string>;
  mapKey: string;
  createdAt: string;
  lastPlayedAt: string | null;
}
export interface ServerStatus {
  version: string;
  serverTime: string;
  maintenance: boolean;
  maintenanceMessage: string | null;
  registrationOpen: boolean;
  onlineAccounts: number;
  database: string;
}
export interface NewsItem { id: number; kind: 'news' | 'event' | 'maintenance' | 'patch'; title: string; body: string; publishedAt: string }

export interface WorldPosition { map: string; x: number; y: number; dir: string }
export interface TutorialState { current: string | null; done: string[] }
export interface CharacterStats { hp: number; hpMax: number; mana: number; manaMax: number; xp: number; xpLevelStart: number; xpNext: number }
export interface WorldState {
  character: { id: number; name: string; school: string; level: number; appearance: Record<string, string> };
  map: { key: string; name: string };
  position: WorldPosition;
  flags: string[];
  tutorial: TutorialState;
  stats: CharacterStats;
  gold: number;
  /** Gefundene Entdeckungen dieser Figur und Gesamtzahl (keine Belohnung, Grundlage für spätere Erfolge). */
  discoveries: { found: number; total: number };
  /** Kampfzustand (Vorbereitung M3, nur lesend); in M2 gibt es dafür noch keine Oberfläche. */
  combat?: { status: 'idle' | 'in_combat' };
  /** Ausstehende Siegbelohnung (E1); ausgezahlt wird mit der nächsten schreibenden Anfrage (Task 25). */
  rewardPending?: boolean;
  /** Laufende Abklingzeiten der Gegner dieser Karte: Spawnname → Sekunden (Task 25). */
  spawnCooldowns?: Record<string, number>;
  serverTime: number;
}
export interface Discovery { key: string; title: string; text: string; kind: 'book' | 'inscription' | 'crystal' | 'viewpoint' | 'secret' }
export interface DiscoverResult { discovery: Discovery; firstTime: boolean; count: number }
export interface DialogueNode { npc: string; speaker: string; title: string; node: string; text: string; choices: { id: number; text: string; ends: boolean }[] }
export interface MovePayload { map: string; path: [number, number][]; dir: string }

export const Api = {
  status: () => api<ServerStatus>('GET', '/status'),
  news: () => api<{ items: NewsItem[] }>('GET', '/news'),
  me: () => api<{ account: Account }>('GET', '/auth/me'),
  login: (email: string, password: string, totp?: string) => api<{ account: Account }>('POST', '/auth/login', totp ? { email, password, totp } : { email, password }),
  register: (email: string, password: string, acceptTerms: boolean) => api<{ account: Account }>('POST', '/auth/register', { email, password, acceptTerms }),
  logout: () => api<{ loggedOut: boolean }>('POST', '/auth/logout'),
  characters: () => api<{ characters: Character[]; slots: number; lastCharacterId: number | null }>('GET', '/characters'),
  createCharacter: (name: string, school: string, appearance: Record<string, string>) => api<{ character: Character }>('POST', '/characters', { name, school, appearance }),
  selectCharacter: (id: number) => api<{ selected: number }>('POST', `/characters/${id}/select`),
  deleteCharacter: (id: number, confirmName: string) => api<{ deleted: number }>('POST', `/characters/${id}/delete`, { confirmName }),
  worldState: () => api<WorldState>('GET', '/world/state'),
  worldSync: (move: MovePayload) => api<{ position: WorldPosition; corrected: boolean }>('POST', '/world/sync', move),
  worldPortal: (portal: string, move?: MovePayload) => api<WorldState>('POST', '/world/portal', { portal, ...move }),
  worldTalk: (npc: string, move?: MovePayload) => api<{ dialogue: DialogueNode; position: WorldPosition }>('POST', '/world/talk', { npc, ...move }),
  worldChoose: (npc: string, node: string, choice: number) =>
    api<{ dialogue: DialogueNode | null; flags: string[]; tutorial: TutorialState }>('POST', '/world/choose', { npc, node, choice }),
  worldDiscover: (key: string, move?: MovePayload) => api<DiscoverResult>('POST', '/world/discover', { key, ...move }),
  prologComplete: () => api<{ flags: string[] }>('POST', '/world/prolog-complete'),
  arrivalComplete: () => api<{ flags: string[] }>('POST', '/world/arrival-complete'),
};
