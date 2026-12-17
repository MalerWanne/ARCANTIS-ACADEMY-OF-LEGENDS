# M3-B – Kampf-Engine (Server) – Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ein vollständiges, serverautoritatives Solo-PvE-Kampfsystem in PHP: 24 Zauber, 15 Statuseffekte, 4 Elementarreaktionen, Resonanz, Gegner-KI, Boss „The Forgotten Guardian“, Kampftutorial (Serverseite), Belohnungen genau einmal, Recovery ohne Dauerprozess, HTTP-API, `sim:combat` – als Grundlage für Arena und Darstellung in M3-C/M3-D.

**Architecture:** Die Regeln liegen in einer **reinen** Engine (`Arcantis\Domain\Combat\Engine\*`, ohne Datenbank, Uhr und Zufall von außen), die einen serialisierbaren Kampfzustand und einen Seed-Zufall bekommt und Ereignisse erzeugt. Darüber liegt ein Dienst (`CombatService`), der in **einer** Transaktion in fester Sperrreihenfolge lädt, die Engine aufruft, speichert, Ereignisse anhängt und bei Sieg Belohnungen schreibt. HTTP ist dünn (`CombatController`); `sim:combat` nutzt dieselbe Engine. Der Client spielt in M3-C nur das Ereignisprotokoll ab.

**Tech Stack:** PHP 8.3 eigener Kern, MariaDB 10.6+/MySQL 8, PHPUnit, PHPStan Level 8. Keine neuen Abhängigkeiten.

**Spec:** `docs/superpowers/specs/2026-12-16-m3-first-duel-design.md` – Abschnitte 6.1–6.2, 7.1–7.10, 9.1–9.3 (nur Regeln und Serverteil), 9.7 (Server-Tests), **14.1–14.8 (haben Vorrang)**. Übergabe aus M3-A: `docs/PROGRESS.md` „Übergabe an M3-B“ und `docs/KNOWN_ISSUES.md` Nr. 44.

## Global Constraints

- Sprache in Spiel und Doku Deutsch, Bezeichner Englisch. Zaubernamen genau: Inferno „Glutfunke“, „Flammensturm“, „Ruf des Feuerwyrms“; Frost „Eissplitter“, „Kristallschild“, „Zorn des Frosttitans“; Tempest „Blitzschlag“, „Donnerkette“, „Auge des Sturms“; Nature „Lebensfunke“, „Heilende Wurzeln“, „Wächter des Weltenbaums“; Umbra „Schattenklinge“, „Seelenraub“, „Fluch der Finsternis“; Celestial „Lichtstrahl“, „Himmlischer Segen“, „Ruf des Sonnenphönix“; Astral „Sternenfunke“, „Kosmische Verzerrung“, „Sternenkatastrophe“; Chronos „Zeitimpuls“, „Zeitgefängnis“, „Zerbrochene Ewigkeit“ (je Schule: Grundzauber, zweiter Zauber, Signaturzauber).
- Server ist einzige Autorität. Zufall nur aus dem geheimen Kampf-Seed (`seed_enc`, mit `Crypto::encrypt`). Der Client sendet nur `cardInstance`, `targetSlot`, `action`; Kosten und Werte stammen ausschließlich aus Serverinhalten.
- SQL nur über `Database::run/one/all/scalar` mit Platzhaltern. Jede Migration `.up.sql` + `.down.sql` + Up/Down/Up-Test. Keine neuen Ränge. Kein `git stash`.
- Sperrreihenfolge überall: `character_combat_state` → `character_positions` → `combat_sessions` → `combat_participants`/`combat_actions`/`combat_events`/Belohnungstabellen (`combat_rewards`, `character_wallets`, `character_wallet_ledger`, `character_spells`, `character_milestones`, `character_flags`), `combat_idempotency` als Platzhalterzeile innerhalb von `IdempotencyStore::once` nach der Kampfzeile.
- Idempotenz für **alle** schreibenden Kampfendpunkte (`start`, `tutorial/start`, `tutorial/skip`, `resume`, `exchange`, `action`, `flee`) über `IdempotencyStore::once`; Kopf `Idempotency-Key` (UUID v4); gleicher Inhalt → gespeicherte Antwort, anderer Inhalt/Endpunkt → 422 `idempotency_conflict`.
- `GET combat/state` schreibt nichts. Nachgeholt wird nur durch `resume`, `action`, `flee`, `exchange` oder `cron:run`.
- Essenz: Start 2, +1 je Runde (Runde 1 inklusive → 3 verfügbar), Maximum 10, wird angespart. Kartenkosten 0–8, Signaturzauber 6–8. Mana nur für Signaturzauber und starke Heilungen, regeneriert im Kampf nicht, nach dem Kampf voll. Werte ganzzahlig, gedeckelt, nie negativ.
- Hand 5 Karten; leerer Ziehstapel → gemischte Ablage (Seed). Deck in M3: 12 Karten aus den freigeschalteten Zaubern, Signatur 1×, Rest gleichmäßig. Freischaltung: Stufe 1 eigener Grundzauber; nach Kampftutorial (oder Überspringen) Kristallschild, Lebensfunke und Grundzauber der Partnerschule; Stufe 2 zweiter Schulzauber; Stufe 3 Signaturzauber. Partnerschulen: Inferno↔Nature, Frost↔Tempest, Umbra↔Celestial, Astral↔Chronos.
- Karte tauschen: vor der Aktion, 1× pro Runde, 3× pro Kampf, verbraucht keine Aktion, ressourcenneutral (Karte unter den Ziehstapel, oberste ziehen). `mercy_draw`: keine spielbare Karte zu Rundenbeginn → eine Karte mit Kosten ≤ verfügbarer Essenz aus dem Stapel nachziehen, falls vorhanden.
- Eine verbindliche Aktion pro Runde: `cast` | `pass` | `flee`; Solo löst sofort auf. Entscheidungszeit 30 s plus `animationGraceMs` (aus den Ereignissen geschätzt, max. 12 000). Zeitüberschreitung = `pass`. 2 Fristen in Folge ohne Spieleraktion → `paused`; 24 h pausiert → `aborted` ohne Belohnung und Verlust. Höchstens 2 nachgeholte Runden je Anfrage, Cron höchstens 50 Kämpfe je Lauf. Beschädigter Zustand → `aborted` + `anti_cheat_events` Art `combat_invalid`. Recovery schreibt nie Belohnungen.
- Formeln (`COMBAT_SYSTEM.md` §8): ganzzahlig, abgerundet nach jedem Faktor; Resistenz ≤ 60 %, Krit-Chance ≤ 50 %, Krit × 150/100, Treffer gekappt 5–100, Summe additiver Boni ≤ +150, Kreis-Modifikator ±15 (Ring `Inferno → Frost → Tempest → Nature → Umbra → Astral → Chronos → Celestial → Inferno`, nur Schaden). Resonanz +8/+16/+24 % je Wirker. Keine Arena-Sternzeichen.
- Effekt-Engine: Reihenfolge Auslöser → Priorität → Slot → Einfügereihenfolge; Tiefe > 2 bricht ab; ≤ 32 Ereignisse je Aktion; Reaktionen lösen keine Reaktionen aus.
- Reaktionen genau: Wildfeuer (Inferno+Nature: Verbrennung springt auf alle Gegner über), Kristallentladung (Frost+Tempest: Zusatzschaden + Betäubung mit Seed-Chance), Arkane Finsternis (Umbra+Celestial: reinigt Buffs des Ziels, Lebensraub), Raumzeitbruch (Astral+Chronos: Statusdauern des Ziels +1 für Schwächungen / −1 für Stärkungen, plus Schaden). Andere Paare ausgeschlossen; auslösender Status wird verbraucht.
- Boss: Phase 1 „Versiegelt“ 100–70 % (Runenschild absorbiert **75 %** des Schadens der angezeigten, jede Runde wechselnden Schule; Statusschaden ohne Schule zählt voll), Phase 2 „Erwacht“ 70–35 % (2 Arkane Kristalle als Teilnehmer; solange einer steht: Wächter +25 % Schaden und Regeneration), Phase 3 „Zorn des Archivs“ < 35 % („Urteil der Ewigkeit“ alle 2 Runden, eine Runde vorher angekündigt). Schaden endet an der Schwelle, Überschuss verfällt; jeder Übergang genau einmal, nur dabei +3 Essenz; `CHECK_RESULT` prüft zuerst die Spielerseite. Voraussetzung Stufe ≥ 3 und Meilenstein `tutorial.combat`.
- Niederlage: keine Verluste, volle LP/Mana, Rückkehr zum Spawn `safe` der Karte (sonst Standard-Spawn der Karte), keine Abklingzeit. Flucht: außer Tutorial erlaubt, sofort, ohne Belohnung und Strafe, Rückkehrposition wie beim Start. LP werden nicht zwischen Kämpfen getragen.
- Belohnung nur im Übergang zu `victory`, in derselben Transaktion: EP (Stufenaufstieg nach `stats.json` `xpCurve`), Gold nur mit Journalzeile (`character_wallet_ledger.ref` UNIQUE), Zauberfreischaltungen, Flags/Meilensteine; `combat_rewards(combat_id, character_id)` UNIQUE. Meilensteine `tutorial.combat`, `boss.forgotten_guardian.first` in `character_milestones` (UNIQUE-Paar). Trainingspuppe wiederholt: höchstens 2 EP, 0 Gold.
- Abklingzeit nach Sieg: Standard 60 s, Trainingspuppe 0, Boss 600 s.
- Fehlercodes: aus M3-A (`too_far`, `wrong_map`, `level_too_low`, `locked`, `cooldown`, `in_combat`, `unknown_spawn`) plus `stale_state`, `invalid_card`, `invalid_target`, `insufficient_essence`, `insufficient_mana`, `round_mismatch`, `not_in_combat`, `combat_paused`, `exchange_limit`, `flee_forbidden`.
- Anti-Cheat nur als Meldung (`anti_cheat_events`), nie automatische Sperre: Karte nicht auf der Hand, Runde/Version um ≥ 2 voraus (Ruling 31: Zurückliegen nie melden), Reaktionszeit < 150 ms in 3 Runden in Folge.
- PvE-Zielwerte (`sim:combat`, je Schule mit Deck der passenden Stufe und einfacher Strategie): Standardgegner auf Gebietsstufe 75–95 % Siege, 3–7 Runden; Boss mit Stufe 3: 35–65 %, 8–14 Runden; Spanne beste–schlechteste Schule je Gegner ≤ 15 Prozentpunkte. Jede Schule schafft alle 8 Gegner, Boss und Tutorial.
- Bestehende Tests (220 Vitest, 203 PHPUnit, 47 Playwright) bleiben grün. Messwerte und Simulationen mit Methode; nichts als getestet markieren, was nicht getestet ist.

