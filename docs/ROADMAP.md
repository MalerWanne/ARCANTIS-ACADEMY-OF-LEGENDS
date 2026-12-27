# Roadmap

> Status: Grundfassung aus dem freigegebenen Gesamtplan, Stand 27.12.2026 (nach Paketabschluss M3-C). M0–M2 sind **implementiert** und lokal getestet; M3 ist **in Entwicklung** (M3-A, M3-B, M3-C abgeschlossen, M3-D offen). Nichts davon ist auf echten Geräten oder auf dem Hetzner-Tarif verifiziert. Ab M4 ist alles **geplant**. Aktueller Stand im Detail: `PROGRESS.md`.

## Übersicht

| Meilenstein | Lieferumfang (Kurz) | Abhängig von | Status |
|---|---|---|---|
| **M0 Foundation** | Repo-Setup, CLAUDE.md, Dokumentation (Grundfassung), Designsystem + Prototypen, DB-Schema-Basis, Threat Model, CI | – | Implementiert (mit Lücken, siehe unten) |
| **M1 The Awakening** | Titelbildschirm (animiert), Ladebildschirm, Registrierung/Login (Session, CSRF, Rate-Limit), Charakter-Editor mit Paperdoll-Vorschau + Schulquiz, Charakterauswahl/-löschen, Installer-CLI | M0 | Implementiert – Verifikation auf echten Geräten und Hetzner ausstehend |
| M2 Welcome to Arcantis | Iso-Renderer (Phaser), Tiled-Import, Bewegung (Joystick/Tap), NPCs, Dialoge, Kartenwechsel, Tutorial | M1 | Implementiert, lokal getestet – Verifikation auf echten Geräten und Hetzner ausstehend |
| M3 The First Duel | Kampf-Engine in PHP, Effektbausteine, 24 Karten, Gegner-KI, Animationen, Belohnungen | M2 | In Entwicklung – M3-A, M3-B, M3-C abgeschlossen (27.12.2026), M3-D offen (`PROGRESS.md`) |
| M4 The Eight Orders | 8 Schulen, 48 Karten, Inventar, Ausrüstung, Deckbuilder, Lehrer | M3 | Geplant |
| M5 Shadows of Arcantis | Kapitel 1, 40 Quests, 25 Gegner, 6 Bosse, 3 Dungeons, Loot | M4 | Geplant |
| M6 Together We Rise | Instanzen, Freunde, Chat, Gruppen, Koop, Reconnect (Sync-Polling) | M5 (parallel ab M3 möglich) | Geplant |
| M7 Guardians | Ränge-UI, Dienstmodus, GM-Konsole, Support, Moderation, 2FA-Pflicht für Staff | M6 | Geplant |
| M8 Control Center | Adminpanel komplett, Content-Editoren, Events, Wirtschaft | M7 | Geplant |
| M9 Beyond the Academy | Pets, Mounts, Housing, Berufe, Handel, Auktion, Gilden, PvP | M8 | Geplant |
| M10 Rise of Legends | Performance, Balancing, Security-Audit, Lasttests, Deployment, PWA, Alpha | M9 | Geplant |
| M11 Mobile Expansion | Capacitor, native Builds, Store-Vorbereitung (Lizenzfrage GPLv3 vorher klären) | M10 | Geplant |

## M0/M1 – was tatsächlich im Code steckt

**Vorhanden:**
- Monorepo mit `client/`, `shared/`, `backend/`, `database/`, `public/`, `config/`, `storage/`, `e2e/`, `tools/`.
- Designsystem-Seite (`client/design.html`), Tokens, Kernkomponenten, KI-Kunst mit Herkunftsnachweis (`docs/ASSET_LICENSES.md`).
- Titelbildschirm mit Menü-Panels aus echten Serverdaten (Status, Neuigkeiten), Ladebildschirm mit Asset-Preload, prozedurale Musik.
- Registrierung, Login (inkl. TOTP für Accounts mit hinterlegtem Geheimnis), Logout, Sessions, CSRF, Rate-Limits.
- Charakter-Editor mit Paperdoll-Vorschau und Schulquiz, Charakterauswahl, Löschen mit Namensbestätigung, Prolog-Bildschirm (`EnterScreen`).
- Sechs Ränge, Berechtigungskatalog, `Authorizer`, `OperatorGuard`, Audit-Log.
- CLI: `install`, `doctor`, `migrate`, `migrate:rollback`, `seed`, `cron:run`, `maintenance on|off`, `ratelimit:clear`, `news:add`.
- Migrationen `0001_core_accounts`, `0002_totp_replay`.
- Tests: Vitest, PHPUnit (Unit + Integration gegen MariaDB), PHPStan Level 8, Playwright (Desktop + simuliertes Smartphone quer). Ergebnisse siehe `TESTING.md`.

**Aus M0 noch offen (laut Plan vorgesehen, im Repo nicht gefunden):**
- CI-Pipeline und gitleaks-Prüfung.
- Inhalte in `.claude/agents/` und `.claude/skills/` (Ordner leer).
- Release-Skript `npm run release` und CLI-Befehl `backup`.

**Verifikation ausstehend:**
- Tests auf echten iOS-/Android-Geräten (bisher nur Playwright-Emulation 844×390).
- Installation und Betrieb auf dem echten Hetzner-Tarif (PHP-/MariaDB-Version, Prozesslimits, `mod_headers`).

## Regeln für jeden Meilenstein

- Abschluss nur mit grünen Tests, geprüften Screenshots (667×375, 844×390, 1180×820, 1920×1080) und ehrlichem Statusbericht je Feature (Geplant / In Entwicklung / Implementiert / Getestet / Produktiv / Bekannte Probleme).
- Kritische Fehler werden vor abhängigen Meilensteinen behoben.
- Neue Tabellen nur über Migrationen mit Up/Down; Produktionsmigrationen nur nach Backup.
