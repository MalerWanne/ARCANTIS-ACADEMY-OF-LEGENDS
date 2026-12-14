# Game-Master-Werkzeuge

> Status: Planungsdokument – Stand M1. **Nichts aus diesem Dokument ist implementiert** außer dem Fundament aus Rängen und Berechtigungen (siehe `PERMISSIONS.md`). Umsetzung geplant für **M7 „Guardians“**.

## Implementiert (M1) – nur das Fundament

- Sechs öffentliche Ränge inkl. der Teamränge Game Master, Game Assistent, Helper (`shared/data/ranks.json`).
- Berechtigungskatalog mit allen späteren GM-Rechten (`shared/data/permissions.json`), Standardzuordnung je Rang, kritische Rechte nur über Betreiber.
- `Authorizer` (effektive Rechte), `OperatorGuard` (Rang-/Rechte-/Statusänderung mit Pflichtbegründung und Audit), Tabelle `admin_audit_logs`.
- Spalte `characters.is_staff_character` (noch ohne Logik).

Es gibt **keinen** Dienstmodus, keine GM-Konsole, keine Befehle, keine Tickets, keine Moderation und keine Admin-Endpunkte.

## Geplant (M7)

### Dienstmodus
- Aktivierbar nur mit `staff.duty`. Start/Ende werden in `staff_duty_sessions` und im Audit-Log festgehalten.
- Im Dienst: sichtbares Rangabzeichen, optional Dienstcharakter (`is_staff_character`), Teamchat (`staff.chat`).
- Dienstmodus ist **Zusatzbedingung, nie Ersatz**: jeder Befehl prüft das eigene Recht **und** den aktiven Dienst.
- Wirtschaftliche Eingriffe (`economy.grant`, kritisch) nur auf dem Dienstcharakter, nie auf dem privaten Spielcharakter.
- 2FA ist Pflicht für jeden Account mit Staff-Berechtigungen (heute nur technisch für den Betreiber gesetzt, nicht erzwungen).

### Befehlsdesign
Befehle werden im Chat (`/befehl`) oder in der GM-Konsole ausgelöst, serverseitig geparst und gegen eine feste Befehlstabelle geprüft. Jeder Befehl:

1. prüft Berechtigung (`Authorizer::require`) und aktiven Dienst,
2. validiert Ziel und Parameter serverseitig (kein Vertrauen in Client-IDs),
3. verlangt bei eingreifenden Aktionen eine Begründung,
4. schreibt einen Audit-Eintrag (Akteur, Befehl, Ziel, Parameter, Begründung),
5. ist ratenbegrenzt.

| Befehl (Entwurf) | Wirkung | Berechtigung |
|---|---|---|
| `/duty on|off` | Dienstmodus | `staff.duty` |
| `/warn <spieler> <grund>` | Verwarnung | `player.warn` |
| `/mute <spieler> <dauer> <grund>` | Chatsperre | `player.mute` |
| `/kick <spieler> <grund>` | Sitzung beenden | `player.kick` |
| `/freeze <spieler>` | Bewegung sperren | `player.freeze` |
| `/tp`, `/tphere`, `/goto` | Teleport | `player.teleport` |
| `/heal`, `/revive` | Heilen/Wiederbeleben | `player.heal` |
| `/spectate <kampf>` | Kampf beobachten | `combat.spectate` |
| `/vanish` | Unsichtbar im Dienst | `staff.vanish` |
| `/god` | Unverwundbar im Dienst | `staff.god` |
| `/speed`, `/fly` | Freie Dienstbewegung | `staff.movement` |
| `/spawn`, `/despawn` | Gegner/NPC erzeugen/entfernen | `world.spawn` |
| `/broadcast <text>` | Globale Ankündigung | `announce.global` |
| `/event start|stop <key>` | Genehmigtes Event | `event.run` |
| `/ban <spieler> <grund>` | Account sperren | `player.ban` (über `OperatorGuard::setStatus`) |
| `/give <item|währung|xp>` | Vergabe an Dienstcharakter | `economy.grant` (kritisch) |
| `/inspect <spieler>` | Spielerdaten ohne PII | `player.inspect`; E-Mail/IP nur mit `privacy.view_pii` |

### Support und Moderation
- Tickets (`ticket.view`, `ticket.handle`), Meldungen von Spielern, Moderationshistorie (`moderation.history`).
- Chatmoderation (`chat.moderate`) mit kurzen Sperren; längere Maßnahmen nur durch höhere Ränge.
- Anti-Cheat-Meldungen (`security.view`) werden geprüft, nicht automatisch vollstreckt (siehe `ANTI_CHEAT.md`).

### GM-Konsole
Teil des Control Centers (`/admin`, M7/M8): Spielersuche, Live-Instanzübersicht, Befehlsformular mit Begründungsfeld, Audit-Ansicht (`audit.view`).

## Prüfkriterien für M7
- Für jeden Befehl ein Integrationstest gegen die Berechtigungsmatrix (mit/ohne Recht, mit/ohne Dienst).
- Kein Befehl ohne Audit-Eintrag.
- Kein Befehl kann Betreiber sperren oder den letzten Betreiber entfernen.