## Review Focus

1. **Zwei Tabs, ein Charakter:** Tab B sendet eine Aktion mit veralteter `expectedVersion`, nachdem Tab A gewirkt hat → 409 `stale_state` **mit aktuellem Zustand**, keine zweite Aktion, bei Abweichung um genau 1 keine Anti-Cheat-Meldung → Task 9.
2. **Aktion nach verpasster Frist:** Client sendet `action` für Runde n, der Server holt zuerst n als `pass` nach und steht auf n+1 → 409 `round_mismatch` mit aktuellem Zustand, Runde n bleibt „Aussetzen“, kein doppelter Zug → Task 9.
3. **Inhalt ändert sich mitten im Kampf** (Deployment mit neuen Zauberwerten) → der laufende Kampf rechnet mit den beim Start eingefrorenen Definitionen weiter, kein Abbruch → Task 7.
4. **Beide Seiten fallen in derselben Runde** (auch außerhalb des Bosses) → `defeat`, keine Belohnung → Task 6.
5. **Charakter wird mitten im Kampf gelöscht** → Sitzung wird beim nächsten Cron-Lauf ohne Fehler `aborted`, keine verwaisten Zeilen, kein 500 → Task 11.

---

### Task 1: Zauberübersicht – 24 Zauber, Statuseffekte, Kampfkonstanten (§14.1)

**Files:**
- Create: `content/spells/<schule>.json` (8 Dateien, je 3 Zauber), `content/statuses.json`, `content/reactions.json`, `shared/data/combat.json`, `backend/src/Domain/Combat/Content/CombatContent.php`, `backend/src/Domain/Combat/Content/SpellValidator.php`
- Modify: `docs/BALANCING.md` (neuer Abschnitt „Zauberübersicht M3“ mit der Tabelle; `energie` = Essenz in der Budgetformel), `shared/src/data.ts` (Typ + Export für `combat.json`, falls dort üblich)
- Test: `backend/tests/Unit/SpellContentTest.php`

**Interfaces:**
- Produces: Zauberschema `{key: "<schule>.<slug>", school, name, tier: 1|2|3, unlock: "level1"|"tutorial"|"level2"|"level3", rarity: "common"|"rare"|"legendary", cost: {essence:0..8, mana:int≥0}, accuracy: 5..100, speed: "fast"|"normal"|"slow", target: "enemy"|"self"|"all_enemies"|"ally", effects: [...], tags: [], purpose: string, art, vfx, sfx}`. Seltenheit: Grundzauber `common`, zweiter Zauber `rare`, Signatur `legendary`.
- Produces: Effektbausteine (Erweiterung von `COMBAT_SYSTEM.md` §7): `damage{base, school?}`, `heal{base}`, `shield{base, duration}`, `status{status, duration, stacks?, chance?}`, `cleanse{count}`, `drain{base, healPct}`, `essence{delta}`, `draw{count}`, `modify_duration{delta, side: "buffs"|"debuffs"}`; Ziele `self|ally|enemy|all_enemies|all_allies|random_enemy`; Bedingungen `target_has_status`, `resonance_at_least`, `hp_below_pct`.
- Produces: `content/statuses.json` mit den 15 Effekten (Schlüssel: `burn`, `poison`, `regeneration`, `shield`, `empower`, `damage_reduction`, `weaken`, `lifesteal`, `stun`, `slow`, `curse`, `cleanse` (sofortig, kein Dauerstatus – als `instant: true`), `crit_up`, `elemental_resist`, `elemental_vulnerability`), je `{key, name, category, school?: string|null, stacking: "refresh"|"stack:N"|"max"|"ignore", priority, trigger, rule, icon}`; dazu die reaktionsfähigen Gegnerzustände `chilled` (Frost), `umbral_veil` (Umbra), `time_runes` (Chronos) – Verbrennung ist `burn` (Inferno).
- Produces: `content/reactions.json` mit genau den 4 Paaren aus den Global Constraints, Feld `pair: [schoolA, schoolB]`, `statusSchools` (welche Status welcher Schule auslösbar sind), Werte.
- Produces: `shared/data/combat.json` mit `{essence:{start:2, perRound:1, max:10}, handSize:5, deckSize:12, decisionSeconds:30, animationGraceMsMax:12000, exchange:{perRound:1, perCombat:3}, pauseAfterTimeouts:2, abortPausedHours:24, catchUpRoundsMax:2, sweepBatch:50, maxEventsPerAction:32, maxEffectDepth:2, resonancePct:[8,16,24], caps:{resistance:60, crit:50, additiveBonus:150}, circle:{ring:[…], bonus:15}, cooldowns:{default:60, training_dummy:0, boss:600}, antiCheat:{fastActionMs:150, fastActionRounds:3}}`.
- Produces: `CombatContent::load(string $contentRoot, string $sharedRoot): CombatContent` mit `spell(string $key): array`, `spells(): array`, `status(string $key): array`, `reactions(): array`, `config(): array`, `hash(): string` (SHA-256 über alle Kampfinhalte); wirft `\UnexpectedValueException` bei Schemafehlern (Validierung durch `SpellValidator::validate(array $spell, array $statuses): list<string>`).
- Produces: `SpellValidator::budget(array $spell): array{budget:int, value:int, pct:int}` nach `BALANCING.md` §4 (Seltenheitsbonus common 0, rare +10, legendary +24).

