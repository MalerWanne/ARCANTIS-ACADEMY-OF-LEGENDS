# ARCANTIS – Academy of Legends

*Die Magie erwacht. Deine Legende beginnt.*

Ein eigenständiges Fantasy-MMORPG für Browser und Smartphone (quer): Schüler einer Magierakademie, acht Magieschulen, rundenbasierte Zauberkartenkämpfe, kooperative Abenteuer. Der Server entscheidet alles, der Client stellt dar.

> **Entwicklungsstand:** frühe Alpha-Entwicklung. Spielbar sind derzeit Titelbildschirm, Registrierung/Anmeldung (inkl. Zwei-Faktor-Prüfung), Charakter-Editor mit Schulquiz, Charakterauswahl/-löschen und der Prolog. Welt, Kampf und Mehrspieler folgen ab M2. Details: [`docs/PROGRESS.md`](docs/PROGRESS.md).

## Technik

- **Client:** React 19, TypeScript (strict), Vite 8, Zustand; Phaser 4 ab M2; PWA
- **Server:** PHP 8.2+ ohne Framework-Abhängigkeiten, MariaDB/MySQL
- **Betrieb:** Hetzner-Webhosting (SSH + Cron), ohne Node/Redis/WebSocket in Produktion

## Schnellstart (Entwicklung)

Voraussetzungen: Node 22, PHP 8.2+ (pdo_mysql, sodium, mbstring, intl, gd), MariaDB 10.6+ oder MySQL 8.

```bash
npm install
# Datenbank und Benutzer anlegen, dann (fragt interaktiv oder liest ARCANTIS_INSTALL_*):
php backend/bin/arcantis install
npm run dev:api   # Terminal 1
npm run dev       # Terminal 2 → http://127.0.0.1:5173
```

Tests: siehe [`docs/TESTING.md`](docs/TESTING.md). Deployment: [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## Dokumentation

Alle Dokumente liegen in [`docs/`](docs/): Spieldesign, Story, Welt, Designsystem, Architektur, Datenbank, API, Kampf, Mehrspieler, Rechte, Sicherheit/Anti-Cheat, Deployment, Tests, Roadmap, Fortschritt, bekannte Probleme, Asset-Lizenzen.

## Lizenz

Der Code steht derzeit unter der GPLv3 (siehe `LICENSE`). Für Grafiken und Texte ist eine eigene Lizenz vorgesehen; Herkunft und Status jedes Assets: [`docs/ASSET_LICENSES.md`](docs/ASSET_LICENSES.md). Hinweis: GPLv3 und App-Store-Vertrieb vertragen sich schlecht – die Lizenz wird vor der nativen App-Veröffentlichung (M11) entschieden.
