---
name: security-audit
description: Führt ein strukturiertes Sicherheits- und Anti-Cheat-Audit für ARCANTIS durch – Server-Autorität, AuthZ/Ränge, SQL, CSRF/Sessions, Idempotenz und Dupes, Rate-Limits, XSS/Uploads und Secrets im öffentlichen Repo – mit konkreten Suchbefehlen und Befundbericht. Wird ausgelöst vor Meilenstein-Abschlüssen, vor Releases und nach Änderungen an Endpunkten, Auth, Rechten, Wirtschaft oder Kampf.
---

# Sicherheits-Audit

Für eine reine Begutachtung kann der Agent `security-anticheat` (nur lesend) eingesetzt werden. Dieser Skill beschreibt das vollständige Verfahren inkl. Prüfbefehlen.

## 1. Umfang festlegen
```bash
git status --short
git diff --stat
```
Geänderte Endpunkte (`backend/src/Http/Controller/`), Domain-Services, Migrationen, Client-Netzcode (`client/src/net/`) auflisten.

## 2. Secrets im Repo (öffentliches Repository!)
gitleaks ist geplant, aber **noch nicht eingerichtet**. Ersatz:
```bash
git ls-files | grep -Ei '(\.env|config/config\.php|\.sql$|\.log$|id_rsa|\.pem$|\.key$)'
git grep -nEi '(password|passwort|secret|api[_-]?key|token|smtp|BEGIN (RSA|OPENSSH) PRIVATE)' -- ':!package-lock.json'
git grep -nE '([0-9]{1,3}\.){3}[0-9]{1,3}' -- ':!package-lock.json' ':!node_modules'
```
- [ ] Treffer einzeln bewerten; erlaubt sind nur Platzhalter in `config/config.example.php` und der lokale Testzugang `devonly-local` in `backend/phpunit.xml`
- [ ] `.gitignore` deckt `config/config.php`, `storage/**`, `.env`, Logs, Dumps ab

## 3. SQL-Injection
```bash
grep -rnE -e '->(query|exec)\(' backend/src
grep -rnE '"(SELECT|INSERT|UPDATE|DELETE)[^"]*\$' backend/src
grep -rnE "'(SELECT|INSERT|UPDATE|DELETE)[^']*'\s*\." backend/src
```
- [ ] Nur Prepared Statements mit Platzhaltern; `ATTR_EMULATE_PREPARES=false` in `backend/src/Infra/Database.php` unverändert
- [ ] Dynamische Bezeichner (ORDER BY, Spalten) nur aus Whitelist

## 4. Authentisierung, Autorisierung, Ränge
```bash
grep -rn "Authorizer" backend/src/Http backend/src/Cli
grep -rnE "INSERT INTO roles|role_name|=== *'Game Master'" backend database shared
```
- [ ] Jeder Controller/CLI-Befehl prüft Berechtigungen über `Authorizer`, nicht über Rangnamen
- [ ] Genau sechs Ränge (`shared/data/ranks.json`, `roles`): Game Master, Game Assistent, Helper, BETA TESTER, Premium, Spieler – kein Code legt weitere an
- [ ] Kritische Rechte nur Operator + Re-Auth + Begründung; letzter Operator geschützt (`OperatorGuard`)
- [ ] 2FA (TOTP) für Staff erzwungen; Audit-Log für Staff-Aktionen (`Domain/System/Audit`)
- [ ] IDOR: Besitz über Session-Account geprüft (Charakter, Item, Ticket)

## 5. Sessions, CSRF, Header
- [ ] Session-Token nur gehasht, Rotation bei Login/Rechteänderung, Invalidierung bei Passwortänderung/Sperre (`SessionManager`)
- [ ] Cookie `__Host-`-Präfix, HttpOnly, Secure, SameSite
- [ ] CSRF-Header + Origin-Prüfung bei allen schreibenden Requests (`Csrf`)
- [ ] Fehlerantworten ohne Stacktrace/Pfade

## 6. Client-Vertrauen und Anti-Cheat
- [ ] Kein Request-Feld bestimmt direkt Schaden, Loot, Preis, Position, Menge, Rang, Recht
- [ ] Bewegung serverseitig gegen Geschwindigkeit/Kollision geprüft (sobald vorhanden)
- [ ] Kampfaktionen mit `round`/`stateVersion`-Prüfung
- [ ] Anti-Cheat erzeugt Meldungen mit Belegen, keine automatischen Permabans

## 7. Replay, Race, Dupes
- [ ] `Idempotency-Key` bei schreibenden Gameplay-Requests
- [ ] `SELECT … FOR UPDATE`/Versionsspalten an kritischen Stellen, feste Sperrreihenfolge
- [ ] Unique-Constraints für Belohnungen/Einlösungen in der Migration
- [ ] Test mit parallelen Requests vorhanden oder als Lücke gemeldet

## 8. Rate-Limits, XSS, Uploads
```bash
grep -rn "RateLimiter" backend/src
grep -rnE "dangerouslySetInnerHTML|innerHTML" client/src
```
- [ ] Login, Registrierung, Chat, Sync, Kampf limitiert; `ratelimit:clear` nur per Shell
- [ ] Kein unescaptes HTML aus Nutzerinhalten; CSP ohne `unsafe-inline` für Skripte
- [ ] Uploads: MIME-Sniffing, Re-Encoding (GD), außerhalb DocumentRoot

## 9. Automatisierte Prüfungen
```bash
cd backend && php tools/phpunit.phar -c phpunit.xml
cd backend && php tools/phpstan.phar analyse -c phpstan.neon
npm run check
npm run e2e        # enthält e2e/security.spec.ts; braucht lokale Installation
```

## 10. Bericht
1. Urteil: freigegeben / mit Auflagen / blockiert.
2. Befundtabelle: Schweregrad | Datei:Zeile | Problem | Ausnutzung | Korrektur.
3. Ergebnisse der Prüfbefehle (grün/rot/nicht ausgeführt + Grund).
4. Nicht geprüfte Bereiche und fehlende Werkzeuge (gitleaks, Lasttests).