- [ ] **Step 1:** Tabelle entwerfen (in `BALANCING.md`): Spalten genau Schaden, Heilung, Essenz, Mana, Trefferchance, Tempo, Effekte, Effektdauer, Zieltyp, Freischaltstufe, Seltenheit, taktischer Zweck. Jede Schule bekommt eine erkennbare eigene Stärke passend zu `shared/data/schools.json` `role`; Kristallschild = Schutz, Lebensfunke = Heilung; jeder Grundzauber legt einen reaktionsfähigen Status der eigenen Schule **oder** nutzt einen (damit jede Partnerreaktion solo auslösbar ist); keine zwei Zauber unterscheiden sich nur in Farbe/Schaden.
- [ ] **Step 2:** Failing tests in `SpellContentTest`: `testExactly24SpellsThreePerSchool`, `testNamesMatchDirective` (die 24 Namen aus den Global Constraints), `testRarityByTier`, `testSignatureCosts6To8EssenceAndHasMana`, `testCostsWithinBounds`, `testEveryStatusReferenceExists`, `testBudgetWithin90To105Percent` (Abweichung nur mit Feld `budgetNote` erlaubt und dann in der Tabelle begründet), `testBalancingTableMatchesJson` (parst die Markdown-Tabelle in `BALANCING.md` und vergleicht jede Zelle mit den JSON-Werten), `testEachReactionPairReachableSolo` (für jede Schule: eigener Grundzauber oder Partner-Grundzauber legt einen Status, den der jeweils andere auslöst), `testCombatConfigValues` (Werte aus den Global Constraints).
- [ ] **Step 3:** Run `cd backend && php tools/phpunit.phar -c phpunit.xml --filter SpellContentTest` → FAIL.
- [ ] **Step 4:** JSON-Dateien, `CombatContent`, `SpellValidator` schreiben. **Step 5:** PASS, PHPStan Level 8 sauber.
- [ ] **Step 6:** Commit `M3-B: Zauberübersicht – 24 Zauber, Statuseffekte, Reaktionen, Kampfkonstanten`.

### Task 2: Migration 0007 und erzwungene Sperrreihenfolge

**Files:**
- Create: `database/migrations/0007_combat_engine.up.sql`, `.down.sql`
- Modify: `backend/src/Domain/Combat/CombatLock.php`, `backend/src/Domain/World/WorldService.php` (`lockPosition` prüft), `backend/src/Domain/Combat/CombatGate.php`, `backend/tests/Integration/MigrationTest.php`
- Test: `backend/tests/Integration/CombatLockTest.php`, `backend/tests/Integration/MigrationTest.php`, `backend/tests/Integration/LockOrderGuardTest.php`

**Interfaces:**
- Produces Tabellen (InnoDB, utf8mb4, `DATETIME(3)` UTC):
  - `combat_sessions(id BIGINT PK AI, ref CHAR(36) UNIQUE, kind ENUM('pve','tutorial','boss'), arena VARCHAR(48), spawn_key VARCHAR(64) NULL, status ENUM('active','paused','victory','defeat','fled','aborted'), phase VARCHAR(32), round SMALLINT UNSIGNED, state_version INT UNSIGNED, deadline_at DATETIME(3) NULL, paused_at DATETIME(3) NULL, seed_enc VARCHAR(255), rules_version SMALLINT UNSIGNED, content_hash CHAR(64), state MEDIUMTEXT (JSON), created_at, updated_at, ended_at NULL)`; Indizes `(status, deadline_at)`, `(status, paused_at)`, `(status, updated_at)`.
  - `combat_participants(combat_id, slot TINYINT 0–7, team ENUM('players','enemies'), kind ENUM('character','enemy','summon'), character_id INT NULL FK ON DELETE SET NULL, enemy_key VARCHAR(48) NULL)`, PK `(combat_id, slot)`, Index `character_id`.
  - `combat_actions(combat_id, round, slot, action ENUM('cast','pass','flee'), card_instance VARCHAR(16) NULL, target_slot TINYINT NULL, source ENUM('player','timeout','ai'), created_at)`, UNIQUE `(combat_id, round, slot)`.
  - `combat_events(combat_id, seq INT UNSIGNED, round, type VARCHAR(24), payload JSON, created_at)`, PK `(combat_id, seq)`.
  - `combat_rewards(combat_id, character_id, xp, gold, unlocks JSON, created_at)`, PK `(combat_id, character_id)`.
  - `character_wallet_ledger(id PK AI, character_id, delta BIGINT, reason VARCHAR(32), ref VARCHAR(80) UNIQUE, created_at)`.
  - `character_spells(character_id, spell_key VARCHAR(48), source VARCHAR(32), unlocked_at)`, PK `(character_id, spell_key)`.
  - `character_milestones(character_id, milestone_key VARCHAR(64), source VARCHAR(64), created_at)`, PK `(character_id, milestone_key)`.
  - `character_combat_state` + `combat_id BIGINT NULL` mit FK auf `combat_sessions(id)` ON DELETE SET NULL.
  - Alle `character_id`-FKs ON DELETE CASCADE außer `combat_participants` (SET NULL). Rückfüllung: jeder vorhandene Charakter bekommt seinen Stufe-1-Grundzauber in `character_spells` (`source = 'level1'`).
- Produces: `CombatLock::isHeld(int $characterId): bool` und `CombatLock::assertHeld(Database $db, int $characterId): void` (wirft `\LogicException('lock_order')`, wenn die Kampfzeile dieses Charakters in der laufenden Transaktion nicht über `acquire` gesperrt wurde). Registrierung je `Database`-Instanz, gilt nur innerhalb einer offenen Transaktion (`$db->pdo->inTransaction()`); außerhalb einer Transaktion ist nichts gehalten.
- `WorldService::lockPosition` und künftig `CombatRepository::lockSession` (Task 7) rufen `assertHeld` zuerst.

- [ ] **Step 1:** Failing tests: `MigrationTest` Up/Down/Up für 0007 inklusive Rückfüllung (Charakter mit Schule `frost` hat danach `frost.eissplitter`); `LockOrderGuardTest::testLockPositionWithoutAcquireThrows`, `testLockPositionAfterAcquireWorks`, `testHeldResetsAfterCommitAndRollback`, `testEveryWorldWritePathAcquiresFirst` (ruft `sync`, `usePortal`, `talk`, `choose`, `discover`, `completeProlog`, `completeArrival`, `CombatGate::begin/finish` mit echtem Guard – keiner wirft `lock_order`).
- [ ] **Step 2:** FAIL. **Step 3:** Migration und Guard implementieren; Charaktererstellung legt zusätzlich den Grundzauber in `character_spells` an. **Step 4:** PASS, PHPStan, bestehende Integrationstests grün.
- [ ] **Step 5:** Commit `M3-B: Migration 0007 (Kampfsitzungen, Ereignisse, Belohnungen, Meilensteine) und erzwungene Sperrreihenfolge`.

### Task 3: Engine-Kern – Zufall, Zustand, Formeln, Deck

**Files:**
- Create: `backend/src/Domain/Combat/Engine/Rng.php`, `BattleState.php`, `Participant.php`, `Formulas.php`, `DeckBuilder.php`, `EventLog.php`, `Phase.php`, `CorruptStateException.php`, `RuleViolation.php` (alle unter `backend/src/Domain/Combat/Engine/`)
- Test: `backend/tests/Unit/Combat/RngTest.php`, `FormulasTest.php`, `DeckBuilderTest.php`, `BattleStateTest.php`, `PhaseTest.php`

