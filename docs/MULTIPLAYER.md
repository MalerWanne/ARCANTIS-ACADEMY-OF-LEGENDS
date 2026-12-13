# Multiplayer-Konzept

> Status: Planungsdokument – Stand M1. **Nichts davon ist implementiert** außer der Backoff-Funktion in `client/src/net/reconnect.ts`. Umsetzung geplant für **M6 „Together We Rise“** (Teile ab M3 parallel möglich).

## Implementiert (M1)

- `client/src/net/reconnect.ts` – `backoffDelay(attempt, baseMs = 1000, maxMs = 30000)`: exponentielles Backoff (1 s, 2 s, 4 s … max. 30 s) mit bis zu 20 % Jitter nach unten. Getestet in `reconnect.test.ts`.
- Verwendung heute: das Verbindungsbanner in `client/src/app/App.tsx` versucht nach einem Netzfehler mit diesem Backoff erneut `GET /api/v1/status` und zeigt einen Countdown.
- `client/src/net/api.ts` meldet über `onConnectionChange()` den Online-/Offline-Zustand.
- Der Online-Zähler in `GET /api/v1/status` (`onlineAccounts`) basiert auf `account_sessions.last_seen_at` (letzte 300 s). Das ist **keine** Presence-Funktion im Spiel.

Es gibt weder Instanzen noch Positionen, Sync-Endpunkt, Chat oder Gruppen.

## Rahmenbedingungen

Produktion läuft auf Hetzner-Webhosting: nur PHP-Requests, MariaDB/MySQL, Cron. Keine WebSockets, kein Node, kein Redis. Der kritische Engpass ist die Zahl **gleichzeitiger PHP-Prozesse** des Tarifs. Das Konzept minimiert deshalb die Requests pro Spieler und die Serverzeit pro Request.

## Geplant (M6)

### Instanzen
- Öffentliche Gebiete (z. B. Akademieplatz) werden in Instanzen à **max. 24 Spieler** (konfigurierbar) aufgeteilt.
- Automatische Zuweisung mit Priorität für Freunde und Gruppenmitglieder.
- Kampf-Arenen und Dungeons sind eigene, private Instanzen.

### Ein Sync-Endpunkt
`POST /api/v1/sync` bündelt alles Hochfrequente in **einem** Request:

- **Anfrage:** eigene Bewegungs-Wegpunkte (gebündelt, höchstens 1×/s), `since` (letzter bekannter Stand).
- **Antwort:** sichtbare Spieler-Deltas seit `since`, Chatnachrichten, Benachrichtigungen, Gruppeneinladungen, Event-Änderungen, Serverzeit.
- Kompakte Kurzschlüssel nur bei diesem Hochfrequenz-Endpunkt (und `combat/poll`).
- Presence = `last_seen` aus dem Sync, keine separaten Heartbeats.

### Adaptives Polling

| Situation | Intervall |
|---|---|
| Andere Spieler in Sichtweite oder Gruppe aktiv | 1,5 s |
| Allein im Gebiet | 4 s |
| Inaktiv (keine Eingabe) | 10 s |
| Tab verborgen (`visibilitychange: hidden`) | pausiert |
| Fehler | exponentieller Backoff, max. 30 s (`backoffDelay`) |
| Kampf, während auf Rundenauflösung gewartet wird | 1 s (nur dann) |

### Client-Interpolation
- Darstellung 100–200 ms hinter der Serverzeit.
- Wegpunkte werden linear interpoliert; Lücken per Dead-Reckoning überbrückt.
- Eigene Figur bewegt sich sofort (Vorhersage) und wird bei Serverkorrektur sanft zurückgeführt.
- Eine Transport-Abstraktion (`net/transport.ts`, geplant) erlaubt später einen WebSocket-Relay auf einem VPS, der dieselben versionierten Delta-Events pusht – ohne Änderung am Domain-Code.

### Bewegungsvalidierung (serverseitig)
- Distanz/Zeit gegen Maximalgeschwindigkeit plus Toleranz.
- Kollisionsraster der Karte (vorberechnet pro Map, gecacht).
- Portal-/Kartenübergänge nur an definierten Portalen.
- Verstöße → Positionskorrektur + Eintrag in `anti_cheat_events` (Meldung, keine automatische Sperre; siehe `ANTI_CHEAT.md`).

### Last-Schutz
- Positionen in schlanker InnoDB-Tabelle `character_positions` mit Index `(instance_id, updated_at)`.
- Kartenmetadaten und Content aus APCu bzw. Dateicache (Cache-Schicht ist noch nicht gebaut).
- Keine Abfrage pro Frame; Chat mit Paginierung und Retention (30 Tage).
- Zielwert: **< 30 ms Serverzeit pro Sync** (messbar über den bereits vorhandenen Header `Server-Timing`).

### Kapazität
Eine Spielerzahl wird **nicht versprochen**. Sie muss gemessen werden:
1. Lasttest-Skript mit N simulierten Spielern (Sync + Kampf) lokal gegen Apache + PHP-FPM + MariaDB – Ergebnisse gekennzeichnet als „lokale Messung, nicht Hetzner“.
2. Messung auf einer Hetzner-Staging-Subdomain mit dem echten Tarif (gleichzeitige PHP-Prozesse, `max_execution_time`, DB-Latenz).
3. Erst danach werden Instanzgröße und Polling-Intervalle final festgelegt.

## Offene Fragen
- Konkretes Prozesslimit des gewählten Hetzner-Tarifs.
- Ob APCu verfügbar ist (`php backend/bin/arcantis doctor` zeigt es an).
- Ob ein späterer WebSocket-Relay (VPS) wirtschaftlich nötig wird.
