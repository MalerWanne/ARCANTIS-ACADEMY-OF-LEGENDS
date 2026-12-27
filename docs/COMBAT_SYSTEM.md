# ARCANTIS – Kampfsystem

> Status: **M3-B (Server, 18.12.2026) und M3-C (Kampf-Client, Paketabschluss 27.12.2026) implementiert.** Die
> Kampf-Engine, der Kampfdienst, die HTTP-Endpunkte, die Recovery und `sim:combat` (M3-B) sowie Arena, Kartenhand,
> Zielwahl, Choreografien aller 24 Zauber und vier Reaktionen, Boss-Inszenierung, Ergebnis-Bildschirme und die sieben
> regulären Gegner in der Welt (M3-C) existieren und sind getestet (Belege in `PROGRESS.md`, Abschnitte „M3-B“ und
> „M3-C“; alle Browserprüfungen Emulation, keine echten Geräte). **Noch nicht vorhanden:** Runengolem und Boss in der
> Welt (Karte „Stilles Archiv“, Bossquest), Kampfprotokoll-Panel und Kampftutorial als Quest (M3-D), Koop (M6), PvP
> (M9) und die weiteren Schulen-Zauber (M4). Kristallschild liegt mit Zustimmung des Nutzers (Gate 26.12.2026) bei
> 125 % des Kartenbudgets (`BALANCING.md` §8). Abschnitte 1–13 beschreiben die Regeln; wo der
> ursprüngliche Entwurf vom Umgesetzten abweicht, steht das im Abschnitt „15 · Stand M3-B: Umgesetzte Regeln und Abweichungen vom Entwurf“ am Ende,
> und dieser **hat Vorrang**. Die Zahlen aller 24 Zauber, 15 Statuseffekte und 4 Reaktionen stehen in `BALANCING.md` §8, die Simulation in §9.

---

## 1 · Ziele

- Ein Kampf dauert **2–4 Minuten**, ist auf dem Smartphone mit einer Hand spielbar und taktisch:
  jede Runde verlangt eine echte Entscheidung.
- **Server ist einzige Regelinstanz.** Die Engine existiert genau einmal, in PHP. Der Client
  simuliert nichts, er spielt das Ereignisprotokoll des Servers ab.
- Läuft auf Shared Hosting **ohne Daemon und ohne WebSocket** (Polling, lazy Auflösung).
- Eigenständige Mechaniken: zwei Ressourcen, Resonanz, Konstellationen, Siegel & Bannkreise.

## 2 · Ressourcen

| Ressource | Verhalten | Entscheidung |
|---|---|---|
| **Essenz** (im Entwurf „Arkane Energie“) | Start 2, +1 je Runde (Runde 1 inklusive, also 3 verfügbar), Maximum 10, wird **angespart**. Kartenkosten 0–8, Signaturzauber 6–8. Talente/Ausrüstung dürfen später die Startessenz erhöhen, den Zuwachs nie multiplizieren. | *Wann* spiele ich einen großen Zauber? |
| **Mana** | Pool über den ganzen Kampf bzw. Dungeon-Run; regeneriert nicht automatisch pro Runde. | *Wie oft* kann ich mir starke Zauber leisten? |
| **Lebenspunkte** | aus Level und Schulprofil (BALANCING.md §1) | – |

Jede Karte kostet Essenz (0–8) und optional Mana (nur Signaturzauber und starke Heilungen). Mana regeneriert im Kampf nicht, nach dem Kampf ist es voll; LP werden nicht zwischen Kämpfen getragen. Starke Zauber kosten beides.

## 3 · Rundenablauf (serverseitig autoritativ)

1. **Rundenbeginn:** Zustand `round = n`, `deadline = now + roundSeconds` (Standard 30 s,
   konfigurierbar pro Kampftyp).
2. **Effekte ticken:** DoT/HoT, Laufzeiten −1 (Konstellationswechsel entfällt in M3, §5).
3. **+1 Essenz** (max. 10).
4. **Ziehen bis Handgröße 5** aus dem Deck; leerer Ziehstapel → Ablage mischen, deterministisch
   per Kampf-Seed.
5. **Wahl:** Karte + Ziel **oder** „Aussetzen“ (`pass`) **oder** Flucht (`flee`). „Karte verwerfen“ gibt es nicht; stattdessen **Karte tauschen** (siehe Abschnitt 15).
6. **Bestätigen** (bis zur Bestätigung änderbar).
7. **Gegner-KI** wählt serverseitig (gleiche Regeln, kein Informationsvorteil über die Hand).
8. **Auflösung**, sobald alle bestätigt haben **oder** die Deadline abgelaufen ist (Standardaktion:
   Passen). Reihenfolge nach Initiative (Stat + Seed-Tiebreak), Teams abwechselnd.
9. **Ereignisprotokoll:** `cast`, `hit`, `miss`, `crit`, `damage`, `heal`, `effect_add`,
   `effect_expire`, `summon`, `defeat` – mit fortlaufender `seq`. Der Client animiert nur.
10. **Sieg/Niederlage prüfen** → Belohnungen genau einmal (Unique-Constraint
    `combat_rewards(combat_id, character_id)` in derselben Transaktion).

## 4 · Resonanz

Aufeinanderfolgende Zauber **derselben Schule** – auch über verschiedene Gruppenmitglieder in
derselben Runde bzw. Folgerunde – erzeugen Resonanzstufen.

| Stufe | Bedingung | Bonus (Entwurf) |
|---|---|---|
| 0 | erster Zauber der Schule | – |
| 1 | 2. Zauber in Folge | +8 % Wirkung |
| 2 | 3. Zauber in Folge | +16 % Wirkung |
| 3 (max.) | 4.+ Zauber in Folge | +24 % Wirkung (der Schul-Zusatzeffekt des Entwurfs, z. B. Inferno: Verbrennung +1 Runde, ist in M3 **nicht implementiert**, §15.1) |

Ein Zauber einer anderen Schule oder eine Runde ohne Zauber setzt die Kette zurück. Resonanz ist
der wichtigste Koop-Anreiz: Gruppen stimmen Schulen und Reihenfolge ab.

## 5 · Arena-Konstellationen (verschoben – nicht in M3 umgesetzt)

> **Verschoben.** M3 hat **keine** Arena-Sternzeichen/Konstellationen (Formel-Summand `konstellation` ist immer 0). Sie folgen mit der Arena-Ausbau in einem späteren Paket; die Tabelle unten ist reiner Entwurf.