**Interfaces:**
- Consumes: `CombatContent` (Task 1).
- Produces: `Rng::fromSeed(string $seedHex, int $cursor = 0)`, `int(int $min, int $max): int`, `chance(int $pct): bool`, `shuffle(array $list): array`, `cursor(): int` – deterministisch, nur Ganzzahlarithmetik, unabhängig von `mt_rand`; der Cursor wird im Zustand gespeichert, damit Folgeanfragen dieselbe Zahlenfolge fortsetzen.
- Produces: `BattleState` (veränderlich, JSON-serialisierbar): `kind`, `round`, `phase`, `version`, `rngCursor`, `seq`, `participants: array<int,Participant>`, `snapshot` (beim Start eingefrorene Definitionen aller im Kampf vorkommenden Zauber, Fähigkeiten und Status), `boss: ?array`, `timeouts`, `roundOpenedAtMs`, `fastActionStreak`, `tutorial: ?array`; `toArray(): array`, `static fromArray(array): self` (wirft `CorruptStateException` bei fehlenden/ungültigen Feldern, unbekannten Slots, Karten-IDs doppelt, negativen Ressourcen).
- Produces: `Participant`: `slot`, `team`, `kind`, `characterId?`, `enemyKey?`, `name`, `school` (oder `neutral`), `level`, `hp`, `hpMax`, `mana`, `manaMax`, `essence`, `initiative`, `deck`, `hand`, `discard` (Kartenlisten `[{id: "c-<n>", spell: key}]`), `statuses` (`[{key, turns, stacks, sourceSlot, order}]`), `resonance{school, count}`, `exchangesRound`, `exchangesTotal`, `defeated`.
- Produces: `Phase` – Enum der Phasen aus Spec 7.2 plus `PAUSED`; `Phase::assertTransition(Phase $from, Phase $to): void` gegen eine Übergangstabelle, wirft `RuleViolation('illegal_transition')`.
- Produces: `Formulas::damage(int $base, int $bonusSum, int $resistance, int $penetration): int`, `heal(int $base, int $healBonus, int $resonance): int`, `hitRoll(Rng, int $accuracy, int $accuracyStat): bool`, `critRoll(Rng, int $critChance, int $block): bool`, `circle(string $attackerSchool, string $targetSchool, array $config): int` – Werte und Caps aus den Global Constraints.
- Produces: `DeckBuilder::build(string $school, int $level, list<string> $unlockedSpellKeys, bool $bossFirstWin): list<string>` (12 Schlüssel; Signatur 1×, mit `bossFirstWin` 2×, Rest gleichmäßig, Reihenfolge stabil sortiert) und `DeckBuilder::tutorialDeck(string $school): list<string>` (eigener Grundzauber, Kristallschild, Lebensfunke, eigene Signatur als Leihkarte; auf 12 aufgefüllt nach derselben Regel).
- Produces: `EventLog::push(string $type, array $payload): void` (wirft `RuleViolation('event_budget')` über 32 je Aktion; `beginAction()` setzt den Zähler), `all(): list<array{seq,round,type,payload}>`. Erlaubte Typen genau: `round_start`, `essence_gain`, `draw`, `mercy_draw`, `exchange`, `cast`, `hit`, `miss`, `crit`, `damage`, `absorb`, `heal`, `status_add`, `status_tick`, `status_expire`, `reaction`, `summon`, `shield_break`, `phase_change`, `announce`, `defeat`, `flee`, `pause`, `resume`, `timeout`, `result`, `reward`.

- [ ] **Step 1:** Failing tests: `RngTest` (gleicher Seed + Cursor → gleiche Folge über 10 000 Werte; Verteilung von `int(1,100)` grob gleichmäßig ±2 %; Cursor-Fortsetzung = ununterbrochene Folge), `FormulasTest` (Tabellentests: Resistenz 80 → wirkt 60; Boni 200 → 150; Krit 70 → 50; Treffer 0 → 5, 130 → 100; Kreis Inferno→Frost +15, Frost→Inferno −15, Inferno→Tempest 0, Heilung ohne Kreis), `DeckBuilderTest` (je Freischaltungsstand und Schule genau 12 Karten, Signatur 1× bzw. 2×, Tutorialdeck enthält genau die 4 Lehrkarten), `BattleStateTest` (Rundreise `toArray/fromArray` identisch; je kaputtem Feld `CorruptStateException`), `PhaseTest` (jeder erlaubte Übergang ok, je unerlaubtem Beispiel `RuleViolation`).
- [ ] **Step 2:** FAIL → implementieren → PASS, PHPStan.
- [ ] **Step 3:** Commit `M3-B: Engine-Kern – Seed-Zufall, Kampfzustand, Formeln, Decks`.

### Task 4: Effekt-Engine, Statuseffekte, Reaktionen, Resonanz

**Files:**
- Create: `backend/src/Domain/Combat/Engine/EffectEngine.php`, `StatusEngine.php`, `Reactions.php`
- Test: `backend/tests/Unit/Combat/EffectEngineTest.php`, `StatusEngineTest.php`, `ReactionsTest.php`

**Interfaces:**
- Consumes: `BattleState`, `Participant`, `Rng`, `Formulas`, `EventLog` (Task 3); Inhalte über `BattleState::snapshot`.
- Produces: `EffectEngine::cast(BattleState $s, int $actorSlot, array $spell, ?int $targetSlot, Rng $rng, EventLog $log): void` – Treffer-/Kritwurf, Bausteine in Listenreihenfolge, Schild absorbiert vor LP (`absorb`, `shield_break`), Resonanz des Wirkers fortschreiben, Reaktionsprüfung je getroffenem Ziel, Ziel besiegt → `defeat`. Ziel bereits besiegt: bei `enemy` auf den gültigen Gegner mit kleinstem Slot wechseln, gibt es keinen, verpufft der Zauber (Ereignis `miss` mit `reason: "no_target"`).
- Produces: `StatusEngine::apply(BattleState, int $targetSlot, string $statusKey, int $duration, int $stacks, int $sourceSlot, EventLog, int $depth): void` (Stapelregeln `refresh`, `stack:N`, `max`, `ignore`; Betäubung danach eine Runde immun) und `StatusEngine::trigger(BattleState, string $trigger, EventLog, Rng): void` (Reihenfolge Auslöser → Priorität → Slot → Einfügereihenfolge; Ticks `status_tick`, Ablauf `status_expire`).
- Produces: `Reactions::check(BattleState, int $attackerSlot, string $spellSchool, int $targetSlot, Rng, EventLog): void` – höchstens eine Reaktion je Treffer, verbraucht den auslösenden Status, `reaction`-Ereignis mit `{key, pair, contributors: [attackerSlot]}`; nie innerhalb einer Reaktion.

- [ ] **Step 1:** Failing tests: je Status mindestens ein Verhaltenstest (Verbrennung tickt zu Rundenbeginn, Betäubung lässt Aktion entfallen + Immunität, Verlangsamung senkt Initiative, Reinigung entfernt n negative Status, Lebensraub heilt Anteil, Elementarresistenz/-verwundbarkeit verändern Schaden der Schule …); `testOrderIsTriggerPrioritySlotInsertion` (Tabellentest mit vertauschter Einfügung); `testDepthAbove2Aborts`; `testEventBudget32`; je Reaktion: Auslösung mit Partnerschule, **keine** Auslösung mit anderer Schule, Status verbraucht, keine Kettenreaktion; `testResonance8_16_24AndResetOnOtherSchool`; `testDeadTargetRetargetsOrFizzles`.
- [ ] **Step 2:** FAIL → implementieren → PASS, PHPStan.
- [ ] **Step 3:** Commit `M3-B: Effekt-Engine mit 15 Statuseffekten, 4 Elementarreaktionen und Resonanz`.

### Task 5: Gegner, Gegner-KI und Tutorialskript

**Files:**
- Create: `content/enemies.json`, `backend/src/Domain/Combat/Engine/EnemyAi.php`, `backend/src/Domain/Combat/Engine/TutorialScript.php`
- Modify: `backend/src/Domain/Combat/Content/CombatContent.php` (`enemy(string $key): array`, `enemies(): array`)
- Test: `backend/tests/Unit/Combat/EnemyAiTest.php`, `EnemyContentTest.php`

