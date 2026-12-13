# Ränge und Berechtigungen

> Status: Grundfassung, aus `shared/data/ranks.json`, `shared/data/permissions.json`, `Domain/Security/Authorizer.php` und `Domain/Account/OperatorGuard.php` abgeleitet – Stand M1. **Implementiert (M1)** und **Geplant (Mx)** sind getrennt.

## Grundsatz: zwei getrennte Ebenen

1. **Öffentlicher Rang** – was andere Spieler sehen (Name, Farben, Symbol). Genau sechs Stück.
2. **Berechtigungen** – was ein Account technisch darf. Granular, unabhängig vom Rang.

Ein Rang bringt Standardberechtigungen mit; individuelle Grants/Denies je Account sind möglich. Wer etwas darf, entscheidet **ausschließlich** der `Authorizer`.

## Implementiert (M1)

### Die sechs öffentlichen Ränge

Verbindliche Schreibweise: **Game Master, Game Assistent, Helper, BETA TESTER, Premium, Spieler**.

| ID | Schlüssel | Name | Primär | Sekundär | Symbol | Team |
|---|---|---|---|---|---|---|
| 1 | `game_master` | Game Master | #E6BF63 | #A96C23 | crown | ja |
| 2 | `game_assistant` | Game Assistent | #C393F4 | #6944B6 | wand | ja |
| 3 | `helper` | Helper | #6BD6B1 | #258D78 | shield | ja |
| 4 | `beta_tester` | BETA TESTER | #F4A866 | #BD5E32 | crystal | nein |
| 5 | `premium` | Premium | #70C9FF | #3566C2 | sapphire | nein |
| 6 | `player` | Spieler | #D5D9E3 | #737B93 | hat | nein |

- Neue Accounts erhalten Rang 6 (Spieler).
- Es gibt **keine API, keinen CLI-Befehl und keinen Editor zum Anlegen von Rängen**. Die Tabelle `roles` wird nur vom `Seeder` aus `ranks.json` befüllt (feste IDs). `RanksAndPermissionsTest::testExactlySixPublicRanksWithBindingSpelling` schlägt fehl, wenn es nicht exakt diese sechs sind.
- Rang Premium bringt fachlich nur Komfort (z. B. +2 Charakterplätze über `character.slots.premium_bonus`), keine Rechte.

### Berechtigungskatalog (`permissions.json`)

Kritische Rechte (`critical = true`) werden **nie** über Ränge vergeben – der Seeder überspringt sie, und der `Authorizer` filtert Rollenrechte zusätzlich auf `is_critical = 0`.

Abkürzungen der Standardrollen: GM = Game Master, GA = Game Assistent, H = Helper, BT = BETA TESTER.

| Schlüssel | Beschreibung | Kritisch | Standardrollen |
|---|---|---|---|
| `staff.duty` | Dienstmodus aktivieren | nein | GM, GA, H |
| `staff.chat` | Interner Teamchat | nein | GM, GA, H |
| `ticket.view` | Supporttickets ansehen | nein | GM, GA, H |
| `ticket.handle` | Supporttickets annehmen, beantworten, schließen | nein | GM, GA, H |
| `chat.moderate` | Chatnachrichten ausblenden, kurze Chatsperren | nein | GM, GA, H |
| `player.inspect` | Spielerdaten (ohne PII) ansehen | nein | GM, GA |
| `player.warn` | Verwarnungen vergeben | nein | GM, GA |
| `player.mute` | Chat sperren/freigeben | nein | GM, GA |
| `player.kick` | Sitzung beenden | nein | GM, GA |
| `player.freeze` | Bewegung sperren/freigeben | nein | GM, GA |
| `player.teleport` | Teleportieren (/tp, /tphere, /goto) | nein | GM, GA |
| `player.heal` | Heilen/Wiederbeleben | nein | GM, GA |
| `combat.spectate` | Kämpfe beobachten | nein | GM, GA |
| `event.run` | Genehmigte Events starten/stoppen | nein | GM, GA |
| `staff.vanish` | Unsichtbarkeit im Dienst | nein | GM |
| `staff.god` | Unverwundbarkeit im Dienst | nein | GM |
| `staff.movement` | Freie Dienstbewegung und Geschwindigkeit | nein | GM |
| `player.ban` | Accounts sperren/entsperren | nein | GM |
| `moderation.history` | Moderationshistorie ansehen | nein | GM, GA |
| `world.spawn` | Gegner, Bosse, NPCs erzeugen und entfernen | nein | GM |
| `announce.global` | Globale Ankündigungen und Broadcasts | nein | GM |
| `event.manage` | Events anlegen und konfigurieren | nein | GM |
| `content.edit` | Inhalte als Entwurf bearbeiten | nein | GM |
| `content.publish` | Inhalte veröffentlichen und zurückrollen | **ja** | – |
| `economy.grant` | Gegenstände/Währung/XP vergeben (nur Dienstcharakter) | **ja** | – |
| `economy.view` | Wirtschaftsanalyse ansehen | nein | GM |
| `security.view` | Sicherheits- und Anti-Cheat-Meldungen | nein | GM |
| `audit.view` | Audit-Logs ansehen | nein | GM |
| `admin.access` | Control Center betreten | nein | GM, GA, H |
| `privacy.view_pii` | E-Mail-Adressen und IP-Hinweise einsehen | **ja** | – |
| `account.rank` | Öffentliche Ränge vergeben (außer Game Master) | **ja** | – |
| `perm.grant` | Nicht-kritische Berechtigungen vergeben | **ja** | – |
| `perm.grant.critical` | Kritische Berechtigungen vergeben | **ja** | – |
| `system.settings` | Systemeinstellungen und Feature Flags | **ja** | – |
| `system.maintenance` | Wartungsmodus schalten | **ja** | – |
| `beta.access` | Zugriff auf freigegebene Testinhalte | nein | GM, GA, H, BT |
| `feedback.beta` | Beta-Feedback einreichen | nein | BT |