Jede Arena hat ein wechselndes Sternbild als Feldeffekt. Die nächste Konstellation wird **eine Runde
vorher angekündigt**, damit Spieler planen können.

| Beispiel | Effekt |
|---|---|
| Glutmond | Inferno +10 %, Frost −10 % |
| Stiller Spiegel | Astral +10 %, Tempest −10 % |
| Wurzelkrone | Heilung +10 %, Flüche −10 % |
| Sanduhr des Wanderers | Laufzeiten aller Effekte +1, Chronos +10 % |
| Sternenlose Nacht | keine Konstellation (neutral) |

Konstellationen sind Content (je Arena eine gewichtete Liste); Boni max. ±15 %.

## 6 · Siegel & Bannkreise

Statt generischer Buffs:
- **Siegel** verstärken den **nächsten passenden** Zauber (z. B. „Siegel der Glut: nächster
  Inferno-Zauber +25 % Schaden“). Ein Siegel pro Ziel und Schule, verfällt nach X Runden.
- **Bannkreise** reduzieren eingehenden Schaden **einer Schule** (z. B. „Bannkreis gegen Sturm:
  −30 % Tempest-Schaden, 3 Runden“). Maximal zwei Bannkreise gleichzeitig pro Ziel.

## 7 · Effekt-Bausteine

Karten sind Listen **validierter Bausteine** – kein frei ausführbarer Code. Jeder Baustein hat ein
JSON-Schema (Ziel, Werte, Dauer, Bedingung).

| Baustein | Wirkung |
|---|---|
| `damage` | Direktschaden einer Schule |
| `heal` | Direktheilung |
| `dot` / `hot` | Schaden/Heilung über Zeit |
| `shield` | absorbiert Schaden bis zu einem Wert |
| `ward` | Bannkreis gegen eine Schule (prozentual) |
| `sigil` | Siegel für den nächsten passenden Zauber |
| `curse` | Schwächung (z. B. −Schaden, −Heilung erhalten) |
| `drain` | Schaden, ein Anteil heilt den Wirker |
| `summon` | Beschwörung mit eigenen Werten und Aktion |
| `cleanse` | entfernt negative Effekte |
| `counter` | reagiert auf eine Bedingung (z. B. nächster erhaltener Treffer) |
| `modify_duration` | verlängert/verkürzt Effekte (Chronos-Kern) |
| `energy` | Essenz gewinnen/entziehen (begrenzt; im Code `essence`) |
| `draw` | Karten ziehen |

Ziele: `self`, `ally`, `enemy`, `all_allies`, `all_enemies`, `random_enemy`. Bedingungen: z. B.
`target_has_effect`, `resonance_at_least`, `hp_below_pct`.

Beispielkarte (Schema-Entwurf):

```json
{
  "key": "inferno.glutpfeil", "school": "inferno", "rarity": "common",
  "cost": { "energy": 2, "mana": 0 }, "accuracy": 90,
  "effects": [
    { "type": "damage", "target": "enemy", "base": 70 },
    { "type": "dot", "target": "enemy", "base": 15, "duration": 2,
      "condition": { "resonance_at_least": 1 } }
  ]
}
```

Der Kartensatz eines laufenden Kampfes wird beim Start **eingefroren**: Die Definitionen stehen als **Snapshot im Kampfzustand** (`combat_sessions.state`, Prüfsumme `content_hash`), nicht als Verweis auf eine Versionstabelle (`spell_version_id` gibt es nicht). Ein Deployment mit neuen Zauberwerten verändert laufende Kämpfe nicht und bricht sie nicht ab.

**Dauerhafte Startstatus (Marker, Stand M3-B):** Feuergeist (Verbrennung), Frostling (Unterkühlt), Schattengeist
(Umbra-Schleier) und Runengolem (Zeitrunen) tragen ihren Status dauerhaft als Reaktionsmarker (Wert 0, läuft nicht
ab). Fehlt er (Reinigung, Ablauf einer fremden Instanz desselben Status), kehrt er zum nächsten Rundenbeginn zurück.
**Abklingzeit nach einer Reaktion:** Verbraucht eine Elementarreaktion den Status (den Marker oder eine Spielerinstanz
desselben Status), kehrt der Marker erst nach **2 vollen Runden** zurück – Verbrauch in Runde R, wieder da zu Beginn
von Runde R + 3 (`StatusEngine::MARKER_REARM_ROUNDS`, Zustand `markerRearm` am Teilnehmer). Sonst löste eine
1-Essenz-Karte die Partnerreaktion jede Runde aus. Eine eigene Anwendung des Status (z. B. Glutfunke) ist jederzeit
möglich und kann sofort wieder reagieren.

## 8 · Formeln (ganzzahlig, mit Caps)

Alle Rechnungen in Ganzzahlen; Division ganzzahlig, abgerundet, Zwischenergebnis nach jedem Faktor.

```
schaden = basis
        × (100 + schulschaden + resonanz + siegel + konstellation + kreis) / 100
        × (100 − min(60, max(0, resistenz − durchdringung))) / 100
```

- `kreis`: Schulen-Kreis-Modifikator (±15, BALANCING.md §3); je Paarung genau einmal – nur auf Schaden von Charakteren, Gegnerschaden ohne Kreis (M3-C Task 6, §11).
- **Resistenz** effektiv ≤ **60 %**.
- **Kritisch:** Wurf 1–100 ≤ `min(50, critChance) − blockChance` → Schaden × 150 / 100.
  Krit-Chance ≤ **50 %**.
- **Treffer:** Wurf 1–100 ≤ `kartenGenauigkeit + genauigkeitsStat`, gekappt auf 5–100.
- **Heilung:** `basis × (100 + heilbonus + resonanz) / 100`, Heilbonus ≤ 100.
- **Summe der additiven Boni** vor Resistenz ≤ +150 (verhindert Multiplikator-Explosion).
- Zufall ausschließlich aus dem Kampf-Seed (verschlüsselt gespeichert, `seed_enc`) –
  reproduzierbar für Simulation und Support.

## 9 · Ohne Daemon: lazy Auflösung

- Es gibt keinen Dauerprozess. Die Auflösung einer Runde wird **von der ersten schreibenden Anfrage** ausgelöst,
  die feststellt, dass die Deadline abgelaufen ist (Solo: eine Aktion löst sofort auf). `GET combat/state` schreibt nichts und holt nichts nach.