**Interfaces:**
- Produces: `content/enemies.json` – Einträge `{key, name, school|"neutral", level, hp, mana, initiative, profile, abilities: [<Schema wie Zauber, Schlüssel "enemy.<gegner>.<slug>">], deck: [abilityKeys…], startStatuses: [...], reward: {xp, gold}, cooldownSeconds, kind: "pve"|"boss"|"summon"}` für genau: `training_dummy` (Arkane Trainingspuppe, defensiv), `enchanted_broom` (Verzauberter Besen, aggressiv, hohe Initiative), `runaway_fire_spirit` (Entlaufener Feuergeist, aggressiv, Start-Status `burn` dauerhaft → Wildfeuer mit Nature), `book_wyrm` (Magischer Bücherwurm, Kontrolle: Verlangsamung, Essenzentzug), `shadow_spirit` (Schattengeist, Kontrolle: Fluch, Lebensraub, Start-Status `umbral_veil`), `frostling` (Frostling, defensiv, Schild, Start-Status `chilled`), `crystal_warden` (Kristallwächter, Heiler/Schild), `rune_golem` (Runengolem, `charger` + `announcer`, Start-Status `time_runes`), `forgotten_guardian` (Boss, `phased`), `arcane_crystal` (Beschwörung des Bosses). Gegnerfähigkeiten sind **keine** Spielerkarten und zählen nicht zu den 24 Zaubern.
- Produces: `EnemyAi::choose(BattleState $s, int $slot, Rng $rng): array{action: 'cast'|'pass', card?: string, target?: int}` – gleiche Regeln wie Spieler (Essenz, Mana, Hand, Ziel gültig), kennt die Spielerhand nicht; Bewertung (Schaden, Überleben, Effektnutzen) nach Profil (`aggressive`, `defensive`, `healer`, `controller`, `charger`, `phased`, `announcer`), Zufall nur zwischen den besten 2.
- Produces: `TutorialScript::choose(BattleState, int $slot, Rng): array` – Puppe folgt einem festen Lehrablauf in derselben Engine (Runde 1–2 harmlos, dann Ankündigung `announce` eines Schlags und Schlag in der Folgerunde, danach schwach), Zustand `tutorial.step` im `BattleState`.

- [ ] **Step 1:** Failing tests: `EnemyContentTest` (genau die 10 Schlüssel, Profile wie oben, jede Fähigkeit validiert mit `SpellValidator`, reaktionsfähige Startstatus bei Feuergeist/Frostling/Schattengeist/Runengolem); `EnemyAiTest` (wählt nie Unbezahlbares/Ungültiges über 1 000 Seeds; `charger` spart, bis die schwere Fähigkeit bezahlbar ist; `announcer` sendet `announce` genau eine Runde vor dem Schlag; `healer` heilt Verbündete unter 50 %; KI liest keine Spielerhand – Test mit manipulierter Hand ändert die Wahl nicht; gleicher Seed → gleiche Wahl); `testTutorialScriptDeterministic`.
- [ ] **Step 2:** FAIL → implementieren → PASS, PHPStan.
- [ ] **Step 3:** Commit `M3-B: Acht Gegner, Bossdaten und Gegner-KI mit Profilen`.

### Task 6: Rundenauflösung und Boss „The Forgotten Guardian“

**Files:**
- Create: `backend/src/Domain/Combat/Engine/CombatEngine.php`, `RoundResolver.php`, `BossRules.php`
- Test: `backend/tests/Unit/Combat/CombatEngineTest.php`, `RoundResolverTest.php`, `BossRulesTest.php`

**Interfaces:**
- Consumes: Tasks 3–5.
- Produces: `CombatEngine` (rein, ohne DB):
  - `create(string $kind, array $players, array $enemies, CombatContent $c, string $seedHex, int $nowMs): array{state: BattleState, events: list<array>}` – `$players` = `[{characterId, name, school, level, deck: list<string>}]`, `$enemies` = `[{enemyKey}]`; friert Definitionen in `snapshot` ein, führt Runde 1 bis `SELECT_ACTION` aus.
  - `act(BattleState, int $slot, array $action, int $nowMs): list<array>` – `$action` = `{action: 'cast'|'pass'|'flee', cardInstance?: string, targetSlot?: int}`; prüft (`invalid_card`, `invalid_target`, `insufficient_essence`, `insufficient_mana`, `flee_forbidden` im Tutorial) und wirft `RuleViolation($code)`; löst die Runde auf (KI-Wahl, Initiative = Grundwert + Tempo schnell/normal/langsam, Gleichstand per Seed), `APPLY_END_ROUND_EFFECTS`, `CHECK_RESULT` (Spielerseite zuerst: fällt sie, ist das Ergebnis `defeat`, auch wenn alle Gegner fallen), nächste Runde bis `SELECT_ACTION`.
  - `exchange(BattleState, int $slot, string $cardInstance): list<array>` – Regeln aus den Global Constraints, `RuleViolation('exchange_limit')`.
  - `timeout(BattleState, int $nowMs): list<array>` – genau eine abgelaufene Runde als `pass` (Ereignis `timeout`), erhöht `timeouts`; bei `pauseAfterTimeouts` → Phase `PAUSED` (Ereignis `pause`).
  - `resume(BattleState, int $nowMs): list<array>`; `deadlineMs(BattleState): int` (= `roundOpenedAtMs` + Abspielzugabe aus den letzten Ereignissen, gedeckelt 12 000, + 30 000).
  - `result(BattleState): ?string` (`victory`|`defeat`|`fled`|null).
- Produces: `BossRules` (von `RoundResolver` aufgerufen): Schildschule je Runde per Seed aus den 8 Schulen, 75 % Absorption nur für Schaden dieser Schule; Schwellen 70 %/35 % mit Abschneiden am Schwellwert; Phasen-Flags; +3 Essenz nur beim Übergang; Phase 2 beschwört 2 `arcane_crystal` (Ereignis `summon`, Slots 2 und 3); Phase 3 Zähler „Urteil der Ewigkeit“ (`announce` mit `inRounds`).

- [ ] **Step 1:** Failing tests: `RoundResolverTest` (Initiative-Reihenfolge; Ziel stirbt vor der eigenen Aktion → Zielwechsel/Verpuffen; Betäubter handelt nicht; **beide Seiten fallen in derselben Runde → `defeat`**); `CombatEngineTest` (Essenz 3 in Runde 1, +1/Runde, Deckel 10, ansparen; Hand immer 5; `mercy_draw`; Tausch 1×/Runde, 3×/Kampf, ressourcenneutral; jede Ablehnung mit ihrem Code; Flucht im Tutorial → `flee_forbidden`; `timeout` → `pass`, nach 2 → `PAUSED`, `resume` setzt neue Frist; Abspielzugabe ≤ 12 000; gleicher Seed + gleiche Aktionen → identische Ereignisse); `BossRulesTest` (Riesentreffer bei 100 % endet exakt bei 70 %; Übergang einmalig, +3 Essenz einmalig; Kristalle geben +25 % Schaden und Regeneration, entfällt wenn beide besiegt; Urteil angekündigt eine Runde vorher alle 2 Runden; Schild absorbiert 75 % – nie 100 %; Statusschaden ohne Schule voll; Spieler fällt in Übergangsrunde → `defeat`).
- [ ] **Step 2:** FAIL → implementieren → PASS, PHPStan.
- [ ] **Step 3:** Commit `M3-B: Rundenauflösung, Ergebnisprüfung und Bossmechanik in drei Phasen`.

### Task 7: Kampfdienst – Start, Speicherung, Aktionen, Belohnungen

**Files:**
- Create: `backend/src/Domain/Combat/CombatRepository.php`, `CombatService.php`, `RewardService.php`, `CombatView.php`
- Modify: `backend/src/Domain/Combat/CombatGate.php` (in wiederverwendbares Gerüst teilen)
- Test: `backend/tests/Integration/CombatServiceTest.php`, `RewardServiceTest.php`

