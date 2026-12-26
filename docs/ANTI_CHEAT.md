# Anti-Cheat und Bedrohungsmodell

> Status: Grundfassung – Stand M1. Das STRIDE-Modell deckt implementierte und geplante Bereiche ab; jede Zeile ist als **Implementiert (M1)** oder **Geplant (Mx)** markiert.

## Leitprinzip

Der Client ist öffentlich und vollständig manipulierbar (Repository öffentlich, Browser-DevTools). Darum gilt: **Der Server entscheidet alles.** Der Client sendet nur Absichten; Werte, Ergebnisse, Belohnungen und Positionen berechnet und prüft ausschließlich der Server. Kenntnis des Clientcodes verschafft dadurch keinen Vorteil.

## Implementiert (M1)

- Whitelist-Validierung von Schule und Erscheinung beim Charakteranlegen; manipulierte Werte (z. B. `hair: "<script>"`) → `400 validation` (E2E-Test).
- Besitzprüfung bei Charakterauswahl/-löschung (IDOR) über die Session.
- Slotlimit serverseitig, transaktional gesperrt; Premium-Bonus aus Serverdaten.
- Rate-Limits für Registrierung, Login, Charaktererstellung.
- `security_events` für `login_failed` und `totp_failed`.
- Audit-Log für administrative Aktionen.

## Implementiert (M2) – Bewegung und Welt

- **Bewegungsuhr:** je Charakter `move_clock`. Ein Sync darf höchstens `min(jetzt − Uhr, 2,5 s) × 4,725 Kacheln/s` zurücklegen; die Uhr rückt um die verbrauchte Zeit vor. Langes Stehen spart also höchstens 2,5 s an (11,8 Kacheln) – Teleport-Sprünge durch „Aufsparen“ sind ausgeschlossen (`WorldApiTest::testMovementBudgetCannotBeBanked`).
- **Kollision:** jeder Abschnitt wird alle 0,25 Kacheln gegen das Raster der Karte geprüft; Wände und Wasser sind nicht passierbar (`testWallsCannotBeCrossed`).
- **Korrektur statt Vertrauen:** bei einem Verstoß bleibt die Figur am letzten gültigen Punkt; Meldung in `anti_cheat_events` (`move_speed` mit Budget/Versuch, `move_blocked` mit Ort). **Keine automatische Sperre.** Auswertung durch das Team folgt mit M7.
- **Portale:** Entfernung ≤ 1,0 Kachel und nötiges Flag (z. B. Ausgang erst nach dem Gespräch mit Liora); sonst `portal_far` / `portal_locked`. Versperrte Bereiche (Barriere-Portale) haben keine Zielkarte und sind deshalb auch mit gesetztem Flag unbetretbar; Portalnamen anderer Karten → 404, Bewegung „auf“ einer fremden Karte → `409 wrong_map` (`WorldApiTest::testLockedAreasCannotBeEnteredByManipulation`).
- **Dialoge:** NPC muss auf derselben Karte und in Reichweite sein; der Server speichert den aktuellen Knoten, sodass Antworten nicht übersprungen oder bedingte Antworten nicht erzwungen werden können. NPC-Schlüssel werden nur gegen bekannte NPCs aufgelöst, nie als Dateipfad.
- **E2E-Nachweis:** `e2e/world.spec.ts` sendet einen Teleport-Pfad, einen Weg durch eine Wand und ein Portal aus der Ferne direkt an die API.

Kampf, Wirtschaft und Handel existieren noch nicht – entsprechende Schutzmaßnahmen sind geplant.

## Implementiert (M3-A) – Kampffundament

- **Gleichzeitiger Kampfbeginn und Bewegung/Portal:** genau ein Ausgang (Kampf mit unveränderter Rückkehrposition **oder** Bewegung ohne Kampf, nie beides). `ConcurrencyTest` startet echte Prozesse mit eigener Datenbankverbindung (Kampfbeginn gegen Portal, Sync, Entdecken, zweiten Kampfbeginn, Zustandsabfrage, Kampfende gegen Kampfende; je 20 Wiederholungen, 0 Deadlocks, 0 verspätete Worker; Lauf der Suite ≈ 27 s). Bekannte Grenze: die Erkennung einer fehlenden Sperre liegt je Lauf bei etwa zwei Dritteln (Gegenprobe im Portalpfad schlug in der 10. Wiederholung fehl) – siehe `KNOWN_ISSUES.md`.
- **Wiederholte Anfrage nach Netzabbruch:** gleicher Schlüssel und Inhalt → identische gespeicherte Antwort, kein zweiter Kampf (4 parallele Aufrufe → 4× identisch, 1 Sitzung).
- **Manipulierter `spawnKey`:** `unknown_spawn` (404) bei fremder Karte, Spawn ohne Zone, Leerstring oder überlangem Wert; Abstand, Stufe und Flag werden serverseitig gegen die Kartendaten geprüft. Diese Ablehnungen erzeugen derzeit **keine** `anti_cheat_events`-Meldung (kein Aufrufer ohne Endpunkt).
- **Festhängender Kampf:** `combat:release` (nur CLI auf dem Server, mit Audit).