- **Ein Resolver gewinnt:** `SELECT … FROM combat_sessions WHERE id = ? FOR UPDATE` plus Prüfung von
  `state_version`. Wer die Sperre erhält und die erwartete Version sieht, löst auf, schreibt
  Zustand, Ereignisse und ggf. Belohnungen in **einer** Transaktion und erhöht `state_version`.
  Alle anderen erhalten danach den neuen Zustand.
- **Cron** (`cron:run`, optional) räumt verwaiste Kämpfe auf (`CombatRecovery::sweep`, siehe Abschnitt 15.3). Es gibt **kein** `combat/poll`; der Client liest mit `GET combat/state?since=<seq>`.

## 10 · Idempotenz, Validierung, Wiederverbindung

Aktion des Clients:

```json
POST /api/v1/combat/action   Kopf: Idempotency-Key: <uuid v4>
{ "combatRef": "uuid", "round": 4, "expectedVersion": 17,
  "action": "cast", "cardInstance": "c-4", "targetSlot": 1 }
```

- Abgelehnt, wenn Runde oder Version nicht passen, die Karte nicht auf der Hand ist, Ressourcen
  fehlen oder das Ziel ungültig ist. Besitz wird über die Sitzung geprüft.
- `combat_actions` hat den Primärschlüssel `(combat_id, round, slot)`, und
  der Kopf `Idempotency-Key` (Tabelle `combat_idempotency`) sorgt dafür, dass doppelte Requests das gespeicherte Ergebnis liefern.
- **Reconnect:** `combat/state` liefert den vollständigen Zustand + alle Ereignisse seit
  `since` (`GET combat/state?since=<seq>`). Der Client spielt fehlende Ereignisse verkürzt nach.
- Verpasste Runden = Passen; keine automatische Niederlage bei Verbindungsverlust.
- Anti-Cheat-Signale: unmögliche Aktionen, Reaktionszeiten unter Schwelle (nur Meldung an Staff).

## 11 · Darstellung

- Arena als Phaser-Szene `BattleScene` im selben Spielobjekt wie die Welt; Kartenhand, HUD und Ergebnis in React
  über der Leinwand (`client/src/battle/ui/*`: `CardHand`, `SpellCard`, `CardDetail`, `BattleHud`, `TurnTimer`,
  `EssenceCrystals`, `BattleResult`, `EmergencyExit`). Aufbau im Einzelnen: `ARCHITECTURE.md`, „Implementiert (M3-C)“.
- Animationsgeschwindigkeit 1× / 2× / Kurz (Einstellungsmenü, im Kampf über ein Zahnrad, M3-C Task 26); „Reduzierte
  Bewegung“ ersetzt Bewegung durch Blenden, ohne Information zu entfernen. Grafikprofile Niedrig/Hoch/Ultra filtern
  nur Effekte, nie Zahl, Statussymbol oder Text.
- Konstellationswechsel und Resonanzstufe sind immer als Text sichtbar, nicht nur als Effekt.
- Choreografien sind Daten (`client/src/battle/vfx/<zauberschlüssel>.json`, Schema `schema.json`): alle 24 Zauber
  haben eine eigene Datei (M3-C Task 23), Gegnerzauber laufen über `_fallback.json`. Grund- und Zweitzauber sind
  kleiner als Signaturzauber (voll ≤ 2 s, keine Beschwörung, kein Arenalicht, keine Kamerafahrt; `spellFx.ts`).
- Elementarreaktionen haben eine eigene Inszenierung `vfx/reaction.<schlüssel>.json` (Schlüssel aus
  `content/reactions.json`). Der Planer (`eventPlayer.ts`) spielt sie ab dem Ereignis `reaction` innerhalb der Gruppe des
  auslösenden Zaubers; Schaden, Ausbreitung, Betäubung und Dauerverschiebung der Reaktion erscheinen mit ihrem
  Treffermoment. Wirker und Ziel stammen aus der Payload (`contributors[0]`, `target`).
- Bedingte Schritte (`params.when`): ein Schritt läuft nur, wenn in seinem Abschnitt (Zauber bis zur ersten Reaktion,
  bzw. Reaktion bis zur nächsten) ein passendes Ereignis steht – z. B. Betäubungssterne nur, wenn die Kristallentladung
  per Seed tatsächlich betäubt hat. Der Client erfindet dabei nichts: ohne Ereignis kein Schritt, die Information selbst
  zeigt weiter das informationstragende Element des Ereignisses. Geprüfte Felder: `key`, `reason`, `effect`, `side`.
  Arkane Finsternis zeichnet die verschluckten Stärkungen (`eclipse` mode `purge`) nur bei `status_expire`
  {reason: reaction}; Raumzeitbruch zeichnet die Dauerpfeile je Seite (`skew_marks` mode `debuff`/`buff`) nur bei
  `status_tick` {effect: modify_duration, side} dieser Seite.

## 12 · Umfang der Alpha

Solo-PvE, Koop 2–4, Bossphasen (Phasenwechsel bei HP-Schwellen); PvP 1v1 ab M9.
Karten: **24 Zauber in M3** (je Schule Grundzauber, zweiter Zauber, Signaturzauber), weitere in M4.

## 13 · Abnahmekriterien M3 (Server: umgesetzt, Stand M3-B; Client: M3-C)

Client (M3-C): Vitest für Planung, Choreografie-Parser, Ereignisabdeckung je Profil, Store und Abgleich; Playwright
für Kampfstart, Übergang, Karten- und Zielwahl auf sechs Viewports, alle Signaturzauber, alle vier Reaktionen bis zum
Sieg, Boss über die Testinhaltswurzel, Sieg/Niederlage/Flucht, Wiederverbindung, App-Wechsel, zweiter Tab und
Asset-Ausfälle (Abdeckungsmatrix `TESTING.md`) – alles **Browser-Emulation**, keine echten Geräte.

Server:

- PHPUnit-Tests für jede Formel und jeden Baustein, inkl. Caps und Rundung.
- Integrationstests: parallele Anfragen (`HttpRaceTest`) lösen genau einmal auf; Belohnung genau einmal; Timeout;
  Reconnect mit `since`; doppelter `Idempotency-Key` (Kopf).
- `sim:combat` liefert reproduzierbare Ergebnisse bei gleichem Seed.

## 14 · Schnittstellen aus M2 (Implementiert, Task 13 der M2-Quality-Runde)