**Interfaces:**
- Consumes: `CombatGate`, `CombatLock`, `CombatState`, `IdempotencyStore`, `ChallengeRules` (M3-A); Engine (Tasks 3–6); Migration 0007.
- Produces: `CombatGate::enter(int $accountId, string $endpoint, string $idemKey, array $payload, callable $guardAndCreate): array{status, body}` – gemeinsames Gerüst: Charakter wählen → `acquire` → `once($endpoint, …)` → Wirkung (idle prüfen, Position sperren, `$guardAndCreate($char, $pos)`, `enterLocked`). `begin` (Spawn) wird darauf aufgebaut; dasselbe Gerüst trägt `tutorial/start`.
- Produces: `CombatRepository`: `create(array $row, BattleState, list $events, list $participants): int`, `lockSession(int $characterId, string $ref): array` (ruft `CombatLock::assertHeld`, `SELECT … FOR UPDATE`, 404 `not_in_combat` bei fremdem/unbekanntem Kampf – keine Unterscheidung zwischen „fremd“ und „unbekannt“), `save(int $id, BattleState, list $newEvents, ?string $status): void` (erhöht `state_version`, hängt `combat_events` mit fortlaufendem `seq` an, schreibt `combat_actions`), `events(int $id, int $sinceSeq): list`, `loadState(array $row): BattleState` (bei `CorruptStateException` → Aufrufer bricht ab).
- Produces: `CombatService`:
  - `start(int $accountId, string $spawnKey, string $idemKey, ?string $testSeed): array{status, body}`
  - `action(int $accountId, string $combatRef, int $round, int $expectedVersion, array $action, string $idemKey): array{status, body}`
  - `exchange(int $accountId, string $combatRef, int $round, int $expectedVersion, string $cardInstance, string $idemKey): array{status, body}`
  - `flee(int $accountId, string $combatRef, int $expectedVersion, string $idemKey): array{status, body}`
  - `resume(int $accountId, string $combatRef, string $idemKey): array{status, body}`
  - `state(int $accountId, int $sinceSeq): array` – rein lesend; ohne Kampf `{inCombat: false}`; zeigt abgelaufene Frist als `deadlinePassed: true`, holt nichts nach.
  - Jede schreibende Methode: `acquire` → `once` → `lockSession` → zuerst abgelaufene Runden nachholen (höchstens 2) → Versions-/Rundenprüfung (`stale_state`/`round_mismatch` → 409 **mit** aktuellem `CombatView`) → Engine → speichern → bei Ergebnis `CombatGate::finish` + `RewardService`.
- Produces: `RewardService::grantVictory(int $characterId, int $combatId, string $combatRef, array $enemy, string $kind): array{xp, gold, levelUp: ?int, unlocks: list<string>, milestones: list<string>, alreadyDone?: bool}` – nur aus `CombatService` aufrufbar (keine andere Klasse hält eine Referenz; Test per Reflexion über `backend/src`); `combat_rewards` INSERT zuerst (UNIQUE schützt), Gold + `character_wallet_ledger` mit `ref = "combat:<ref>"`, EP + Stufenaufstieg (`xpCurve`), Freischaltungen Stufe 2/3, Boss-Erstsieg: Meilenstein `boss.forgotten_guardian.first`, Flag `guardian_defeated`; Wiederholung der Trainingspuppe ≤ 2 EP, 0 Gold.
- Produces: `CombatView::for(BattleState $s, int $viewerSlot, array $row, list $events): array` – Antwort an den Client: `{inCombat, combatRef, kind, status, phase, round, stateVersion, deadlineAt, deadlinePassed, paused, you:{slot, hp, hpMax, mana, manaMax, essence, hand:[{id, spell}], deckCount, discardCount, exchangesLeft}, participants:[{slot, team, kind, name, school, hp, hpMax, statuses:[{key, turns, stacks}], announce?}], boss?:{phase, shieldSchool, judgmentIn}, events, lastSeq, result?, rewards?}` – **nie** Seed, Gegnerhände, Ziehstapelreihenfolge oder Definitionen, die der Spieler nicht kennt.
- Niederlage: `finish(…, 'defeat', …)` mit Rückkehr zum `safe`-Spawn (sonst Standard-Spawn) statt Rückkehrposition; Flucht: `finish(…, 'fled', …)` mit Rückkehrposition.
- Testseed: `$testSeed` wird nur verwendet, wenn die Konfiguration den Test-/Entwicklungsbetrieb kennzeichnet (vorhandenen Schalter in `config/config.example.php` nutzen; fehlt er, neuer Schlüssel `combat.allowTestSeed`, Standard `false`); in Produktion ignoriert.

- [ ] **Step 1:** Failing integration tests (`CombatServiceTest`, echte MariaDB): `testStartCreatesSessionParticipantsEventsAndEntersCombat`, `testStartReplaySameKeyOneSession`, `testCastDamagesAndAdvancesRound`, `testVictoryWritesRewardOnceAndReturnsToWorld`, `testDefeatNoLossFullHpReturnsToSafeSpawnNoCooldown`, `testFleeReturnsToStartPositionNoReward`, `testStaleVersionReturns409WithCurrentState` (Review Focus 1), `testActionAfterMissedDeadlineIsRoundMismatch` (Review Focus 2: Runde n wird `pass`, Antwort 409 `round_mismatch` mit Runde n+1), `testCatchUpAtMostTwoRoundsThenPaused`, `testPausedActionIs409CombatPaused`, `testResumeSetsNewDeadline`, `testStateGetWritesNothing` (Tabellen-Prüfsumme vor/nach), `testForeignCombatRefIs404`, `testCorruptStateAbortsWithAntiCheatAndFreesCharacter`, `testContentChangeMidFightUsesSnapshot` (Review Focus 3: Zauberwert im Inhaltsverzeichnis ändern, laufender Kampf rechnet alt), `testEventsSinceSeq` (negativ → 400 `validation`, größer als letzte → leere Liste); `RewardServiceTest`: `testLevelUpUnlocksSecondAndSignature`, `testGoldOnlyWithLedgerRow`, `testDummyRepeatSymbolicXp`, `testBossFirstWinMilestoneOnceThenNormalReward`, `testRewardServiceOnlyReferencedByCombatService`.
- [ ] **Step 2:** FAIL → implementieren (Gerüst teilen, `begin`-Tests aus M3-A bleiben grün) → PASS, PHPStan.
- [ ] **Step 3:** Commit `M3-B: Kampfdienst mit Speicherung, Aktionen, Flucht, Niederlage und Belohnungen genau einmal`.

### Task 8: Kampftutorial (Serverseite)

**Files:**
- Modify: `backend/src/Domain/Combat/CombatService.php` (`startTutorial`, `skipTutorial`), `backend/src/Domain/Combat/RewardService.php` (`grantTutorial`)
- Test: `backend/tests/Integration/CombatTutorialTest.php`

**Interfaces:**
- Produces: `CombatService::startTutorial(int $accountId, string $idemKey, ?string $testSeed): array{status, body}` – über `CombatGate::enter('combat.tutorial.start', …)`; Voraussetzungen: Flag `riddle_solved` (sonst 403 `locked`), Charakter auf `arcantis.arena` (sonst 409 `wrong_map`); Sitzung `kind = tutorial` mit `DeckBuilder::tutorialDeck` gegen `training_dummy` mit `TutorialScript`. Wiederholbar.
- Produces: `CombatService::skipTutorial(int $accountId, string $idemKey): array{status, body}` (`combat.tutorial.skip`) – nur ohne Meilenstein; setzt Meilenstein `tutorial.combat` (`source = 'skip'`), Flag `tutorial.combat_done`, Freischaltung Kristallschild, Lebensfunke, Partner-Grundzauber, **keine** EP; mit Meilenstein → 409 `already_done`.
- Produces: `RewardService::grantTutorial(...)` – beim ersten Sieg Meilenstein `tutorial.combat` (`source = 'victory'`) + Flag + die drei Freischaltungen + EP/Gold; jeder weitere Sieg: Antwort `rewards: {alreadyDone: true}` („Bereits abgeschlossen – keine erneute Belohnung“), keine Zeile in `combat_rewards` außer der ersten.
- EP-Bemessung: Tutorialsieg + 5 bis 6 Siege gegen reguläre Gegner der Gebietsstufe erreichen Stufe 3 (250 EP); Tutorialsieg + 4 Siege erreichen sie nicht.