## Implementiert (M3-B) – Kampf

Nur Meldungen in `anti_cheat_events`, **nie** automatische Sperren; die Antwort an den Spieler bleibt der normale Status. Die Meldung wird auch bei einer abgelehnten Aktion geschrieben (der 4xx-Status kommt als Ergebnis aus `IdempotencyStore::once`, damit der Eintrag nicht zurückgerollt wird).

| Art (`kind`) | Auslöser | Besonderheit |
|---|---|---|
| `combat_card_not_in_hand` | `action`/`exchange` nennt eine Karte, die nicht auf der Hand ist | Antwort `400 invalid_card` |
| `combat_version_skew` | `expectedVersion` oder `round` liegt um **≥ 2 voraus** (Ruling 31) | **Zurückliegen wird nie gemeldet** (zweiter Tab, verpasste Antwort); Abweichung um genau 1 ebenfalls nicht; Wiederholungen derselben Anfrage ohne Doppelmeldung |
| `combat_fast_actions` | Reaktionszeit < 150 ms in **3 Runden in Folge** | Bot-Verdacht, nur Meldung |
| `combat_invalid` | beschädigter Kampfzustand beim Laden oder in der Recovery (Ruling 23); seit der Abschlussreview-Welle auch jede unerwartete Ausnahme aus Nachholen/Engine – dann mit `engineError` (Klasse, Meldung, Fundstelle bzw. `RuleViolation: event_budget`/`unknown_event_type`): **Programm-/Engine-Fehler, kein Betrugsverdacht**; seit M3-C auch Fehler beim Speichern/Kampfende/Aufbau der Antwort, die aus dem Zustand stammen (`stage: "save"`, Sitzung zusätzlich `engine_error = 1`), und der Notausgang `POST combat/abandon` (`via: "abandon"`, kein Betrugsverdacht; Audit `combat.abandon`) | Sitzung → `aborted` ohne Belohnung, `409 not_in_combat`; **nicht** bei `character_deleted` (Ruling 34) |

Weitere Kampfsicherungen: Werte nur aus Serverinhalten, Zufall nur aus dem geheimen Seed, Belohnung genau einmal (`combat_rewards` UNIQUE, Goldjournal `ref` UNIQUE), Ratenbegrenzung 180/min schreibend und 240/min lesend je Konto, `X-Arcantis-Test-Seed` nur in Test/Entwicklung oder mit `combat.allowTestSeed`. Die Meldungen sind weiter nirgends sichtbar (Teamoberfläche M7, KNOWN_ISSUES Nr. 22). Die Schwellen (150 ms, 3 Runden) sind ungeprüfte Annahmen ohne echte Spielerdaten.

## STRIDE-Bedrohungsmodell