(Stand M2, historisch; seit M3-B gibt es Engine, Endpunkte und Belohnungen, siehe §15 und `API.md`.) M2 legte nur die Andockpunkte für M3 an: keinen Kampf, keine Kampf-Engine, keinen Endpunkt und keine
Belohnung.

**Kartenobjekte (Tiled, `tools/content/build-maps.mjs` → `content/maps/*.json`)**

| Objekt | Form | Eigenschaften | Server | Client |
|---|---|---|---|---|
| `combat_zone` | Rechteck | `zoneKey` (eindeutig je Karte), `minLevel` (≥ 1), `enemyGroup` | `MapGrid::$combatZones[zoneKey] = {x, y, w, h, minLevel, enemyGroup}` | `MapData.combatZones: {key, x, y, w, h, minLevel, enemyGroup}[]` |
| `enemy_spawn` | Punkt | `enemyKey`, `zoneKey` (muss eine Zone derselben Karte sein und darin liegen) | `MapGrid::$enemySpawns[name] = {x, y, enemyKey, zoneKey}` | `MapData.enemySpawns: {name, x, y, enemyKey, zoneKey}[]` |

Koordinaten in Kacheln wie bei Portalen. Der Kartengenerator bricht ab, wenn ein Spawn keine Zone hat, außerhalb
seiner Zone liegt oder eine Übungspuppe nicht mittig auf einer Puppenkachel steht (und umgekehrt).

**Trainingsarena:** Zone `arena.training` (Geländerring 4|4, 16×10, `minLevel` 1, `enemyGroup` `training_dummies`) mit
vier Übungspuppen (`enemyKey` `training_dummy`: `dummy_nw` 6.5|6.5, `dummy_ne` 17.5|6.5, `dummy_sw` 6.5|11.5,
`dummy_se` 17.5|11.5). Jede Puppe steht auf einer eigenen Blockkachel `dummy` (Zeichen `D`, nicht begehbar), damit
Server und Client dieselbe Kollision kennen; gezeichnet wird sie prozedural (`textures.ts`). Die Puppen liegen
nicht auf Portalen, nicht in Gesprächs- oder Wanderbereichen und nicht in Reichweite einer Entdeckung
(`client/src/game/combat.test.ts`). Neben einer Puppe (≤ 1,6 Kacheln, `reach.ts` `ENEMY_RANGE`) bietet der
Interaktionsknopf „Untersuchen: Übungspuppe“ an (Vorrang Gespräch → Entdeckung → Puppe → Durchgang). Die Figur wendet
sich der Puppe zu (`SceneHandle.interactAt`), das HUD zeigt ehrlich **„Übungskämpfe folgen mit M3.“** – ohne
Serveranfrage.

**Kampfzustand (`backend/src/Domain/Combat/CombatState.php`, Tabelle `character_combat_state`, Migration 0005; seit M3-A `state_version` und idle-Zeile je Figur, Migration 0006)**

- `isInCombat(int $characterId): bool` – nur lesend; eine **fehlende Zeile gilt als `idle`**. Kein GET legt Zeilen an.
- `enter(int $characterId, string $combatRef, array $returnPos): void` – `$returnPos = {map, x, y}`. Legt die Zeile an
  bzw. setzt sie auf `in_combat` und speichert Kampfreferenz und Rückkehrposition. Läuft schon ein Kampf: `409
  in_combat` (der laufende bleibt unverändert). Ungültige Referenz (`[a-z0-9_.:-]{1,64}`), Karte
  (`[a-z0-9_.]{1,48}`) oder Koordinate (endlich, 0 … 9999,999): `\InvalidArgumentException`.
- `leave(int $characterId): array` – liefert die gespeicherte Rückkehrposition `{map, x, y}` und setzt die Zeile auf
  `idle` (alle Felder `NULL`). Ohne laufenden Kampf (keine Zeile oder `idle`): **`409 not_in_combat`**
  (`HttpException`). `leave` schreibt die Position **nicht** nach `character_positions`; das entscheidet der
  Aufrufer beim Kampfende (seit M3-A erledigt `CombatGate::finish` dies in derselben Transaktion).
- **Kein HTTP-Endpunkt** ruft `enter`/`leave` auf (`CombatStateTest::testNoHttpEndpointStartsOrEndsCombat`): Nichts,
  was ein Client schickt, kann in M2 einen Kampf beginnen.

**Welt im Kampf (`WorldService`)**: `sync`, `portal`, `talk`, `choose`, `discover`, `arrival-complete` und
`prolog-complete` antworten mit **`409 in_combat`**, geprüft vor jeder Bewegungsprüfung – die Position bleibt unverändert, und wiederholte
Sync-Anfragen im Kampf sind kein Verstoß (kein Eintrag in `anti_cheat_events`). `GET /world/state` bleibt
erreichbar (Wiederverbinden) und liefert `combat: { status: "idle" | "in_combat" }`; eine Kampfoberfläche dafür
gibt es noch nicht. Auch die Ankunftsplatzierung (Figur ohne `arrival_seen` → Ankunftspunkt des Akademieplatzes)
entfällt im Kampf: `GET /world/state` verändert die Position einer Figur im Kampf nie.

**Wettlauf Kampfbeginn gegen Welt-Schreibzugriffe – geschlossen in M3-A (17.12.2026, KNOWN_ISSUES Nr. 28):** Die frühere
Lücke (Kampfprüfung ohne Sperre vor der Welt-Transaktion) besteht nicht mehr. Seither gilt überall die
**Sperrreihenfolge `character_combat_state` → `combat_idempotency` (nur die Zeile desselben Charakters, über `IdempotencyStore::once`) → `character_positions` → `combat_sessions` → `combat_participants`/Belohnungstabellen**
(nicht mehr „Position zuerst“):

- `CombatLock::acquire(charId)` sperrt als **erste** Anweisung jeder schreibenden Transaktion die Kampfzeile
  (`SELECT … FOR UPDATE`; fehlt sie, wird eine idle-Zeile angelegt). Alle schreibenden Weltpfade (`sync`, `portal`,
  `talk`, `choose`, `discover`, `prolog-complete`, `arrival-complete`, `moveFirst`) rufen es über `WorldService::lockWorld`
  auf und antworten im Kampf mit `409 in_combat`; `GET /world/state` schreibt nichts.