- [ ] **Step 1:** Failing tests: `testTutorialRequiresRiddleSolved`, `testTutorialWinnableWithScriptedPath` (Testseed, der Lehrablauf aus Spec 9.3 Schritt 1–9 als Aktionsfolge, endet `victory`), `testTutorialFirstWinUnlocksThreeCardsAndMilestone`, `testTutorialRepeatNoReward`, `testSkipGivesCardsNoXpOnce`, `testSkipAfterWinIs409`, `testTutorialFleeForbidden`, `testXpPacingReachesLevel3AfterTutorialPlus5To6Fights`, `testParallelTutorialWinsGrantOnce` (zwei Verbindungen, Spec 14.8).
- [ ] **Step 2:** FAIL → implementieren → PASS, PHPStan.
- [ ] **Step 3:** Commit `M3-B: Kampftutorial serverseitig – Lehrdeck, Skript, Meilenstein, Überspringen`.

### Task 9: HTTP-API `/api/v1/combat`

**Files:**
- Create: `backend/src/Http/Controller/CombatController.php`
- Modify: `backend/src/Kernel/App.php` (Routen), `docs/API.md`
- Test: `backend/tests/Integration/CombatApiTest.php`

**Interfaces:**
- Consumes: `CombatService` (Tasks 7–8).
- Produces Routen (Sitzung erforderlich, CSRF automatisch für POST, Muster wie `WorldController`):
  - `POST /api/v1/combat/start {spawnKey}`, `POST /api/v1/combat/tutorial/start {}`, `POST /api/v1/combat/tutorial/skip {}`, `POST /api/v1/combat/resume {combatRef}`, `POST /api/v1/combat/exchange {combatRef, round, expectedVersion, cardInstance}`, `POST /api/v1/combat/action {combatRef, round, expectedVersion, action, cardInstance?, targetSlot?}`, `POST /api/v1/combat/flee {combatRef, expectedVersion}` – alle mit Kopf `Idempotency-Key` (fehlt/ungültig → 400 `invalid_idempotency_key`).
  - `GET /api/v1/combat/state?since=<seq>`.
  - Ratenbegrenzung: Schreiben `combat:<accountId>` 180 je 60 s, Lesen `combat-read:<accountId>` 240 je 60 s; Überschreitung wie bestehende Endpunkte (429).
  - Testseed-Kopf `X-Arcantis-Test-Seed` nur im Test-/Entwicklungsbetrieb (siehe Task 7).
- Produces: Anti-Cheat-Meldungen (Art und Details, nur Meldung, Antwort bleibt der normale 4xx): `combat_card_not_in_hand`, `combat_version_skew` (Vorgriff ≥ 2, Ruling 31), `combat_fast_actions` (3 Runden in Folge < 150 ms nach Rundenöffnung). Ablehnungen, die eine Meldung schreiben, **geben** den 4xx-Status aus der `once`-Wirkung **zurück** statt zu werfen, damit die Meldung in der Transaktion committet wird.
- Eingabevalidierung: `spawnKey` ≤ 64 Zeichen, `combatRef` UUID, `round`/`expectedVersion` ≥ 0 Ganzzahl, `action` ∈ {cast, pass, flee}, `cardInstance` `^c-\d{1,4}$`, `targetSlot` 0–7; sonst 400 `validation`.

- [ ] **Step 1:** Failing tests (`CombatApiTest`, über den echten Router wie `WorldApiTest`): Ablauf Start → Aktionen → Sieg über HTTP; fehlender CSRF → 403; ohne Sitzung → 401; fehlender/ungültiger `Idempotency-Key` → 400; Wiederholung gleicher Schlüssel → identische Antwort; gleicher Schlüssel anderer Inhalt → 422 `idempotency_conflict`; fremder `combatRef` → 404; jede Validierungsregel → 400; Karte nicht auf der Hand → 400 `invalid_card` **und** Anti-Cheat-Zeile vorhanden; Version zurück (um 1 oder 3) → 409 ohne Anti-Cheat, um ≥ 2 voraus → 409 mit Anti-Cheat (Review Focus 1, Ruling 31); schnelle Aktionen 3× → Meldung; Testseed-Kopf in Produktionskonfiguration ignoriert; Ratenbegrenzung greift; `GET state` ändert keine Tabelle.
- [ ] **Step 2:** FAIL → implementieren → PASS, PHPStan; `docs/API.md` mit allen Endpunkten, Körpern, Fehlercodes.
- [ ] **Step 3:** Commit `M3-B: HTTP-Kampfendpunkte mit Idempotenz, Validierung, Ratenbegrenzung und Anti-Cheat-Meldungen`.

### Task 10: Integrationstests je Zauber und je Reaktion (§14.3, §7.5)

**Files:**
- Create: `backend/tests/Integration/SpellCoverageTest.php`, `backend/tests/Integration/ReactionFightTest.php`, `backend/tests/Support/CombatFixture.php`

**Interfaces:**
- Consumes: HTTP-API (Task 9), Testseed.
- Produces: `CombatFixture` – legt Testkonto + Charakter je Schule und Stufe an, setzt Freischaltungen, kopiert bei Bedarf Inhalte in ein temporäres Inhaltsverzeichnis mit zusätzlichen `enemy_spawn`-Objekten für alle Gegner (Platzierung in den echten Karten folgt in M3-D) und liefert `startFight(enemyKey, seed)`, `cast(spellKey, target)`, `passRound()`.

- [ ] **Step 1:** `SpellCoverageTest`: für **jeden** der 24 Zauber ein Kampf über die API, in dem die Karte gewirkt wird und die laut Tabelle erwarteten Ereignistypen (z. B. `damage`, `heal`, `status_add` mit dem richtigen Status, `absorb`) auftreten. `ReactionFightTest`: je Reaktion ein vollständiger Kampf vom Start bis `victory` mit festem Seed, nur mit den Solo-Karten eines Charakters (eigener Grundzauber + Partner-Grundzauber), in dem das Ereignis `reaction` mit dem richtigen Schlüssel nachweislich auftritt; zusätzlich je Reaktion ein Kampf gegen den passenden Gegner mit Startstatus (Feuergeist/Frostling/Schattengeist/Runengolem).
- [ ] **Step 2:** Laufen lassen; Fehlschläge sind Fehler in Engine oder Inhalten → beheben (Inhaltswerte in `BALANCING.md` synchron halten, `SpellContentTest` bleibt grün) → PASS.
- [ ] **Step 3:** Commit `M3-B: Jeder Zauber und jede Reaktion im echten Kampf über die API nachgewiesen`.

### Task 11: Recovery – Cron, Pause, Abbruch, Freigabe

**Files:**
- Create: `backend/src/Domain/Combat/CombatRecovery.php`
- Modify: `backend/src/Cli/Console.php` (`cron:run` ruft `CombatRecovery::sweep`, `combat:release` bricht die Sitzung ab), `backend/src/Domain/World/WorldService.php` (schreibende Weltanfragen prüfen verwaiste Kämpfe)
- Test: `backend/tests/Integration/CombatRecoveryTest.php`