| Kategorie | Bereich | Bedrohung | Gegenmaßnahme | Status |
|---|---|---|---|---|
| **S**poofing | Auth | Passwort-Raten, Credential Stuffing | Argon2id, Limits 20/15 min je IP und 8/15 min je E-Mail, neutrale Fehler | Implementiert |
| Spoofing | Auth | Session-Diebstahl | `HttpOnly`/`Secure`/`SameSite=Lax`-Cookie mit `__Host-`-Präfix, nur HMAC in DB, CSP ohne Inline-Skripte | Implementiert |
| Spoofing | Auth | Übernahme eines Betreiberaccounts | TOTP-Pflicht für Accounts mit Geheimnis, Einmalcodes | Implementiert (nur Betreiber per Installer); 2FA-Pflicht für Staff geplant M7 |
| Spoofing | Admin | Handeln im Namen eines Staff-Mitglieds per CSRF | Double-Submit-Token, `Sec-Fetch-Site`/`Origin`-Prüfung | Implementiert |
| **T**ampering | Charakter-API | Manipulierte Schule/Erscheinung/Namen | Serverseitige Whitelist und Regex | Implementiert |
| Tampering | Charakter-API | Fremde Charakter-IDs | Besitzprüfung, `404` | Implementiert |
| Tampering | Kampf | Gefälschte Schadenswerte, Karten, Ziele | Kampf-Engine nur in PHP; Client sendet nur `cardInstanceId`/`targetId`; Prüfung von Runde und `stateVersion` | Geplant M3 |
| Tampering | Bewegung | Speedhack, Teleport, Wanddurchgang | Distanz/Zeit-Prüfung, Kollisionsraster, Portalprüfung, Positionskorrektur | Geplant M6 |
| Tampering | Wirtschaft | Dupes durch parallele Requests, Replay | Transaktionen, Zeilensperren, Unique-Constraints (`combat_rewards`), `Idempotency-Key`, Item-Bewegung nur per `location`-Update | Sperrreihenfolge und Idempotenzspeicher seit M3-A (ohne Endpunkt); Belohnungen M3-B, Wirtschaft M4/M9 geplant |
| **R**epudiation | Admin | Staff bestreitet Eingriff | Append-only `admin_audit_logs` mit Pflichtbegründung | Implementiert (für `OperatorGuard` + CLI) |
| Repudiation | Wirtschaft | Spieler bestreitet Transaktion | Währungsjournal `currency_transactions` | Geplant M4 |
| **I**nformation disclosure | Auth | Account-Enumeration | Neutrale Fehler bei Login und Registrierung, Timing-Ausgleich, 2FA-Status erst nach korrektem Passwort | Implementiert |
| Information disclosure | Allgemein | Stacktraces, Konfiguration | Fehler nur mit Referenz, Log außerhalb DocumentRoot, `config.php` 0600 und außerhalb DocumentRoot | Implementiert |
| Information disclosure | Admin | Staff sieht E-Mail/IP ohne Bedarf | `privacy.view_pii` (kritisch), IPs nur als HMAC | Recht implementiert, Nutzung geplant M7 |
| Information disclosure | Kampf | Gegnerhand / Seed auslesen | Verdeckte Informationen nie an den Client, Seed verschlüsselt (`seed_enc`) | Geplant M3 |
| **D**enial of Service | Auth | Massenregistrierung, Login-Flut | Limits je IP | Implementiert |
| DoS | Auth | Aussperren eines Opfers über das E-Mail-Limit | bewusst in Kauf genommen (15 min), `ratelimit:clear` | Implementiert (bekannte Schwäche) |
| DoS | Sync | Polling-Flut erschöpft PHP-Prozesse | Ein Sync-Endpunkt, adaptives Polling, Limits je Account, < 30 ms Serverzeit | Geplant M6 |
| **E**levation of privilege | Admin | Spieler/Helper verschafft sich Rechte | Zentraler `Authorizer`, kritische Rechte nie über Rollen, kritische Grants und Rang Game Master nur durch Betreiber | Implementiert |
| Elevation of privilege | Admin | Letzten Betreiber entfernen/sperren | `OperatorGuard`: `last_operator`, `operator_protected`, `operator_rank` | Implementiert |
| Elevation of privilege | GM-Befehle | Dienstmodus als Rechteersatz | Dienst nur Zusatzbedingung zu jedem Recht | Geplant M7 |
| Elevation of privilege | Content | Ausführbarer Code in Inhalten | Nur validierte Bausteine, keine Code-Felder | Geplant M8 |

## Anti-Cheat-Signale (Kampf seit M3-B umgesetzt, Rest geplant M3–M9)

**Grundsatz: Signale erzeugen Meldungen, keine automatischen Dauersperren.** Heuristiken können falsch liegen (geteilte IPs, schnelle Spieler, Netzwerk-Jitter). Jede Meldung landet mit Belegdaten in `anti_cheat_events` und wird von Staff mit `security.view` geprüft. Automatisch erlaubt sind nur unmittelbare, nicht strafende Reaktionen (Request ablehnen, Position korrigieren, Rate-Limit).

| Signal | Quelle | Reaktion |
|---|---|---|
| Bewegung schneller als erlaubt / unmögliche Position | Sync (M6) | Korrektur + Meldung |
| Unmögliche Kampfaktion (Karte nicht auf der Hand, falsche Runde) | Kampf (M3) | Ablehnung + Meldung bei Häufung |
| Reaktionszeiten dauerhaft unter menschlicher Schwelle | Kampf/Sync | Meldung (Bot-Verdacht) |
| Währungs-Ausreißer gegenüber Journal | Wirtschaft (M4) | Meldung |
| Einweg-Transfers zwischen neuen Accounts | Handel/Auktion (M9) | Meldung |
| Häufige `login_failed`/`totp_failed` | Auth (vorhanden in `security_events`) | Rate-Limit; Auswertung im Control Center (M8) |

Sperren erfolgen ausschließlich manuell über `OperatorGuard::setStatus` (Recht `player.ban`) mit Begründung und Audit-Eintrag; Betroffene können über den Support Einspruch einlegen.