- `CombatState::enterLocked(charId, ref, returnPos, expectedVersion)` und `leaveLocked(charId, ref)` setzen den Zustand
  innerhalb dieser Sperre und erhöhen `state_version` (veraltete erwartete Version → `409 stale_state`, fremde
  Referenz → `409 combat_mismatch`). Die Rückkehrposition stammt aus der unter der Sperre gelesenen Positionszeile.
  `enter`/`leave` bleiben als Hüllen mit eigener Transaktion.
- Der Kampfbeginn läuft über `CombatGate::begin`: `acquire` → `IdempotencyStore::once` (Schlüssel an Charakter,
  Endpunkt und Inhalts-Hash gebunden, 24 h, Antwort gespeichert; gleicher Schlüssel + Inhalt → gleiche Antwort,
  sonst `422 idempotency_conflict`) → idle-Prüfung → `lockPosition` → `ChallengeRules` (Zone, Abstand ≤ 2,2, Stufe, Flags,
  Abklingzeit) → Sitzungsfabrik → `enterLocked`. `CombatGate::finish` löst den Kampf und schreibt die Rückkehrposition.
  Ein hängender Kampf lässt sich per `php backend/bin/arcantis combat:release <characterId>` lösen.
- Belege: `CombatLockTest`, `CombatGateTest`, `IdempotencyStoreTest`, `ConcurrencyTest` (echte Prozesse mit eigener
  Datenbankverbindung, je 20 Wiederholungen: genau ein Ausgang, 0 Deadlocks). Details `ARCHITECTURE.md` ADR-13/14.

**Stand M3-B (18.12.2026):** Engine, HTTP-Endpunkte (`API.md`) und Recovery mit echten Sitzungen (Abschnitt 15.3) existieren; die Wächter-Aufgabe aus KNOWN_ISSUES Nr. 44 ist erledigt (Sperrreihenfolge wird erzwungen). Der Text dieses Absatzes beschreibt den Stand M3-A; Testgrenzen laut KNOWN_ISSUES Nr. 28: Erkennung
einer fehlenden Sperre je Lauf nur etwa zwei Drittel, `lockPosition` ist öffentlich und nur dokumentiert (nicht
erzwungen) „nach `acquire`“ zu verwenden, die Entdeckungs-Transaktion mit Flag-Schreibzugriff wird von der Gegenprobe
nicht erfasst. Jede neue Schreibroute muss `CombatLock::acquire` zuerst aufrufen.

Belege: `CombatStateTest` (Migration up → down → up, fehlende Zeile = idle ohne Schreibzugriff, 409 `in_combat` für
alle sieben Aktionen, kein Anti-Cheat-Eintrag, `leave` mit Rückkehrposition und freigegebener Bewegung,
`not_in_combat`, doppeltes `enter`, ungültige Eingaben, CASCADE, keine Ankunftsplatzierung im Kampf), `MapGridTest` (Parser, Arena-Zone),
`combat.test.ts` (Parser, Platzierung, Interaktion), `world.spec.ts` „Trainingsarena“ (Desktop + 844×390
**simuliert**).


## 15 · Stand M3-B: Umgesetzte Regeln und Abweichungen vom Entwurf

Serverseitig implementiert in `backend/src/Domain/Combat/` (Engine `Engine/*` rein und ohne Datenbank, Uhr oder äußeren Zufall; Dienst `CombatService`; Recovery `CombatRecovery`). Der Client sendet nur `cardInstance`, `targetSlot`, `action`; Werte stammen aus den Serverinhalten (`content/spells`, `content/enemies.json`, `shared/data/combat.json`). **Getestet** ist die Serverseite (PHPUnit, `sim:combat`); eine Client-Darstellung gibt es nicht.

### 15.1 Regelauslegungen (verbindlich, so implementiert)

