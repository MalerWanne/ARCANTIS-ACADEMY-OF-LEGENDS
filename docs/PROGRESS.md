# Fortschritt

> Stand: 13.12.2026, Branch `claude/m0-foundation`. Nur belegte Aussagen; „Getestet“ heißt: durch die unten genannten automatisierten Läufe abgedeckt.
>
> Statusstufen: **Geplant** · **In Entwicklung** · **Implementiert** · **Getestet** · **Produktiv freigegeben** · **Bekannte Probleme** (siehe `KNOWN_ISSUES.md`).
> Es ist noch **nichts produktiv freigegeben**: Es gab weder einen Test auf echtem Hetzner-Webspace noch auf echten iOS-/Android-Geräten.

## Letzte Testläufe (lokal, Cloud-Container, MariaDB 10.11, PHP 8.3.6, Node 22)

| Prüfung | Ergebnis |
|---|---|
| PHPUnit 11 (Unit + Integration gegen MariaDB) | OK – 60 Tests, 135 Assertions |
| PHPStan Level 8 (`backend/src`, `bin/arcantis`) | 0 Fehler |
| TypeScript `tsc --noEmit` (strict) | 0 Fehler |
| ESLint | 0 Fehler |
| Vitest | OK – 5 Tests in 3 Dateien |
| Playwright E2E (Desktop 1280×800 + **simuliertes** Smartphone quer 844×390) | OK – 9 Tests |
| Produktions-Build (`vite build`) | erfolgreich |
| Visuelle Prüfung per Screenshot (667×375, 844×390, 1180×820, 1920×1080) | durchgeführt, gefundene Mängel behoben |

## M0 – Foundation

| Funktion | Status | Beleg |
|---|---|---|
| Monorepo, Build- und Testwerkzeuge | Getestet | alle obigen Läufe |
| PHP-Kern (Router, Pipeline, Fehlerformat, Header) | Getestet | `RouterTest`, `AuthApiTest` |
| Migrationen 0001/0002 inkl. Rückwärtsmigration | Getestet | `MigrationTest` |
| Genau sechs Ränge, 37 Berechtigungen, Seeds | Getestet | `RanksAndPermissionsTest` |
| Betreiber-Schutzregeln (letzter Betreiber, kritische Rechte, Begründung, Audit) | Getestet (Service-Ebene) | `RanksAndPermissionsTest`; Admin-Oberfläche: Geplant (M7/M8) |
| CLI-Installer mit Sperrdatei | Implementiert, manuell geprüft | lokale Installation; kein automatischer Test |
| `doctor`, `migrate`, `seed`, `cron:run`, `maintenance`, `ratelimit:clear`, `news:add` | Implementiert | manuell ausgeführt (doctor, migrate, ratelimit:clear); `cron:run`/`news:add` ungetestet |
| Designsystem + Showcase-Seite | Implementiert | Screenshot-Prüfung |
| Dokumentation, CLAUDE.md, Subagenten, Skills | Implementiert (Entwürfe) | `docs/`, `.claude/` |
| CI-Pipeline, gitleaks | Geplant | – |

## M1 – The Awakening

| Funktion | Status | Beleg |
|---|---|---|
| Ladebildschirm mit echtem Fortschritt | Implementiert | Screenshot |
| Titelbildschirm (Szene, Glühen, Fensterlicht, Kreaturen, Nebel, Partikel, Logo-Animation) | Implementiert | Screenshots 4 Viewports |
| Menü: Neuigkeiten, Serverstatus, Einstellungen, Mitwirkende, Hilfe | Getestet (Status, Einstellungen) | `journey.spec.ts` |
| Registrierung, Anmeldung, Abmeldung | Getestet | `AuthApiTest`, `journey.spec.ts` |
| Zwei-Faktor-Anmeldung (TOTP, einmalige Codes) | Getestet | `TwoFactorLoginTest`, `two-factor.spec.ts` |
| CSRF, Herkunftsprüfung, Ratenbegrenzung, Sperrstatus, Wartungsmodus | Getestet | `AuthApiTest`, `security.spec.ts` |
| Charakter-Editor (Statur, Haut, Gesicht, Augen, Haare, Kleidung, Farben) | Getestet | `CharacterApiTest`, `journey.spec.ts` |
| Schulwahl + Schulquiz | Implementiert; Quiz-Logik getestet | `content.test.ts`, Screenshot |
| Charakterauswahl, Löschen mit Namensbestätigung, Slot-Limit | Getestet | `CharacterApiTest`, `journey.spec.ts` |
| IDOR-Schutz für Charaktere | Getestet | `CharacterApiTest`, `security.spec.ts` |
| Prolog (Brief, Dialog mit Vaelorian) | Getestet (Ablauf) | `journey.spec.ts` |
| Prozedurale Musik/Klänge, Lautstärke-Einstellungen | Implementiert | nicht automatisiert geprüft (Audio) |
| PWA-Manifest, Icons, Service Worker | Implementiert | Service Worker im Produktionsbetrieb **ungetestet** |
| Verbindungsbanner mit Backoff, Drehhinweis Hochformat | Implementiert; Backoff getestet | `reconnect.test.ts` |
| 2FA-Einrichtung durch Spieler/Team, Passwort vergessen, E-Mail-Bestätigung | Geplant | – |

## M2–M11

Geplant, siehe `ROADMAP.md`. Noch nicht begonnen: isometrische Welt, Kampf, Inventar, Quests, Mehrspieler, Teamwerkzeuge, Control Center, Deployment-Paket, native Apps.
