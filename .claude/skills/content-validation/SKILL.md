---
name: content-validation
description: Validiert Spielinhalte und Stammdaten von ARCANTIS (shared/data/*.json, künftig content/*.json für Zauber, Items, NPCs, Quests, Karten) auf Syntax, Referenzen, Pflichtfelder, Rang-Invariante und Balancing-Budgets; beschreibt das manuelle Verfahren, solange kein Schema-Validator existiert. Wird ausgelöst beim Anlegen oder Ändern von Inhalts- oder Stammdaten-JSON.
---

# Content-Validierung

## Ist-Stand (ehrlich)
- Vorhanden: `shared/data/ranks.json`, `permissions.json`, `schools.json`, `character-options.json`; typisierter Zugriff in `shared/src/data.ts` (Client) und `backend/src/Domain/Content/SharedData.php` (Server); Seeds über `php backend/bin/arcantis seed`.
- `content/` ist **leer**.
- JSON-Schemas in `/shared`, ein Content-Schema-Validator (TS/PHP) und `php backend/bin/arcantis content:import` existieren **noch nicht**. Nicht behaupten, sie liefen.

## 1. Syntax prüfen
```bash
for f in shared/data/*.json content/*.json; do
  [ -f "$f" ] || continue
  node -e "JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'))" "$f" && echo "ok  $f" || echo "FEHLER $f"
done
```
Zusätzlich die Server-Sicht: `php -r 'foreach (glob("shared/data/*.json") as $f) { json_decode(file_get_contents($f), true, 512, JSON_THROW_ON_ERROR); echo "ok $f\n"; }'`

## 2. Rang-Invariante (kritisch)
```bash
node -e "const r=require('./shared/data/ranks.json').ranks; const want=['Game Master','Game Assistent','Helper','BETA TESTER','Premium','Spieler']; if(JSON.stringify(r.map(x=>x.name))!==JSON.stringify(want)||r.length!==6){console.error('Rangliste verletzt');process.exit(1)} console.log('6 Ränge ok')"
```
- [ ] Genau sechs Einträge, Schreibweise exakt, IDs 1–6. Nie Ränge hinzufügen, umbenennen oder entfernen.

## 3. Berechtigungen
- [ ] Jeder Schlüssel eindeutig, Format `bereich.aktion` (z. B. `ticket.view`)
- [ ] `roles`-Arrays referenzieren nur existierende Rang-`key`s aus `ranks.json`
- [ ] `critical: true` für alles, was Rechte vergibt oder Systemeinstellungen ändert
```bash
node -e "const k=new Set(require('./shared/data/ranks.json').ranks.map(r=>r.key));const p=require('./shared/data/permissions.json').permissions;const seen=new Set();for(const x of p){if(seen.has(x.key))console.error('doppelt',x.key);seen.add(x.key);for(const r of x.roles)if(!k.has(r))console.error('unbekannter Rang',x.key,r)}console.log(p.length,'Rechte geprüft')"
```

## 4. Referenzen
- [ ] Schulschlüssel in allen Dateien existieren in `shared/data/schools.json` (genau acht Schulen)
- [ ] Künftig: Quest → NPC, Loot → Item, Karte → Schule, Map-Portal → Ziel-Map existieren
- [ ] Bestehender Test: `client/src/app/content.test.ts` (Quiz ↔ Schulen) – `npm test`

## 5. Inhaltliche Regeln (für künftige content/*.json)
Bis Schemas existieren, manuell je Eintrag prüfen:
- [ ] Pflichtfelder: `key` (eindeutig, `snake_case`), `version`, Name/Text auf Deutsch, Typ
- [ ] Karten nur aus erlaubten Effekt-Bausteinen (`damage`, `heal`, `dot`, `hot`, `shield`, `ward`, `sigil`, `curse`, `drain`, `summon`, `cleanse`, `counter`, `modify_duration`, `energy`, `draw`); kein Code, keine Formeln als String
- [ ] Werte ganzzahlig, innerhalb Caps (Resistenz ≤ 60 %, Krit ≤ 50 %), Kosten Energie 0–10
- [ ] Budget je Level/Rolle eingehalten (siehe Agent `game-design-balancing`)
- [ ] Texte: keine kopierten Inhalte fremder Spiele, jugendfrei, keine Nutzerdaten
- [ ] Asset-Verweise existieren und haben Herkunftseintrag (geplant `docs/ASSET_LICENSES.md`)

## 6. Typen und Seeds
```bash
npm run typecheck
npm test
cd backend && php tools/phpunit.phar -c phpunit.xml   # RanksAndPermissionsTest prüft Seeds gegen DB
cd backend && php tools/phpstan.phar analyse -c phpstan.neon
```
Bei Stammdatenänderung lokal `php backend/bin/arcantis seed` (idempotent) ausführen.

## 7. Wenn der Validator gebaut wird
Empfehlung: JSON-Schemas unter `shared/schemas/`, ein Node-Skript unter `tools/` für CI und ein schlanker PHP-Validator für Import/Editor – danach diesen Skill auf die echten Befehle umstellen.

## Bericht
1. Geprüfte Dateien mit Ergebnis.
2. Gefundene Fehler (Datei, Schlüssel, Problem, Korrektur).
3. Manuell vs. automatisiert geprüft kennzeichnen.