- **Betäubung** zählt übersprungene Aktionen: eine betäubte Figur setzt aus, und jede ausgesetzte Aktion verbraucht eine Dauer. Bedingungen eines Zaubers (`target_has_effect`, `resonance_at_least`, `hp_below_pct`) werden **zu Beginn des Wirkens** ausgewertet, nicht je Effekt neu.
- **Ein Trefferwurf je Zauber.** Ein Zauber ohne lebenden Gegner **verpufft vollständig**, einschließlich seiner Selbstwirkungen.
- **Ruling 5 (Fehlschlag):** Ein Fehlschlag streicht nur die auf Gegner gerichteten Effekte; Selbstheilung, Schild und Essenzgewinn derselben Karte wirken weiter.
- **Wildfeuer und Verbrennungsstapel:** Durch Wildfeuer verbreitete Verbrennungsstapel können im selben Zauber eine spätere Wildfeuer-Reaktion speisen (begrenzt durch Stapelgrenze 3 und das Ereignisbudget von 32).
- **Entzug/Lebensraub** heilt aus **absorbiertem plus LP-Schaden** (nicht nur LP-Schaden).
- **Gegnerprofil ist eine Liste** (`content/enemies.json`: ein Gegner = mehrere Aktionsprofile, nicht ein einzelnes).
- **Gegner-KI wählt zum Auflösungszeitpunkt**, nicht zu Rundenbeginn (**Abweichung von Spec 7.3**). Folge: Ein Kartentausch des Spielers kann den Zufallsstrom der KI verschieben (der Zufall ist ein einziger Seed-Strom).
- **Ruling 14 + 42 – Marker:** Die dauerhaften Startmarker (Wert 0, siehe Abschnitt 7) werden von einer Reaktion verbraucht und kehren erst nach **2 vollen Runden** zurück (`StatusEngine::MARKER_REARM_ROUNDS`).
- **Ruling 17:** Alle öffentlichen Engine-Methoden sind **atomar**: Wirft eine, wird der Zustand vorher wiederhergestellt.
- **Resonanz:** In M3 gilt nur der Wirkungsbonus +8/+16/+24 % je Wirker (Abschnitt 4). Der **Zusatzeffekt der Schule auf Stufe 3** aus dem ursprünglichen Entwurf (z. B. „Inferno: Verbrennung +1 Runde“) ist **nicht implementiert**.
- **Reihenfolge der Statusauflösung:** Auslöser → Priorität → Slot → Einfügereihenfolge; Tiefe > 2 bricht ab, höchstens 32 Ereignisse je Aktion, **Reaktionen lösen keine Reaktionen aus**. Verworfene Statuswirkungen und verfallende Ankündigungen sind **nicht still**: siehe die Ereignisse `status_resist` und `announce_cancel` in Abschnitt 15.5.
- **Reaktionen** (genau vier, andere Paare ausgeschlossen, der auslösende Status wird verbraucht): Wildfeuer (Inferno + Nature), Kristallentladung (Frost + Tempest; Betäubung mit Seed-Chance), Arkane Finsternis (Umbra + Celestial; reinigt Buffs, Lebensraub), Raumzeitbruch (Astral + Chronos; Schwächungen +1, Stärkungen −1, plus Schaden). Werte `BALANCING.md` §8.4.
- **Essenz ansparen:** Wer eine Runde aussetzt, behält seine Essenz (Hinweistext für M3-C, Ruling 27: „Essenz ansparen“).
- **Zeitschranken:** Entscheidung 30 s plus Abspielzugabe (`animationGraceMs`, aus den Ereignissen geschätzt, max. 12 000 ms); Frist verpasst = `pass`; zwei Fristen in Folge ohne Aktion → `paused`; 24 h pausiert → `aborted` ohne Belohnung; höchstens 2 nachgeholte Runden je Anfrage.
- **Karte tauschen:** vor der Aktion, 1× je Runde, 3× je Kampf, verbraucht keine Aktion, ressourcenneutral (Karte unter den Stapel, oberste ziehen). `mercy_draw`: Hat die Hand zu Rundenbeginn keine spielbare Karte, wird eine Karte mit Kosten ≤ verfügbarer Essenz aus dem Stapel nachgezogen, falls vorhanden.
- **Boss „Vergessener Wächter“ (The Forgotten Guardian):** drei Phasen (Versiegelt 100–70 % mit Runenschild 75 %, Erwacht 70–35 % mit zwei Kristallen, Zorn des Archivs < 35 % mit Urteil der Ewigkeit alle 2 Runden, eine Runde vorher angekündigt); Schaden endet an der Schwelle, Überschuss verfällt, jeder Übergang genau einmal (+3 Essenz); `CHECK_RESULT` prüft zuerst die Spielerseite. **Beide Seiten fallen in derselben Runde = `defeat`**, keine Belohnung. Voraussetzung Stufe ≥ 3 und Meilenstein `tutorial.combat`.
- **Boss-Normalangriffe treffen mit 60 %** (M3-C Task 5, ersetzt Ruling 47; weniger Schaden je Treffer, Urteil 96 @ 75 %, BALANCING §10); **Kreis genau einmal je Paarung** (M3-C Task 6, hebt Ruling 48 auf): Kreisschaden nur für Schaden von Charakteren, nicht für Gegner und Beschwörungen (`Formulas::circleOnce`); Feuergeist, Bücherwurm, Schattengeist und Frostling greifen elementar an (BALANCING §11). **Schulwähler von Resistenz/Verwundbarkeit** (Ruling 9): eine Schule = nur diese; `elemental` = die acht Schulen des Kreises, nicht `neutral`; `all` = jede Schadensschule einschließlich `neutral`; Schaden ohne Schule (Reaktionen, Verbrennung, Fluch) berührt keiner. Kristallschild nutzt `elemental` (25 %, Schild 62): gegen die vier Elementargegner Schild und Resistenz, gegen neutrale Angriffe (Boss, Urteil) nur der Schild. Kein M3-Zauber vergibt eine Resistenz gegen eine einzelne Schule.

### 15.5 Ereignisse `status_resist` und `announce_cancel` (M3-C)

Beide zählen wie jedes Ereignis gegen das Budget von 32 je Aktion, verbrauchen **keinen** Zufall und stehen in `EventLog::TYPES`. Sie ändern keine Regel, sie melden nur, was bisher still wegfiel.

| Ereignis | Payload | Erzeugt, wenn |
|---|---|---|
| `status_resist` | `{target: int, status: string, reason: 'immune' \| 'depth_guard'}` | `immune`: Betäubung trifft ein Ziel mit Betäubungsimmunität (der Status wird nicht angewendet). `depth_guard`: eine Statuswirkung läge tiefer als `maxEffectDepth` (2) und wird verworfen. |
| `announce_cancel` | `{source: int, spell: string, reason: 'source_defeated' \| 'stunned' \| 'phase_change' \| 'not_castable'}` | Ein angekündigter Schlag (`announce`) entfällt: `source_defeated` (Wirker gefallen, bevor er schlägt, oder schon gefallen, als der Schlag fällig war), `stunned` (Wirker betäubt in der Schlagrunde; gilt auch für das Urteil der Ewigkeit), `phase_change` (der Boss wechselt die Phase, während ein von der KI angekündigter Schlag aussteht; der Schlag verfällt dann tatsächlich), `not_castable` (der Schlag ist fällig, aber nicht ausführbar: angekündigte Karte nicht mehr auf der Hand, nicht bezahlbar oder ohne gültiges Ziel – die KI wählt dann eine andere Aktion; seit dem Fix-Durchgang nach dem M3-C-Abschlussreview, vorher verfiel er still). Unbekannte Gründe zeigt der Client als „Angriff abgebrochen“. |

`announce_cancel` löscht zugleich die Merkung der Ankündigung (`participants[].announce` in `CombatView` verschwindet). Der Client zeigt „immun“ bzw. „Angriff abgebrochen“ aus diesen Ereignissen; `animationGraceMs` rechnet je 300 ms ein. Nicht gemeldet wird weiterhin: Stapelregeln `ignore`/`max`, das Verhindern von Reaktionen in Reaktionen und das Ende des Kampfes (kein Abbruchereignis, wenn der Kampf entschieden ist).

### 15.2 Sperrreihenfolge (vollständig)

`character_combat_state` → `character_positions` → `combat_sessions` → `combat_participants`/`combat_actions`/`combat_events` → **`characters`** (Zeile der eigenen Figur) → `character_spawn_cooldowns` → Belohnungstabellen (`combat_rewards`, `character_wallets`, `character_wallet_ledger`, `character_spells`, `character_milestones`, `character_flags`).