**Interfaces:**
- Produces: `CombatRecovery::sweep(int $limit = 50): array{caughtUp:int, paused:int, aborted:int, released:int}` – je Kampf eigene kurze Transaktion in Sperrreihenfolge: abgelaufene Frist → höchstens 2 Runden `timeout` (danach `paused`); pausiert ≥ 24 h → `aborted` (Ereignis `result` mit `reason: "inactive"`), Charakter frei, keine Belohnung, kein Verlust; Zustand beschädigt → `aborted` + `anti_cheat_events` `combat_invalid`; Charakter gelöscht (Teilnehmer-`character_id` NULL) → `aborted` ohne Fehler; `in_combat`-Zeile ohne aktive Sitzung → freigeben.
- Produces: `CombatRecovery::checkCharacter(int $characterId): void` – von schreibenden Weltanfragen aufgerufen, wenn der Charakter `in_combat` ist: nur verwaiste/ungültige/beendete Kämpfe werden freigegeben; ein aktiver Kampf bleibt (Welt antwortet weiter 409 `in_combat`).
- `combat:release <characterId>`: zusätzlich Sitzung `aborted` mit Ereignis `result` `reason: "operator_release"` und Audit-Eintrag; kein Anti-Cheat-Eintrag.
- `CombatRecovery` hält **keine** Referenz auf `RewardService` (Test aus Task 7 deckt das ab).

- [ ] **Step 1:** Failing tests: `testSweepCatchesUpAtMostTwoRoundsThenPauses`, `testSweepAbortsAfter24hPausedWithoutReward`, `testSweepBatchLimit50` (60 Kämpfe → 50 verarbeitet), `testCorruptStateAbortedWithCombatInvalid`, `testDeletedCharacterSessionAbortedCleanly` (Review Focus 5), `testOrphanedInCombatRowReleasedOnWorldWrite`, `testActiveCombatStillBlocksWorld`, `testReleaseCliAbortsSession`, `testRecoveryNeverWritesRewards` (Tabellen `combat_rewards`, `character_wallet_ledger`, `character_milestones` unverändert nach allen Recovery-Pfaden).
- [ ] **Step 2:** FAIL → implementieren → PASS, PHPStan.
- [ ] **Step 3:** Commit `M3-B: Kampf-Recovery – Nachholen, Pause, Abbruch nach 24 h, Freigabe ohne Belohnung`.

### Task 12: HTTP-Wettlauftests mit mehreren Arbeitsprozessen (§6.1, §14.4)

**Files:**
- Create: `backend/tests/Concurrency/HttpRaceTest.php`, `backend/tests/Concurrency/http-server.sh` (startet `php -S` mit `PHP_CLI_SERVER_WORKERS=4` auf freiem Port gegen die Testdatenbank)
- Modify: `backend/phpunit.xml` (eigene Suite `http-race`, Standardlauf enthält sie)

**Interfaces:**
- Consumes: HTTP-API (Task 9), `CombatFixture` (Task 10).
- Produces: Szenarien mit `curl_multi`, je 20 Wiederholungen: Start + Portal, Start + Start (verschiedene Schlüssel), Start + Sync, Aktion + Aktion (gleiche Runde, verschiedene Schlüssel → genau eine gilt, die andere 409), Sieg-Aktion + Flucht, zwei parallele Siegaktionen mit gleichem Schlüssel, paralleler Boss-Erstsieg aus zwei Kämpfen desselben Charakters (nacheinander gestartet, Siegaktionen parallel; Meilenstein genau einmal). Nachher Datenbankprüfung: höchstens ein aktiver Kampf je Charakter, keine widersprüchliche Position, `combat_rewards`/Ledger/Meilenstein höchstens einmal, keine 500er, keine Deadlocks ohne Wiederholung.

- [ ] **Step 1:** Tests schreiben, laufen lassen; Gegenprobe im Bericht: vorübergehend `acquire` im Aktionspfad entfernen → Aktion + Aktion muss fehlschlagen (nicht committen).
- [ ] **Step 2:** PASS, Laufzeit der Suite < 120 s.
- [ ] **Step 3:** Commit `M3-B: HTTP-Wettlauftests mit mehreren PHP-Arbeitsprozessen und curl_multi`.

### Task 13: `sim:combat` und Balancing gegen die Zielwerte

**Files:**
- Create: `backend/src/Domain/Combat/Sim/Simulator.php`, `backend/src/Domain/Combat/Sim/SimplePlayerPolicy.php`
- Modify: `backend/src/Cli/Console.php` (`sim:combat`), `content/spells/*.json`, `content/enemies.json`, `docs/BALANCING.md` (Tabelle synchron + Abschnitt „Simulation M3“ mit Ergebnissen)
- Test: `backend/tests/Unit/Combat/SimulatorTest.php`, `backend/tests/Unit/Combat/BalanceTargetsTest.php`

**Interfaces:**
- Consumes: `CombatEngine` (rein, ohne DB), `CombatContent`, `DeckBuilder`.
- Produces: `php backend/bin/arcantis sim:combat [--school=<key>|all] [--enemy=<key>|all] [--runs=N] [--seed=S] [--csv=<pfad>]` – Ausgabe je Paarung Siegquote, Ø Runden, Ø Rest-LP, Reaktionshäufigkeit, Karteneinsatzquote; Spielerstufe = Gebietsstufe des Gegners (Boss: 3), Deck = `DeckBuilder::build` mit Tutorial-Freischaltungen.
- Produces: `SimplePlayerPolicy::choose(BattleState, int $slot, Rng): array` – einfache Strategie: Schild bei angekündigtem Schlag, Heilung unter 40 % LP, Partnerreaktion auslösen, wenn möglich, sonst größte bezahlbare Schadenskarte, Signatur sobald bezahlbar.

- [ ] **Step 1:** Failing tests: `SimulatorTest::testSameSeedSameResult`; `BalanceTargetsTest` (je Schule × jeder der 8 Gegner und Boss, 200 Läufe, feste Seeds): Standardgegner 75–95 % und Ø 3–7 Runden, Trainingspuppe ≥ 95 %, Boss 35–65 % und Ø 8–14 Runden, Spanne beste–schlechteste Schule je Gegner ≤ 15 Prozentpunkte; Spiegel-Schule gegen Schule (58 %) nur informativ ausgeben.
- [ ] **Step 2:** Werte in Zaubern/Gegnern anpassen, bis PASS; `BALANCING.md` Tabelle und JSON gleich (`SpellContentTest` grün), Budget 90–105 % oder begründet. Volle Simulation (`--runs=2000`) einmal laufen lassen, Ergebnisse mit Methode in `BALANCING.md`.
- [ ] **Step 3:** Commit `M3-B: sim:combat und Balancing aller Schulen gegen Gegner, Boss und Tutorial`.

### Task 14: Paketabschluss M3-B

**Files:**
- Modify: `docs/COMBAT_SYSTEM.md` (Essenz statt Energie, Hand 5, Tausch, Sternzeichen „verschoben“, Statusreihenfolge, Reaktionen, Recovery, Sperrreihenfolge inkl. `combat_idempotency`), `docs/BALANCING.md`, `docs/API.md`, `docs/DATABASE.md` (0007), `docs/SECURITY.md`, `docs/ANTI_CHEAT.md` (neue Meldungsarten), `docs/ARCHITECTURE.md` (Engine/Dienst-Schnitt, Snapshot statt Versionstabelle), `docs/TESTING.md`, `docs/PROGRESS.md` (M3-B-Abschnitt, §22 Nr. 4, 5 teilweise, 7, 8, 9, 13, 14, 15 Server, 16 mit Belegen; „Übergabe an M3-C“), `docs/KNOWN_ISSUES.md` (#44 abarbeiten, neue offene Punkte), `CHANGELOG.md` („Unveröffentlicht – M3-B“)
- [ ] **Step 1:** Volle Regression: `npm run typecheck && npm run lint && npm test`, PHPUnit komplett (inkl. `http-race`), PHPStan, `npm run build`, Playwright komplett (`--trace off`, vorher `ratelimit:clear`). Zahlen in PROGRESS/TESTING.
- [ ] **Step 2:** Doku aktualisieren; in „Übergabe an M3-C“ ausdrücklich: Client-Darstellung, Arena, Platzierung der Gegner in den Karten (M3-D), Playwright-Lauf je Reaktion (§14.3), echter Messpfad der Grafik-Automatik (KNOWN_ISSUES #44 Nr. 6) und die offenen Lade-Kleinigkeiten aus M3-A.
- [ ] **Step 3:** Commit `M3-B: Dokumentation und Abnahme des Pakets`.