Spieler (6) und Premium (5) haben keine Standardrechte. In M1 wird von diesen Rechten zur Laufzeit nur `admin.access` tatsächlich geprüft (Umgehung des Wartungsmodus); die übrigen sind der Katalog für spätere Funktionen.

### Effektive Rechte (`Authorizer`)

```
Betreiber          → alle Einträge der Tabelle permissions
sonst              → (Rollenrechte ohne kritische) ∪ (Account-Grants) − (Account-Denies)
```

- Ein `deny` entzieht auch ein Rollenrecht (`testDenyOverridesRolePermission`).
- Ein Account-`grant` kann ein kritisches Recht enthalten – vergeben werden darf es aber nur von einem Betreiber.
- Ergebnisse werden pro Request zwischengespeichert; schreibende Methoden rufen `forget()` auf.
- `GET /api/v1/auth/me` liefert die sortierte Rechteliste nur zur Anzeige.

### Betreiberaccount (Operator)

- Eintrag in `account_operators`; **kein** eigener öffentlicher Rang – Betreiber tragen öffentlich immer „Game Master“.
- Besitzt implizit alle Berechtigungen, auch kritische.
- Der erste Betreiber entsteht ausschließlich über `php backend/bin/arcantis install` (`OperatorGuard::createFirstOperator`, scheitert mit `operator_exists`, sobald es einen Betreiber gibt). Der Installer hinterlegt für ihn ein TOTP-Geheimnis; ab dann verlangt der Login einen Code.
- Andere Game Master sind **keine** Betreiber und erhalten kritische Rechte nicht automatisch.

### Schutzregeln (`OperatorGuard`)

Jede Methode außer `createFirstOperator` verlangt eine **Begründung von mindestens 5 Zeichen** (`400 reason_required`) und schreibt einen Eintrag in `admin_audit_logs` (Akteur, Aktion, Ziel, Begründung, Details).

| Methode | Regeln |
|---|---|
| `addOperator` | nur Betreiber; Zielaccount muss existieren (`404`); setzt Ziel auf Rang Game Master; Audit `operator.add` |
| `removeOperator` | nur Betreiber; in Transaktion mit `FOR UPDATE`: Ziel muss Betreiber sein (`404`); **der letzte Betreiber kann nicht entfernt werden** (`409 last_operator`); der Rang Game Master bleibt danach bestehen und ist bei Bedarf durch einen Betreiber separat zu ändern; Audit `operator.remove` |
| `setRank` | Rang-ID 1–6 (`400 invalid_rank`); braucht `account.rank`; **Game Master vergibt und entzieht nur ein Betreiber** (`403`); unbekanntes Ziel `404`; Betreiber können nicht von Game Master weg degradiert werden (`409 operator_rank`); Audit `account.rank` |
| `grantPermission` | Effekt `grant`/`deny`; nicht-kritisch braucht `perm.grant`, kritisch braucht `perm.grant.critical` **und** Betreiberstatus (`403`); Audit `permission.grant` / `permission.deny` |
| `setStatus` | `active`/`suspended`/`banned`; braucht `player.ban`; **Betreiber können nicht gesperrt werden** (`409 operator_protected`); keine Selbstsperre (`409 self_status`); Game Master sperrt nur ein Betreiber (`403`); unbekanntes Ziel `404`; bei Sperre werden alle Sessions widerrufen; Audit `account.status` |

Wichtig: `OperatorGuard` ist in M1 **nur** im Installer (`createFirstOperator`) und in den Integrationstests aufrufbar. Es gibt noch keinen HTTP-Endpunkt und keinen CLI-Befehl für Rang-, Rechte- oder Statusänderungen.

Abweichungen vom Plan: Der Plan verlangt für kritische Änderungen eine erneute Passwort-/TOTP-Bestätigung – das ist noch nicht umgesetzt. Statt „der letzte Betreiber kann nicht gesperrt werden“ schützt der Code **alle** Betreiber vor Sperren.

### Gildenrechte

Gildenrechte werden ein eigenes, vollständig getrenntes System ohne Bezug zu `permissions` oder Rängen (geplant M9). Ein Gildenleiter erhält dadurch keinerlei Systemrechte.

### Dienstmodus ersetzt nie eine Berechtigung

Der geplante Dienstmodus (`staff.duty`, M7) ist eine **Zusatzbedingung**: Befehle wie `/tp` verlangen das jeweilige Recht (z. B. `player.teleport`) **und** aktiven Dienst. Dienst ohne Recht erlaubt nichts.

## Geplant

- **M7:** Ränge-UI (Rangabzeichen im Spiel), Dienstmodus, 2FA-Pflicht für Accounts mit Staff-Rechten, Selbsteinrichtung von 2FA.
- **M7/M8:** Admin-Endpunkte, die ausschließlich über `OperatorGuard` Rang/Rechte/Status ändern; erneute Passwort-/TOTP-Bestätigung für kritische Aktionen; Session-Rotation nach Rechteänderung.
- **M9:** Gildenrechte.