**Wo `characters` steht (Fix-Welle, Ruling 50):** Beim Kampfende sperrt `CombatGate::finish` die Charakterzeile per `UPDATE characters SET map_key …` exklusiv – **vor** dem Belohnungsdienst (`CombatService::finishIfDecided` → `CombatGate::conclude` → `finish`, erst danach `RewardService`). Das `SELECT … FOR UPDATE` in `RewardService::addXp` liest also eine bereits gehaltene Sperre; es gibt keine späte S→X-Aufwertung. Alle Weltpfade nehmen dieselbe Reihenfolge (`character_combat_state` → `character_positions` → `UPDATE characters`). `anti_cheat_events` wird per `INSERT … SELECT … FROM characters` geschrieben (gemeinsame Sperre der Charakterzeile, immer nach der Sitzung). `characters` wird **bewusst nicht** vor der Kampfzeile gesperrt – das kehrte die Reihenfolge aller Weltpfade um. Verbleibende Deadlocks mit Pfaden ohne Kampfzeile (z. B. gemeinsame Fremdschlüssel-Sperren) löst die 1213/1205-Wiederholung in `Database::transaction`; deshalb fängt keine Auffang-Regel `\PDOException` ab (`CombatRecovery::mustPropagate`).

**Genau-einmal-Tore (Ruling 50):** `combat_rewards`, `character_milestones`, `character_spells`, `character_flags` und `combat_participants` werden mit `INSERT … ON DUPLICATE KEY UPDATE <pk> = <pk>` geschrieben, nicht mit `INSERT IGNORE`; `rowCount()` 1 = neu, 0 = schon vorhanden (MariaDB ohne `CLIENT_FOUND_ROWS`, `Database::connect` setzt `PDO::MYSQL_ATTR_FOUND_ROWS` nicht; geprüft in `RewardServiceTest::testOnDuplicateKeyRowCountSemantics`). Fremdschlüssel-, CHECK- und Längenfehler werfen deshalb, statt als „schon erledigt“ zu gelten (`testForeignKeyFailureSurfacesInsteadOfAlreadyDone`). `combat_idempotency` wird **nur als Platzhalterzeile desselben Charakters** innerhalb von `IdempotencyStore::once`, **nach** der Kampfzeile, gesperrt. Ein Wächter (`CombatLock`) erzwingt „Kampfzeile gehalten“ für `lockPosition` und `finish`. **Bekannte Ausnahme:** `grantTutorial` schreibt den Meilenstein vor `combat_rewards` (Task 8); sie ist dokumentiert und nicht behoben (KNOWN_ISSUES Nr. 52).

### 15.3 Recovery ohne Dauerprozess

- `CombatRecovery::sweep` (aus `cron:run`, höchstens **50** Kämpfe je Lauf) und `CombatRecovery::checkCharacter` (eigene Transaktion **vor** jedem schreibenden Kampfaufruf, Ruling 35; zusätzlich im Hook von `WorldService::lockWorld`).
- Abbruchgründe (`aborted`): `inactive`, `combat_invalid` (im Ereignis `result` als `reason: "invalid"` gespeichert), `character_deleted` (**ohne** Anti-Cheat-Eintrag, Ruling 34) und `operator_release` (`php backend/bin/arcantis combat:release <characterId>`, bricht seit M3-B auch die Sitzung ab).
- ~~**Ruling 22:** Wird ein Sieg erst durch die Cron-Recovery erreicht, endet er als `victory` **ohne Belohnung**.~~ **Ersetzt durch Entscheidung E1 (M3-C Task 3):** Der Cron-Sieg endet als `victory` (Abklingzeit wie immer), die Recovery schreibt weiterhin **keine** Belohnung, markiert die Sitzung aber `reward_pending = 1`. Die nächste **eigene** schreibende Anfrage des Spielers (jeder Kampf-POST, jede schreibende Weltanfrage über den Haken in `WorldService::lockWorld`) zahlt sie in ihrer Transaktion über `CombatService::grantPendingRewards` → `RewardService` genau einmal aus; die Antwort trägt `rewardsGranted` (`API.md`). Recovery-Code kennt den Belohnungsdienst weiterhin nicht (`testRecoveryNeverWritesRewards`, `testRewardServiceOnlyReferencedByCombatService`).

**Fälle am Kampfende (Spec 14.5, Stand M3-C):**

| Fall | Erkennung | Ergebnis | Belohnung |
|---|---|---|---|
| Sieg im eigenen Kampf-POST | Engine meldet `victory` in `action`/`flee`/`resume`/`exchange` | `victory` | sofort in derselben Transaktion (`rewards` in der Antwort) |
| Sieg im eigenen POST, Belohnungsschritt scheitert (Programm-/Datenfehler, nicht `mustPropagate`) | Ausnahme hinter `SAVEPOINT combat_reward` | `victory`, `reward_pending = 1`, Logzeile `combat_reward_failed`, Antwort `rewardPending: true` | nichts halb geschrieben (Rücksprung zum Savepoint); ausstehend wie unten (Controller-Ruling 5) |
| Sieg beim Nachholen durch den Cron (Spieler abwesend) | `CombatRecovery::sweep`, Ergebnis `victory` | `victory`, `reward_pending = 1` | nächste eigene Anfrage zahlt genau einmal aus (`rewardsGranted`) |
| Ausstehende Vergabe scheitert erneut | Ausnahme hinter `SAVEPOINT combat_pending` | Anfrage läuft normal weiter (kein `500`), Logzeile `combat_reward_pending_failed` | bleibt ausstehend (KNOWN_ISSUES Nr. 60) |
| Niederlage / Flucht | Engine `defeat` / `fled` | `defeat` / `fled` | keine (kein Verlust) |
| Abbruch (`inactive`, `combat_invalid`, `character_deleted`, `operator_release`, `abandon`) | Recovery, Fehlerpolitik, Notausgang, CLI | `aborted` | keine, nie `reward_pending` (`testAbortedNeverPending`) |
| Datenbankfehler (`mustPropagate`) beim Speichern oder Belohnen | `\PDOException` (auch verpackt) | `500`, vollständiger Rollback, Kampf unverändert | keine; der Client wiederholt |

