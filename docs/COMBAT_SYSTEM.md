# ARCANTIS – Kampfsystem

> Status: Entwurf (Konzept) – Stand M1. Nichts hiervon ist über M1 hinaus implementiert, sofern nicht ausdrücklich vermerkt.

> **NICHT IMPLEMENTIERT.** Das gesamte Kampfsystem ist Planung für Meilenstein **M3 „The First
> Duel“** (Erweiterung auf alle Schulen in M4, Koop in M6, PvP in M9). Es gibt derzeit weder
> Kampf-Engine noch Kampftabellen noch Karteninhalte. Vorhanden sind nur UI-Bausteine zur
> Darstellung (`SpellCard`, `EnergyGems`, `ResourceBar`) auf der Designseite mit Beispieldaten.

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
| **Arkane Energie** | +1 pro Runde, Maximum 10. Talente/Ausrüstung können die **Startenergie** erhöhen, den Zuwachs aber nie multiplizieren. | *Wann* spiele ich einen großen Zauber? |
| **Mana** | Pool über den ganzen Kampf bzw. Dungeon-Run; regeneriert nicht automatisch pro Runde. | *Wie oft* kann ich mir starke Zauber leisten? |
| **Lebenspunkte** | aus Level und Schulprofil (BALANCING.md §1) | – |

Jede Karte kostet Energie (0–10) und optional Mana. Starke Zauber kosten beides.

## 3 · Rundenablauf (serverseitig autoritativ)

1. **Rundenbeginn:** Zustand `round = n`, `deadline = now + roundSeconds` (Standard 30 s,
   konfigurierbar pro Kampftyp).
2. **Effekte ticken:** DoT/HoT, Laufzeiten −1, Konstellation wechselt (falls angekündigt).
3. **+1 Arkane Energie** (max. 10).
4. **Ziehen bis Handgröße 6** aus dem Deck; leerer Ziehstapel → Ablage mischen, deterministisch
   per Kampf-Seed.
5. **Wahl:** Karte + Ziel **oder** „Passen“ **oder** „Karte verwerfen“.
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
| 3 (max.) | 4.+ Zauber in Folge | +24 % Wirkung, Zusatzeffekt der Schule (z. B. Inferno: Verbrennung +1 Runde) |

Ein Zauber einer anderen Schule oder eine Runde ohne Zauber setzt die Kette zurück. Resonanz ist
der wichtigste Koop-Anreiz: Gruppen stimmen Schulen und Reihenfolge ab.

## 5 · Arena-Konstellationen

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
| `energy` | Arkane Energie gewinnen/entziehen (begrenzt) |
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

Der Kartensatz eines laufenden Kampfes wird **versioniert gepinnt** (`spell_version_id`), damit
Content-Updates keine laufenden Kämpfe verändern.

## 8 · Formeln (ganzzahlig, mit Caps)

Alle Rechnungen in Ganzzahlen; Division ganzzahlig, abgerundet, Zwischenergebnis nach jedem Faktor.

```
schaden = basis
        × (100 + schulschaden + resonanz + siegel + konstellation + kreis) / 100
        × (100 − min(60, max(0, resistenz − durchdringung))) / 100
```

- `kreis`: Schulen-Kreis-Modifikator (Vorschlag ±15, BALANCING.md §3).
- **Resistenz** effektiv ≤ **60 %**.
- **Kritisch:** Wurf 1–100 ≤ `min(50, critChance) − blockChance` → Schaden × 150 / 100.
  Krit-Chance ≤ **50 %**.
- **Treffer:** Wurf 1–100 ≤ `kartenGenauigkeit + genauigkeitsStat`, gekappt auf 5–100.
- **Heilung:** `basis × (100 + heilbonus + resonanz) / 100`, Heilbonus ≤ 100.
- **Summe der additiven Boni** vor Resistenz ≤ +150 (verhindert Multiplikator-Explosion).
- Zufall ausschließlich aus dem Kampf-Seed (verschlüsselt gespeichert, `seed_enc`) –
  reproduzierbar für Simulation und Support.

## 9 · Ohne Daemon: lazy Auflösung

- Es gibt keinen Dauerprozess. Die Auflösung einer Runde wird **von der ersten Anfrage** ausgelöst,
  die feststellt, dass alle bestätigt haben oder die Deadline abgelaufen ist. Jeder `combat/poll`
  prüft das.
- **Ein Resolver gewinnt:** `SELECT … FROM combat_sessions WHERE id = ? FOR UPDATE` plus Prüfung von
  `state_version`. Wer die Sperre erhält und die erwartete Version sieht, löst auf, schreibt
  Zustand, Ereignisse und ggf. Belohnungen in **einer** Transaktion und erhöht `state_version`.
  Alle anderen erhalten danach den neuen Zustand.
- **Cron** (1×/min, optional) räumt verwaiste Kämpfe auf und löst abgelaufene Runden auf, falls
  niemand mehr pollt.
- Kampf-Polling 1 s nur während der Wartezeit auf die Auflösung, sonst adaptiv.

## 10 · Idempotenz, Validierung, Wiederverbindung

Aktion des Clients:

```json
{ "combatId": 123, "round": 4, "stateVersion": 17,
  "cardInstanceId": "c-88", "targetId": "e-2", "idempotencyKey": "uuid" }
```

- Abgelehnt, wenn Runde oder Version nicht passen, die Karte nicht auf der Hand ist, Ressourcen
  fehlen oder das Ziel ungültig ist. Besitz wird über die Sitzung geprüft.
- `combat_actions` hat Unique-Constraints auf `(combat_id, round, participant_id)` und
  `idempotency_key` – doppelte Requests liefern das gespeicherte Ergebnis.
- **Reconnect:** `combat/state` liefert den vollständigen Zustand + alle Ereignisse seit
  `lastEventSeq`. Der Client spielt fehlende Ereignisse verkürzt nach.
- Verpasste Runden = Passen; keine automatische Niederlage bei Verbindungsverlust.
- Anti-Cheat-Signale: unmögliche Aktionen, Reaktionszeiten unter Schwelle (nur Meldung an Staff).

## 11 · Darstellung

- Arena in Phaser; Karten/HUD in React (`SpellCard`, `EnergyGems`, `ResourceBar` existieren bereits
  als Komponenten).
- Animationsgeschwindigkeit 1× / 2× / Kurz; Modus „Reduzierte Effekte“ (gekoppelt an die
  Einstellung „Reduzierte Bewegung“).
- Konstellationswechsel und Resonanzstufe sind immer als Text sichtbar, nicht nur als Effekt.

## 12 · Umfang der Alpha

Solo-PvE, Koop 2–4, Bossphasen (Phasenwechsel bei HP-Schwellen); PvP 1v1 ab M9.
Karten: 16 in M3, 48 in M4 (6 je Schule).

## 13 · Abnahmekriterien M3 (geplant)

- PHPUnit-Tests für jede Formel und jeden Baustein, inkl. Caps und Rundung.
- Integrationstests: parallele Polls lösen genau einmal auf; Belohnung genau einmal; Timeout;
  Reconnect mit `lastEventSeq`; doppelte `idempotencyKey`.
- `sim:combat` liefert reproduzierbare Ergebnisse bei gleichem Seed.
