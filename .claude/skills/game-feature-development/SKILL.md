---
name: game-feature-development
description: Führt ein neues Spielfeature (z. B. Quest-Schritt, Inventarfunktion, Kampfmechanik, Sozialfunktion) von der Planung über serverautoritative Umsetzung in PHP, Client-Darstellung in React/Phaser, Tests und ehrliche Statuspflege bis zur Übergabe. Wird ausgelöst, wenn ein Gameplay-Feature gebaut oder erweitert werden soll, das Server und Client betrifft.
---

# Spielfeature entwickeln (ARCANTIS)

Grundsatz: **Der Server entscheidet, der Client stellt dar.** Jede Regel existiert genau einmal – in PHP.

## 1. Einordnen
1. Meilenstein und Abhängigkeiten im Plan prüfen (M0 … M11). Gehört das Feature in den aktuellen Meilenstein?
2. Betroffene Domänen bestimmen: `backend/src/Domain/<Bereich>` (vorhanden: Account, Character, Content, Security, System).
3. Klären, welche Daten neu sind: Tabelle (→ Skill `db-migration-review`), Stammdaten in `shared/data/`, Inhalte in `content/` (→ Skill `content-validation`).
4. Ränge/Rechte: Braucht das Feature Staff-Funktionen? Dann eine **Berechtigung** in `shared/data/permissions.json` ergänzen – niemals einen Rang. Es bleibt bei genau sechs Rängen: Game Master, Game Assistent, Helper, BETA TESTER, Premium, Spieler.

## 2. Serverseitige Spezifikation schreiben (vor dem Code)
Für jede Aktion festhalten:
- Endpunkt `METHODE /api/v1/...`, Request-Felder, Response-Felder.
- Validierung jedes Feldes (Typ, Bereich, Besitz über Session-Account).
- Benötigte Berechtigung (`Authorizer`), CSRF, Rate-Limit-Klasse, `Idempotency-Key`.
- Transaktionsgrenze, Sperren (`FOR UPDATE`, Reihenfolge aufsteigend nach `character_id`), Unique-Constraints gegen Doppelbelohnung.
- Was passiert bei Wiederholung, Parallelität, Timeout, Reconnect?
- Last: Queries pro Request, Polling-Auswirkung (kein neuer Dauer-Poll ohne Not; bevorzugt in `/api/v1/sync` integrieren).

## 3. Tests zuerst (TDD)
- PHP-Unit-Test in `backend/tests/Unit/` für Regeln/Formeln.
- Integrationstest in `backend/tests/Integration/` (Basis `DbTestCase`) für DB-Verhalten, inkl. Negativfälle: fremde ID, doppelte Anfrage, falsche Version, fehlende Berechtigung.
- Client-Logik als Vitest neben dem Code (`client/src/**/<name>.test.ts`).

## 4. Implementieren
1. Backend: Domain-Service → dünner Controller (`backend/src/Http/Controller/`) → Route registrieren (Muster aus bestehenden Controllern übernehmen). Nur Prepared Statements über `Infra/Database`.
2. Migration falls nötig (`database/migrations/NNNN_name.up.sql` + `.down.sql`), dann `php backend/bin/arcantis migrate`.
3. Client: API-Aufruf in `client/src/net/`, Darstellungszustand in `client/src/state/` (Zustand), UI in `client/src/app/` bzw. `client/src/ui/`, Weltdarstellung in `client/src/game/` (Phaser, noch leer).
4. Der Client zeigt Ergebnisse des Servers an; optimistische Anzeige wird bei Serverantwort korrigiert.

## 5. Prüfen
```bash
npm run typecheck
npm run lint
npm test
cd backend && php tools/phpunit.phar -c phpunit.xml
cd backend && php tools/phpstan.phar analyse -c phpstan.neon
```
Visuell (Dev-Server `npm run dev` + `npm run dev:api`):
```bash
node tools/screenshot.mjs http://127.0.0.1:5173/ screenshots/feature-844.png 844 390
node tools/screenshot.mjs http://127.0.0.1:5173/ screenshots/feature-1920.png 1920 1080
```
Screenshots ansehen. Bei Journey-relevanten Änderungen `npm run e2e` (Playwright, `--trace off`).

## 6. Review
- Skill `security-audit` auf die neuen Endpunkte anwenden (oder Agent `security-anticheat`).
- Bei Kampf-/Wertänderungen Skill `combat-simulation-testing`.

## 7. Status ehrlich dokumentieren
`docs/PROGRESS.md` pflegen. Status je Feature: Geplant / In Entwicklung / Implementiert / Getestet / Produktiv / Bekannte Probleme.
- „Getestet“ nur, wenn die Tests in diesem Lauf grün waren.
- Mobile-Prüfungen als „simuliert (Playwright)“ kennzeichnen.
- Übersprungene Prüfungen (z. B. Integration ohne MariaDB) ausdrücklich nennen.

## Abschluss-Checkliste
- [ ] Keine Regel/Berechnung im Client, kein Vertrauen in Clientwerte
- [ ] Endpunkt mit AuthZ, CSRF, Rate-Limit, Idempotenz, Besitzprüfung
- [ ] Keine neuen Ränge; neue Rechte granular und dokumentiert
- [ ] Keine Secrets, keine echten Hostdaten
- [ ] Hetzner-tauglich: kein Daemon, kein WebSocket, Cron höchstens als Fallback
- [ ] Alle Prüfbefehle grün oder begründet nicht ausgeführt
- [ ] PROGRESS-Eintrag ehrlich