Sperrfolge der ausstehenden Vergabe: `character_combat_state` (Anfrage) → `character_positions` → `combat_sessions` (die gewonnene Sitzung `FOR UPDATE`, `reward_pending` erneut geprüft) → `characters` → Belohnungstabellen. Im Kampf-POST läuft sie vor dem Sperren der Sitzung der Anfrage; damit liegt dort eine zweite `combat_sessions`-Zeile **nach** `characters`. Das ist zyklusfrei, weil jede Transaktion, die Sitzungen oder Belohnungstabellen dieser Figur sperrt, zuerst ihre Kampfzeile hält (Anfragen derselben Figur reihen sich dort auf; `HttpRaceTest::testPendingRewardIsGrantedOnceUnderRace`).
- **Ruling 23:** Beschädigter Zustand → `aborted` + `anti_cheat_events` Art `combat_invalid`, HTTP `409 not_in_combat`. **Seit der Fix-Welle (I-1/I-2)** gilt das für **jede** unerwartete Ausnahme aus Laden, Nachholen und Engine (z. B. `TypeError`, `LogicException`, `RuntimeException`), im Kampf-POST wie im Sweep; der Bericht trägt dann `engineError` (Klasse, Meldung, Fundstelle), das Anwendungslog die Zeile `combat_engine_error`. Ausgenommen sind `\PDOException` (ein Deadlock muss die Wiederholung erreichen), `HttpException` und der Sperrfolge-Wächter `LogicException('lock_order')`. Engine-Grenzen (`RuleViolation` `event_budget`/`unknown_event_type`) sind im Bericht ebenfalls als `engineError` markiert (kein Betrugsverdacht). **Ruling 24:** pausiert > 24 h → `aborted` durch `checkCharacter`.
- **Ruling 36:** Der Cron wählt pausierte Kämpfe mit festem 24-h-Schnitt aus; die Entscheidung je Kampf nutzt die beim Start eingefrorene `abortPausedHours`. Folgen in beide Richtungen: **Unter 24 gesenkt** bricht der Cron solche Kämpfe erst nach 24 h ab (`checkCharacter` beim nächsten Kampf- oder Weltaufruf schon nach der eingefrorenen Frist). **Über 24 angehoben** wird ein Kampf ab 24 h ausgewählt, ist aber noch nicht fällig; er wird dann nicht abgebrochen, sondern mit angehobenem `updated_at` ans Ende der Reihenfolge gestellt, damit er das 50er-Fenster nicht dauerhaft belegt (Fix-Welle I-2, `testPausedFightWithFrozenHoursAbove24DoesNotBlockWindow`).
- `Console` hat optionale Konstruktorparameter `?Crypto` und `?Clock` (Tests).
- **Fehlerpolitik beim Speichern (M3-C Task 1):** Im Kampf-POST laufen `CombatRepository::save`, `finishIfDecided` (Kampfende, Belohnung) und `CombatView::for` hinter `SAVEPOINT combat_save`. Eine Ausnahme dort, die nicht unter `mustPropagate` fällt (z. B. `JsonException` „Inf and NaN cannot be JSON encoded“, `ValueError`, `TypeError`), springt zum Savepoint zurück – kein halb gespeicherter Zustand, keine halbe Belohnung; Anti-Cheat-Meldungen und der Idempotenz-Platzhalter von vorher bleiben – und bricht den Kampf über `abortInvalid` ab (`409 not_in_combat`, Bericht `combat_invalid` mit `stage: "save"` und `engineError`, Logzeile `combat_engine_error`, `engine_error = 1`). Das Kampfende ist eingeschlossen; **seit M3-C Task 3 (Controller-Ruling 5)** springt aber ein Fehler nur im Belohnungsschritt eines entschiedenen Sieges allein zum inneren `SAVEPOINT combat_reward` zurück: der Kampf bleibt `victory` mit `reward_pending = 1` statt als `combat_invalid` ohne Belohnung zu enden (Tabelle oben). `mustPropagate` prüft seit M3-C die gesamte `getPrevious()`-Kette; ein verpackter Datenbankfehler bleibt ein `500` mit vollem Rollback (eine verpackte Deadlock-Ausnahme wird dabei **nicht** wiederholt, weil `Database::transaction` nur die äußerste Ausnahme prüft).
- **Notausgang `POST combat/abandon` (Entscheidung E2):** nur der eigene Kampf, nur wenn `loadState` bzw. der Aufbau der Sicht scheitert oder `engine_error = 1`; sonst `409 not_abandonable` mit Zustand. Ergebnis wie ein Abbruch `combat_invalid` (Bericht `via: "abandon"`), Audit `combat.abandon` mit dem Konto als Akteur; idempotent (`combat.abandon`), Ratenklasse `combat`. Kein `checkCharacter` davor (es bräche den Kampf selbst ab, ohne Audit). `combat:release` schreibt den Audit-Eintrag `combat.release` (Akteur `NULL`, Grund `CLI` – Konvention aller CLI-Aktionen, z. B. `system.maintenance`).
- **Kein Kampf hält den Sweep an (Fix-Welle I-2, früher KNOWN_ISSUES Nr. 48):** Unerwartete Ausnahmen beim Nachholen brechen den Kampf als `combat_invalid` ab. Scheitert ein Kampf trotzdem (Datenbankfehler), wird seine Transaktion zurückgerollt, `combat_sweep_failed` geloggt und `updated_at` in einer eigenen kleinen Transaktion angehoben – er rückt ans Ende der Reihenfolge (`ORDER BY updated_at, id`), der nächste Lauf kommt zuerst an die übrigen Kämpfe (`testPoisonedFightsDoNotStallSweep`, `testFailingFightRotatesBehindHealthyOne`). Infrastrukturfehler (Datenbank) beim Speichern bzw. beim Kampfende im Kampf-POST bleiben ein `500` mit Rollback; Fehler dort, die aus dem Zustand stammen, brechen seit M3-C als `combat_invalid` ab (siehe „Fehlerpolitik beim Speichern“).

### 15.4 Belohnung, Niederlage, Flucht

Belohnung nur im Übergang zu `victory`, in derselben Transaktion – oder, wenn sie dort nicht gezahlt werden konnte (Cron-Sieg, gescheiterter Belohnungsschritt), als ausstehende Belohnung in der nächsten eigenen Anfrage (§15.3, E1) – (EP mit Stufenaufstieg, Gold nur mit Journalzeile `character_wallet_ledger.ref` UNIQUE, Zauberfreischaltungen, Flags/Meilensteine `tutorial.combat`, `boss.forgotten_guardian.first`); `combat_rewards(combat_id, character_id)` UNIQUE. Trainingspuppe wiederholt: höchstens 2 EP, 0 Gold. Abklingzeit nach Sieg 60 s, Puppe 0, Boss 600 s. Niederlage: keine Verluste, volle LP/Mana, Rückkehr zum Spawn `safe` bzw. Standard-Spawn der Karte, keine Abklingzeit. Flucht (außer Tutorial): sofort, ohne Belohnung und Strafe. Fehlercodes und Endpunkte: `API.md`; Tabellen: `DATABASE.md` (Migration 0007); Zahlen und Simulation: `BALANCING.md` §8–§9.
