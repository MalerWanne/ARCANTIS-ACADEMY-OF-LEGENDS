// Meldet Ladefehler an das Fehlerprotokoll des Servers (POST /api/v1/client-errors, 204). Datensparsam: nur
// Fehlerart, Asset-Schlüssel, Viewport, Grafikprofil, Build-Version und eine kurze Meldung – das Konto ergibt
// sich serverseitig aus der Sitzung. Melden darf das Spiel nie blockieren oder abstürzen lassen.
import { currentGraphics } from '../state/settings';
import { csrfToken } from './api';

export type ClientErrorKind = 'timeout' | 'http' | 'decode' | 'scene';

export interface ClientErrorReport {
  kind: ClientErrorKind;
  asset: string;
  message: string;
}

export const BUILD_VERSION: string = typeof __ARCANTIS_BUILD__ === 'string' ? __ARCANTIS_BUILD__ : 'dev';

/** Höchstens so viele Meldungen je Seitenaufruf (der Server begrenzt zusätzlich auf 30/h je Konto). */
const MAX_PER_PAGE = 10;
const sent = new Set<string>();

export function viewportText(): string {
  return `${Math.round(window.innerWidth)}x${Math.round(window.innerHeight)}`;
}

/** Sendet eine Meldung; gleiche Art + Asset nur einmal je Seitenaufruf. Fehler beim Senden werden verschluckt. */
export async function reportClientError(report: ClientErrorReport): Promise<void> {
  const key = `${report.kind}:${report.asset}`;
  if (sent.has(key) || sent.size >= MAX_PER_PAGE) return;
  sent.add(key);
  try {
    const token = await csrfToken();
    await fetch('/api/v1/client-errors', {
      method: 'POST',
      credentials: 'same-origin',
      keepalive: true,
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': token },
      body: JSON.stringify({
        kind: report.kind,
        asset: report.asset.slice(0, 128),
        viewport: viewportText(),
        // Tatsächlich geltendes Profil (low/high/ultra), nicht die Einstellung 'auto'.
        profile: currentGraphics().profile,
        build: BUILD_VERSION,
        message: report.message.slice(0, 255),
      }),
    });
  } catch {
    // Protokoll ist Nebensache: offline oder abgelehnt → nichts weiter tun.
  }
}
