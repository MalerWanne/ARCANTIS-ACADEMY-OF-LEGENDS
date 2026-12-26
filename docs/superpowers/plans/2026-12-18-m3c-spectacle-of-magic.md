# M3-C „The Spectacle of Magic“ – Umsetzungsplan

> **Für ausführende Agenten:** PFLICHT-SKILL: superpowers:subagent-driven-development (oder superpowers:executing-plans). Schritte mit Checkbox (`- [ ]`).

**Ziel:** Aus der fertigen Server-Engine (M3-B) wird ein vollständig spielbarer, cinematischer Kampf im Client: Gegner in der Welt herausfordern, Übergang in eine von vier Arenen, Kartenhand, Zielwahl, eine eigene Choreografie je Zauber, lebendige Gegner, Boss-Inszenierung, Sieg/Niederlage und nahtlose Rückkehr. Vorher werden die Server-Restpunkte und die Balancing-Fragen aus der Direktive gelöst.

**Architektur:** Der Server bleibt einzige Autorität. Der Client spielt ausschließlich die Ereignisse aus `combat_events` ab (`client/src/battle/*`), rechnet keine Werte und erfindet keine Ereignisse. Arena als Phaser-Szene `BattleScene` im selben Spielobjekt wie `WorldScene`, Kartenhand/HUD/Ergebnis in React über der Leinwand. Choreografien sind Daten (`client/src/battle/vfx/*.json`), die eine kleine Abspiel-Engine in Phaser-Schritte übersetzt; jede Stufe respektiert die Grafikprofile Niedrig/Hoch/Ultra, „Kurze Animationen“ und „Reduzierte Bewegung“.

**Tech-Stack:** React 19, TypeScript strict, Vite 8, Phaser 4.3, zustand, Vitest, Playwright (`--trace off`); PHP 8.3 eigener Kern, MariaDB, PHPUnit, PHPStan Level 8; Figma `generate_image` für Grafik; ffmpeg/ffprobe für die Audioprüfung.

**Spec:** M3-C DEVELOPMENT DIRECTIVE (18.12.2026, Abschnitte 01–12, im Wortlaut in `docs/superpowers/specs/2026-12-18-m3c-directive.md`, wird mit diesem Plan committet) **und** `docs/superpowers/specs/2026-12-16-m3-first-duel-design.md` §8, §9.1–9.4, §14. Wo sich beide widersprechen, gilt die neuere Direktive.

---

## Entscheidungen zur Freigabe (vor Ausführung vom Nutzer zu bestätigen)

| Nr. | Entscheidung | Warum | Änderbar |
|---|---|---|---|
| E1 | **Ausstehende Belohnung statt Verlust:** Endet ein Kampf durch den Cron-Lauf mit `victory` (z. B. Verbrennung tötet den Gegner, während der Spieler offline ist), schreibt die Recovery weiterhin **keine** Belohnung, sondern markiert die Sitzung `reward_pending`. Die nächste **eigene** Anfrage des Spielers (jeder Kampf-POST oder Welt-Schreibzugriff über `checkCharacter`) vergibt die Belohnung über den normalen `RewardService`, genau einmal (`combat_rewards` UNIQUE). Abgebrochene Kämpfe (`aborted`) bleiben ohne Belohnung und ohne Verlust. | Direktive 02 „nicht unfair verloren“, Spec §14.5 „Recovery schreibt nie Belohnungen“ bleibt wörtlich erfüllt; ersetzt Ruling 22. | ja |
| E2 | **Kontrollierter Notausgang statt Hintertür:** Neuer Endpunkt `POST /api/v1/combat/abandon` – nur für den eigenen Kampf, nur wenn der Server selbst den Zustand als nicht ladbar/nicht fortsetzbar erkennt (Validierung schlägt fehl oder die Sitzung trägt die Markierung `engine_error`), sonst 409 `not_abandonable`. Ergebnis: `aborted`, Grund `combat_invalid`, keine Belohnung, kein Verlust, Charakter frei; idempotent, ratenbegrenzt, Audit-Eintrag. Zusätzlich speichert der Server Zustands-Fehler beim Speichern (`JsonException` u. Ä.) als `combat_invalid` statt 500. Die CLI `combat:release` bleibt Betreiberwerkzeug, schreibt aber ab jetzt einen Audit-Eintrag. Kein Web-Endpunkt für Staff (folgt mit Berechtigung in M7). | Direktive 01; kein Pfad, mit dem ein gesunder Kampf ohne Niederlage beendet werden kann (dafür gibt es „Flucht“). | ja |
| E3 | **Umfang Welt:** M3-C platziert die sieben regulären Gegner in den **vorhandenen** Karten (Trainingsarena: Puppe, Besen, Feuergeist; Bibliothek: Bücherwurm, Schattengeist; Akademieplatz: Frostling, Kristallwächter) – nötig für „Gegner in der Welt entdecken“. Runengolem und Boss bekommen ihre vollständige Darstellung in M3-C, sind aber erst mit der neuen Karte „Stilles Archiv“, der Bossquest und dem Kampfprotokoll in **M3-D** in der Welt erreichbar; bis dahin starten Tests sie über eine Test-Inhaltswurzel (`paths.content`, nur Testumgebung). | Neue Karte + Quest sind ein eigenes Paket; M3-C bleibt prüfbar. | ja |
| E4 | **Assets:** Grafik über Figma `generate_image` (freigegeben), zuerst nur das Qualitäts-Gate-Set (Task 14). **Keine** ForgeGUI-Credits, keine anderen kostenpflichtigen Generatoren. Fehlende Klänge prozedural bis 14.01.2027, Liste der zu ersetzenden Klänge in `ASSET_LICENSES.md`. | Direktive 09, Spec §13. | – |
| E5 | **Qualitäts-Gate ist ein Halt:** Nach Task 17 lege ich Screenshots und eine Bildschirmaufnahme vor und warte auf deine Freigabe, bevor die Serienproduktion (Teil D) beginnt. | Direktive 11. | – |

---

## Global Constraints

- Branch `claude/m3-the-first-duel`, Basis `f2b5686`. PR #1 bleibt offen. Kein Merge, keine produktive Installation.
- Server ist einzige Autorität. Der Client verändert nie Kampfwerte und erfindet keine Ereignisse; angezeigte LP/Essenz/Status stammen aus `CombatView` und den Ereignissen.
- Genau sechs Ränge: Game Master, Game Assistent, Helper, BETA TESTER, Premium, Spieler. Keine neuen Ränge.
- SQL nur über `Database::run/one/all/scalar`. Jede Migration `.up.sql` + `.down.sql` + Up/Down/Up-Test. Sperrreihenfolge wie COMBAT_SYSTEM §15.2.
- Idempotenz: jeder schreibende Kampfaufruf mit Kopf `Idempotency-Key` (UUID v4); der Client wiederholt eine Anfrage nach Netzfehler **mit demselben Schlüssel**.
- Sprache in Spiel und Doku Deutsch, Bezeichner Englisch. Zaubernamen exakt wie in `content/spells/*.json`.
- Grafikprofile `low | high | ultra` aus `client/src/state/graphicsProfile.ts` (`profileParams()`); `shortAnimations`, `reducedMotion`, `powerSaver` aus `client/src/state/settings.ts`. Reduzierte Qualität darf keine Kampfinformation entfernen (jede Information hat eine profilunabhängige Darstellung: Zahl, Symbol oder Text).
- Choreografie-Dauern: Übergang Welt→Arena 2,2 s voll, 0,8 s kurz, nur Blende bei reduzierter Bewegung (Spec §8.1). Signaturzauber voll ≤ 6,0 s, kurz ≤ 2,5 s; normale Zauber voll ≤ 2,0 s, kurz ≤ 1,0 s. Geschwindigkeit 1× / 2× / „Kurz“.
- Geprüfte Viewports (simuliert, nie als echtes Gerät bezeichnen): 667×375, 740×360, 844×390, 932×430, 1180×820, 1920×1080, plus Hochformat-Hinweis.
- Kartenhand ≤ 28 % der Höhe auf 667×375; Touch-Ziele ≥ 44×44 CSS-px; Safe Areas über `env(safe-area-inset-*)`.
- Spielbalance-Ziele (unverändert): Standardgegner 75–95 % Siege, 3–7 Runden; Boss 35–65 %, 8–14 Runden; Spanne beste–schlechteste Schule je Gegner ≤ 15 Prozentpunkte; normale Gegnerangriffe ≥ 60 % Treffer, Urteil ≥ 75 %.
- Assets: jedes Bild/jeder Klang in `docs/ASSET_LICENSES.md` mit Werkzeug, Prompt bzw. Job-ID, Datum, Nachbearbeitung. Keine fremden Spielassets. ForgeGUI-Speicher-URLs nie ins Repository.
- Ehrlichkeit: nichts als getestet markieren, was nicht lief; Messungen mit Methode; Platzhalter in KNOWN_ISSUES.
- Bestehende Tests bleiben grün (Stand 18.12.: PHPUnit 588, Vitest 220, Playwright 47).
- Kein `git stash`. Commit-Trailer wie in den bisherigen Paketen.

## Review Focus

1. **Antwort nach Netzabbruch geht verloren:** Der Spieler tippt „Wirken“, die Verbindung bricht, der Server hat die Runde schon aufgelöst → der Client wiederholt mit demselben `Idempotency-Key`, spielt die gespeicherten Ereignisse genau einmal ab, kein doppelter Zug, keine doppelte Animation → Task 7.
2. **App-Wechsel mitten in einer Choreografie:** `visibilitychange: hidden` während eines Signaturzaubers → beim Zurückkommen wird der Rest übersprungen, der angezeigte Zustand entspricht `GET combat/state`, Audio stoppt und startet sauber → Task 26.
3. **Asset fehlt oder lädt nicht** (404, Timeout, kaputtes Bild) → der Kampf läuft mit prozeduralem Ersatz weiter, kein schwarzer Bildschirm, Hinweis im Fehlerprotokoll → Task 9 und Task 26.
4. **Kleinster Bildschirm 667×375 mit Notch** → Kartenhand, Ziele, „Wirken“, Timer und LP-Leisten vollständig sichtbar und bedienbar, nichts unter der Safe Area → Task 10 und Task 26.
5. **Zweiter Tab desselben Charakters** wirkt einen Zauber → der erste Tab erhält `stale_state` mit aktuellem Zustand, spielt die verpassten Ereignisse ab (`since`) und zeigt keine veraltete Hand → Task 7.

---

## Teil A · Technische Restarbeiten (Server)

### Task 1: Notausgang und Fehlerpolitik beim Speichern

**Files:**
- Modify: `backend/src/Domain/Combat/CombatService.php`, `backend/src/Domain/Combat/CombatRecovery.php`, `backend/src/Domain/Combat/CombatRepository.php`, `backend/src/Http/Controller/CombatController.php`, `backend/src/Kernel/App.php`, `backend/src/Infra/Console.php`
- Create: `database/migrations/0008_combat_recovery_flags.up.sql` / `.down.sql` (Spalte `combat_sessions.engine_error TINYINT(1) NOT NULL DEFAULT 0`, `combat_sessions.reward_pending TINYINT(1) NOT NULL DEFAULT 0` – letztere nutzt Task 3)
- Test: `backend/tests/Integration/CombatAbandonTest.php`, Ergänzungen in `CombatApiTest.php`, `CombatRecoveryTest.php`, `MigrationTest.php`

**Interfaces:**
- Produces: `POST /api/v1/combat/abandon` Body `{combatRef}`, Kopf `Idempotency-Key`; Antworten 200 `{inCombat:false,status:'aborted',reason:'combat_invalid'}` | 409 `not_abandonable` | 409 `not_in_combat`. `CombatService::abandon(int $accountId, string $combatRef, string $idemKey): array`. `CombatRecovery::mustPropagate(\Throwable $e): bool` prüft jetzt die gesamte `getPrevious()`-Kette.

- [ ] **Step 1: Failing tests** – `testAbandonRejectsHealthyCombat` (409 `not_abandonable`, Sitzung unverändert), `testAbandonResolvesUnloadableState` (Zustand-JSON beschädigt → 200, `aborted`, `anti_cheat_events.kind='combat_invalid'`, `admin_audit_logs` Eintrag `combat.abandon`, EP/Gold/Zauber unverändert), `testAbandonIsIdempotent` (gleicher Schlüssel → gleiche Antwort, ein Audit-Eintrag), `testSaveFailureFromStateBecomesCombatInvalid` (Zustand erzeugt beim Kodieren `JsonException` → 409 statt 500, Sitzung `aborted`, `engine_error=1`), `testWrappedPdoExceptionPropagates`, `testReleaseCliWritesAudit`, Migration Up/Down/Up.
- [ ] **Step 2:** `cd backend && php tools/phpunit.phar -c phpunit.xml --filter 'CombatAbandon|SaveFailure|WrappedPdo|ReleaseCli'` → FAIL.
- [ ] **Step 3:** Umsetzen. `abandon` prüft in eigener Transaktion mit Sperrreihenfolge: Sitzung gehört dem Charakter, ist nicht terminal, und (`engine_error=1` **oder** `BattleState::fromArray` wirft). Fehler beim Speichern, die aus dem Zustand stammen (`JsonException`, `ValueError`, `TypeError` in `save`), laufen über `abortInvalid` und setzen `engine_error=1`; Infrastrukturfehler (PDO, auch verschachtelt) werden weitergeworfen. Ratenklasse `combat`.
- [ ] **Step 4:** Offene Kleinpunkte aus dem Abschlussreview M3-B mit erledigen: GET-Fallback `{invalid:true}` schreibt eine Logzeile `combat_view_error`; `API.md` korrekt formulieren; `ARCHITECTURE.md` Sperrreihenfolge um `characters` und `character_spawn_cooldowns` ergänzen; Test-Logger schreibt in ein Testverzeichnis, das `tearDown` löscht.
- [ ] **Step 5:** Gefilterte Tests grün, dann volle PHPUnit-Suite + PHPStan.
- [ ] **Step 6:** Commit `M3-C: Notausgang für beschädigte Kämpfe, Fehlerpolitik beim Speichern`.

### Task 2: Ereignisse `status_resist` und `announce_cancel`

**Files:**
- Modify: `backend/src/Domain/Combat/Engine/EventLog.php` (TYPES), `StatusEngine.php`, `EffectEngine.php`, `BossRules.php`, `EnemyAi.php`, `docs/COMBAT_SYSTEM.md`, `docs/KNOWN_ISSUES.md` (Nr. 54 schließen)
- Test: `backend/tests/Unit/Combat/StatusEngineTest.php`, `BossRulesTest.php`, `EffectEngineTest.php`

**Interfaces:**
- Produces: `status_resist` Payload `{target:int, status:string, reason:'immune'|'depth_guard'}`; `announce_cancel` Payload `{source:int, spell:string, reason:'source_defeated'|'stunned'|'phase_change'}`. Beide zählen gegen das Ereignisbudget von 32.

- [ ] **Step 1: Failing tests** – Betäubung gegen immunen Gegner erzeugt genau ein `status_resist` mit `reason:'immune'`; durch Tiefenschutz (> 2) verworfene Wirkung erzeugt `status_resist` mit `reason:'depth_guard'`; angekündigter Schlag eines betäubten/besiegten Wirkers bzw. bei Phasenwechsel erzeugt `announce_cancel`; Determinismus: gleicher Seed → identische Ereignisliste.
- [ ] **Step 2:** Tests laufen → FAIL (`unknown_event_type`).
- [ ] **Step 3:** Umsetzen; bestehende `SpellCoverageTest`/`ReactionFightTest`-Seeds bleiben gültig (Ruling 2: nur ändern, wenn das geprüfte Ereignis weiter auftritt, im Bericht nennen).
- [ ] **Step 4:** Volle PHPUnit + PHPStan grün.
- [ ] **Step 5:** Commit `M3-C: Ereignisse für Immunität und verfallene Ankündigungen`.

### Task 3: Ausstehende Belohnung nach Recovery-Sieg (E1)

**Files:**
- Modify: `backend/src/Domain/Combat/CombatRecovery.php`, `CombatGate.php`, `RewardService.php`, `CombatView.php`, `docs/COMBAT_SYSTEM.md` (§14.5-Tabelle), `docs/KNOWN_ISSUES.md`
- Test: `backend/tests/Integration/CombatRecoveryTest.php`, `CombatApiTest.php`

**Interfaces:**
- Consumes: Spalte `reward_pending` (Task 1).
- Produces: `checkCharacter()` vergibt im Kontext einer Spieleranfrage ausstehende Belohnungen; `CombatView` des letzten Kampfes trägt `rewardsGranted: {xp, gold, unlocked[], levelUp:bool}` genau in der Antwort, in der sie vergeben wurden. Neues Ereignis nicht nötig (`reward` existiert).

- [ ] **Step 1: Failing tests** – `testCronVictoryLeavesRewardPending` (Cron-Sieg: Ledger, Meilensteine, EP unverändert, `reward_pending=1`), `testNextPlayerRequestGrantsPendingReward` (nächster `world/move` oder `combat/state`-unabhängiger POST vergibt genau einmal, `reward_pending=0`), `testPendingRewardIsGrantedOnceUnderRace` (zwei parallele Anfragen → eine Vergabe, über `HttpRaceTest`-Infrastruktur), `testAbortedNeverPending`, bestehender `testRecoveryNeverWritesRewards` bleibt grün.
- [ ] **Step 2:** FAIL bestätigen.
- [ ] **Step 3:** Umsetzen. Die Vergabe läuft in der Transaktion der Spieleranfrage nach der Sperrreihenfolge; Recovery-Code bleibt ohne Zugriff auf `RewardService` (Test aus M3-B prüft das weiter).
- [ ] **Step 4:** Volle PHPUnit (inkl. `http-race`) + PHPStan grün.
- [ ] **Step 5:** Commit `M3-C: Ausstehende Belohnung nach Sieg während Abwesenheit`.

### Task 4: Kartendaten im Kampfzustand

**Files:**
- Modify: `backend/src/Domain/Combat/CombatView.php`, `docs/API.md`
- Test: `backend/tests/Integration/CombatApiTest.php`

**Interfaces:**
- Produces: `CombatView.cards: Record<spellKey, {key, name, school, rarity:'common'|'rare'|'signature', essence:int, mana:int, accuracy:int, target:string, speed:string, value:{kind:'damage'|'heal'|'shield'|'none', amount:int}, effects: {kind:string, status?:string, turns?:int, amount?:int}[], text:string}>` – alle Zauber im Deck des Spielers, aus dem **eingefrorenen** Snapshot (nicht aus dem aktuellen Content). Nur bei vollem Zustand, nicht bei `since`-Deltas.

- [ ] **Step 1: Failing test** – `testStateCarriesFrozenCardDefinitions`: Kampf starten, Content-Wert in der Test-Inhaltswurzel ändern, `GET combat/state` liefert weiter den alten Wert; Schlüsselmenge = Deckinhalt; keine Gegner-KI-Daten (`ai`) im Ergebnis.
- [ ] **Step 2–4:** FAIL → umsetzen → volle Suite grün.
- [ ] **Step 5:** Commit `M3-C: Kartendefinitionen aus dem Kampf-Snapshot`.

## Teil B · Balancing-Qualität (Server)

### Task 5: Boss ohne „ständig verfehlende Angriffe“

**Files:**
- Modify: `content/enemies.json`, ggf. `backend/src/Domain/Combat/Engine/BossRules.php`, `EnemyAi.php`, `backend/src/Domain/Combat/Sim/*`, `docs/BALANCING.md` §9, `docs/KNOWN_ISSUES.md` Nr. 46
- Test: `backend/tests/Unit/Combat/EnemyBalanceTest.php`, `BalanceTargetsTest.php`

**Interfaces:**
- Produces: Normale Bossangriffe ≥ 60 % Treffer (neuer Floor im `EnemyBalanceTest`), Urteil ≥ 75 %.

- [ ] **Step 1:** Varianten messen, je 2000 Läufe pro Paarung mit `php backend/bin/arcantis sim:combat`: (a) mehrere Angriffsstufen mit unterschiedlicher Stärke statt eines harten Treffers, (b) schulabhängige Resistenzen des Wächters, (c) LP-Anpassung, (d) Schild-/Absorptionsmechanik, (e) Schadensdeckel pro Treffer (max. 30 % der Spieler-LP), (f) KI: Wächter schlägt bevorzugt, wenn kein Schild liegt, und ruft Kristalle gezielt. Tabelle aller Varianten mit Siegquote je Schule, Runden, Spanne in `BALANCING.md` §10.
- [ ] **Step 2: Failing test** – `EnemyBalanceTest::testBossAttacksMeetHitFloor` (alle schädigenden Bossangriffe ≥ 60) und Schadensdeckel-Test, falls (e) gewählt.
- [ ] **Step 3:** Beste Variante umsetzen, die alle Zielwerte erfüllt (Boss 35–65 %, 8–14 Runden, Spanne ≤ 15). Erfüllt keine Variante alles: die beste nehmen, Abweichung offen in BALANCING und KNOWN_ISSUES.
- [ ] **Step 4:** `BalanceTargetsTest` (≤ 120 s) + volle Suite grün; 2000-Lauf-Referenz aktualisiert.
- [ ] **Step 5:** Commit `M3-C: Boss fordert durch Taktik statt Fehlschläge`.

### Task 6: Elementare Gegnerangriffe mit Nutzen für Resistenzen

**Files:**
- Modify: `content/enemies.json`, `backend/src/Domain/Combat/Engine/Formulas.php` (Schulkreis genau einmal anwenden), `docs/BALANCING.md`, `docs/KNOWN_ISSUES.md` (Ruling 48 aufheben)
- Test: `backend/tests/Unit/Combat/FormulasTest.php`, `EnemyBalanceTest.php`, neuer `ElementalResistanceTest.php`

- [ ] **Step 1: Failing tests** – `testCircleModifierAppliedOnce` (elementarer Angriff: Kreis-Modifikator ±15 genau einmal); `testKristallschildReducesElementalAttack` (Frostling/Feuergeist/Schattengeist greifen elementar an; mit Kristallschild sinkt der Schaden messbar); `testAtLeastThreeEnemiesAttackElementally`.
- [ ] **Step 2–3:** FAIL → Feuergeist (Inferno), Frostling (Frost), Schattengeist (Umbra) und nach Messung ggf. Bücherwurm (Astral) elementar machen; Doppelzählung beheben; neu balancieren.
- [ ] **Step 4:** 2000-Lauf-Referenz; alle Zielwerte und Spanne ≤ 15 halten, sonst offenlegen. Volle Suite grün.
- [ ] **Step 5:** Commit `M3-C: Elementare Gegnerangriffe, Resistenzen wirken`.
- [ ] **Step 6: Regression nach Teil A und B (Direktive 01):** PHPUnit komplett inkl. `http-race`, PHPStan, `npm run typecheck && npm run lint && npm test`, `npm run build`, Dev-DB migrieren, `php backend/bin/arcantis ratelimit:clear`, Playwright komplett (`--trace off`). Zahlen in TESTING/PROGRESS.

## Teil C · Kampf-Client und Qualitäts-Gate

### Task 7: Kampf-Netzschicht und Zustand

**Files:**
- Create: `client/src/battle/types.ts`, `client/src/battle/combatApi.ts`, `client/src/battle/combatStore.ts`
- Test: `client/src/battle/combatApi.test.ts`, `client/src/battle/combatStore.test.ts`

**Interfaces:**
- Produces:
  - `type CombatEventType` = alle Werte aus `EventLog::TYPES` + `'status_resist' | 'announce_cancel'`; `interface CombatEvent { seq: number; round: number; type: CombatEventType; payload: Record<string, unknown> }`; `interface CombatView` = Spiegel von `CombatView.php` inkl. `cards` (Task 4) und `rewardsGranted` (Task 3).
  - `combatApi.start(spawnKey: string): Promise<CombatView>`, `.action(a: {combatRef: string; round: number; expectedVersion: number; action: 'cast'|'pass'|'flee'; cardInstance?: string; targetSlot?: number})`, `.exchange(...)`, `.resume(combatRef)`, `.abandon(combatRef)`, `.state(since?: number)`. Jede schreibende Methode erzeugt einen UUID-v4-`Idempotency-Key` und wiederholt bei `ApiError.isNetwork` bis zu 3× mit **demselben** Schlüssel (Backoff 0,5/1/2 s).
  - `useCombat` (zustand): `{ view: CombatView|null; queue: CombatEvent[]; ui: 'idle'|'entering'|'choosing'|'confirming'|'resolving'|'result'|'leaving'; selectedCard: string|null; selectedTarget: number|null; applyResponse(v: CombatView): void; dequeue(n: number): void }`. `applyResponse` hängt nur Ereignisse mit `seq > lastSeq` an (keine Doppelten), übernimmt `error.details.state` bei 409.
- [ ] **Step 1: Failing tests** – gleicher Schlüssel bei Wiederholung nach Netzfehler; 409 `stale_state` übernimmt Zustand und reiht nur neue Ereignisse ein; Ereignisse mit bekannter `seq` werden verworfen; `ui` wechselt nach Bestätigung auf `confirming` und erst mit der Antwort auf `resolving`; keine Werte werden lokal verändert (Store hat keine Setter für hp/essence).
- [ ] **Step 2–4:** `npm test -- battle` FAIL → umsetzen → grün; `npm run typecheck && npm run lint`.
- [ ] **Step 5:** Commit `M3-C: Kampf-Netzschicht und Zustand im Client`.

### Task 8: Ereignis-Abspieler und Choreografie-Format

**Files:**
- Create: `client/src/battle/eventPlayer.ts`, `client/src/battle/vfx/choreography.ts`, `client/src/battle/vfx/schema.json`, `client/src/battle/vfx/_fallback.json`
- Test: `client/src/battle/eventPlayer.test.ts`, `client/src/battle/vfx/choreography.test.ts`

**Interfaces:**
- Produces:
  - `type StepKind = 'rune_circle'|'camera_focus'|'camera_zoom'|'particles'|'projectile'|'beam'|'area'|'portal'|'summon'|'ground_effect'|'shake'|'slowmo'|'flash'|'darken'|'sfx'|'wait_for_event'|'hit_react'|'number'|'status_icon'|'banner'`.
  - `parseChoreography(json: unknown): Choreography` (wirft `ChoreographyError` mit Pfad); `Choreography = { key: string; full: Step[]; short: Step[] }`; jeder Schritt `{ kind: StepKind; at: number /*ms*/; dur: number; params: Record<string, unknown>; minProfile?: 'low'|'high'|'ultra' }`.
  - `planPlayback(events: CombatEvent[], ctx: { speed: 1|2|'short'; profile: GraphicsProfile; reducedMotion: boolean; choreos: Map<string, Choreography> }): PlaybackItem[]` – reine Funktion; gruppiert je `cast` alle Folgeereignisse bis zum nächsten `cast`/`round_start`; filtert Schritte unter `minProfile`, kürzt bei `short`, ersetzt bei `reducedMotion` `shake`/`slowmo`/`camera_zoom` durch nichts; **jedes** Ereignis erzeugt mindestens ein informationstragendes Element (`number`, `status_icon` oder `banner`), auch auf `low`.
- [ ] **Step 1: Failing tests** – Gruppierung; Dauerobergrenzen aus den Global Constraints; `low` behält alle Zahlen/Symbole; `reducedMotion` entfernt Kamerabewegung; unbekannter Zauber → `_fallback.json`; unbekannter Ereignistyp → Banner „Unbekanntes Ereignis“ + Fehlerprotokoll statt Absturz; Parser lehnt unbekannte `kind` und Dauer > 6000 ab.
- [ ] **Step 2–4:** FAIL → umsetzen → grün.
- [ ] **Step 5:** Commit `M3-C: Ereignis-Abspieler und datengetriebene Choreografien`.

### Task 9: `BattleScene`, Arena-Gerüst und Übergang

**Files:**
- Create: `client/src/battle/BattleScene.ts`, `client/src/battle/arenas.ts`, `client/src/battle/layout.ts`, `client/src/battle/transition.ts`, `client/src/battle/stepRunner.ts`, `client/src/battle/assets.ts`
- Modify: `client/src/game/createGame.ts` (Szene `battle` registrieren), `client/src/game/WorldScene.ts` (Herausfordern-Interaktion bei `nearEnemy`, Einfrieren der Welt), `client/src/game/bus.ts` (Ereignisse `challenge`, `battleEnter`, `battleLeave`)
- Test: `client/src/battle/layout.test.ts`, `client/src/battle/transition.test.ts`, `client/src/battle/assets.test.ts`, `e2e/battle-enter.spec.ts`

**Interfaces:**
- Produces: `ARENAS: Record<ArenaKey, ArenaDef>` mit `ArenaKey = 'training'|'library'|'courtyard'|'archive'`; `arenaForEnemy(enemyKey: string): ArenaKey` (Tabelle Spec §8.1); `slotPosition(team: 0|1, index: number, count: number, w: number, h: number): {x:number;y:number;scale:number}` für bis zu 4 gegen 4; `transitionTimeline(opts: {short: boolean; reducedMotion: boolean}): {step: 'rune'|'wave'|'zoom'|'darken'|'arena'|'glide'|'banner'; at: number; dur: number}[]` (Summe 2200 / 800 / nur Blende); `StepRunner.run(item: PlaybackItem): Promise<void>`; `loadBattleAssets(arena: ArenaKey): Promise<{ ok: boolean; missing: string[] }>` mit prozeduralem Ersatz für jedes fehlende Asset.
- [ ] **Step 1: Failing tests** – Slot-Positionen überschneiden sich nicht auf allen 6 Viewports; Übergangssummen; fehlendes Asset → Ersatztextur, `missing` gefüllt, kein Wurf.
- [ ] **Step 2–4:** FAIL → umsetzen mit prozeduralen Platzhaltern (Runenkreis als Shader/RenderTexture, Partikel nach `profileParams().particles`) → grün.
- [ ] **Step 5: E2E** `battle-enter.spec.ts`: Login → Trainingsarena → zur Übungspuppe → „Herausfordern“ → Übergang → Arena sichtbar mit beiden Teilnehmern; Server-Fehler beim Start → Meldung, Welt bleibt. Lauf auf 667×375 und 1920×1080 grün.
- [ ] **Step 6:** Commit `M3-C: Arena-Szene, Positionen und Übergang aus der Welt`.

### Task 10: Kartenhand, Zielwahl und Kampf-HUD

**Files:**
- Create: `client/src/battle/ui/SpellCard.tsx`, `CardHand.tsx`, `CardDetail.tsx`, `BattleHud.tsx`, `EssenceCrystals.tsx`, `TurnTimer.tsx`, `battle.css`, `client/src/battle/ui/cardRules.ts`, `client/src/battle/ui/fan.ts`
- Modify: `client/src/app/screens/` (Kampf-Overlay einhängen)
- Test: `client/src/battle/ui/fan.test.ts`, `cardRules.test.ts`, `e2e/battle-cards.spec.ts`

**Interfaces:**
- Consumes: `useCombat` (Task 7), `CombatView.cards` (Task 4).
- Produces: `fanLayout(count: number, width: number, height: number): {x:number;y:number;rot:number;scale:number}[]`; `cardBlockReason(card: CardDef, you: CombatView['you']): string | null` – nur Anzeige (z. B. „2 Essenz fehlen“, „1 Mana fehlt“), der Server prüft unabhängig.
- [ ] **Step 1: Failing tests** – Fächer passt in ≤ 28 % Höhe bei 667×375 und Touch-Ziele ≥ 44 px; Begründungstexte für Essenz/Mana; Ziel automatisch bei Selbstzauber; Tausch-Knopf zeigt verbleibende Täusche und ist bei 0 deaktiviert mit Grund; Hinweis „Aussetzen spart Essenz“ (Ruling 27).
- [ ] **Step 2–4:** FAIL → umsetzen: Karte = zugängliches Element (`role="button"`, Fokus, Enter/Leertaste), Langdruck/Rechtsklick öffnet Detail, Hand fährt während `resolving` weg; neue Karten fliegen animiert vom Stapel in die Hand (`draw`/`mercy_draw`-Ereignisse), bei `reducedMotion` nur Einblenden. Kartenrahmen als SVG „Arkane Buchmalerei“ mit Seltenheitsgravur (Signatur mit Schimmer, ab `high`).
- [ ] **Step 5: E2E** `battle-cards.spec.ts`: Karte wählen → Ziel → Wirken → Ereignisse abgespielt → LP-Leiste entspricht Server; nicht bezahlbare Karte zeigt Grund; Tausch; Aussetzen; Flucht → zurück in der Welt an der Startposition. 6 Viewports.
- [ ] **Step 6:** Commit `M3-C: Kartenhand, Zielwahl und Kampf-HUD`.

### Task 11: Audioprüfung und Einbindung der vorhandenen ForgeGUI-Klänge

**Files:**
- Create: `tools/audio/audit.mjs` (ffprobe/ffmpeg: Dauer, Abtastrate, Kanäle, Integrated Loudness LUFS, True Peak, Stille am Anfang/Ende, Clipping, Schleifennaht-Differenz für Musik), `tools/audio/convert.mjs` (Ausgabe `.ogg` Opus + `.m4a` AAC, Ziel −16 LUFS SFX / −18 LUFS Musik, True Peak ≤ −1 dBTP), `client/public/audio/` (konvertierte Dateien), `client/src/audio/cues.ts`, `client/src/audio/combatAudio.ts`
- Modify: `docs/ASSET_LICENSES.md` (je Datei: Job-ID, Prüfwerte, Zuordnung; Liste „noch zu ersetzen“), `client/src/audio/engine.ts`
- Test: `client/src/audio/cues.test.ts`, `client/src/audio/combatAudio.test.ts`

**Interfaces:**
- Produces: `CUES: Record<CueKey, { file?: string; procedural: ProceduralSpec }>` mit `CueKey` = `spell.<key>.cast|hit`, `enemy.<key>.attack|hit|defeat`, `ui.draw|select|confirm|essence_gain|essence_spend|exchange`, `reaction.<key>`, `music.battle|boss|victory|defeat|tutorial`, `result.levelup`, `transition.enter`; `playCue(key: CueKey): void` lädt Datei (Format nach `canPlayType`, m4a für Safari), fällt bei Fehler/fehlender Datei auf prozedural zurück.
- [ ] **Step 1:** Die 19 vorhandenen Generierungen (Job-IDs aus `ASSET_LICENSES.md`) über `generation_status` abrufen und lokal speichern – **keine neue Generierung, keine Credits**. Audit-Bericht nach `docs/AUDIO_AUDIT.md` (Messwerte je Datei, Urteil: übernehmen / nachbearbeiten / ersetzen). Hörurteil ist nicht möglich → ausdrücklich „nicht nach Gehör geprüft“ vermerken.
- [ ] **Step 2: Failing tests** – jede `CueKey` hat einen prozeduralen Rückfall; fehlende Datei → prozedural ohne Ausnahme; Lautstärke folgt `sfxVolume`/`musicVolume`; Musik-Schleife ohne Lücke (Crossfade-Parameter).
- [ ] **Step 3–4:** Umsetzen → grün; Bundle-Prüfung: Audio wird erst bei Kampfbeginn geladen.
- [ ] **Step 5:** Commit `M3-C: Audioprüfung und Kampfklang mit prozeduralem Rückfall`.

### Task 12: Gegner-Teile-Rig und Kampfanimationen der Spielerfigur

**Files:**
- Create: `client/src/battle/enemyRig.ts`, `client/src/battle/enemyManifest.ts`, `client/src/battle/playerBattleAnim.ts`
- Modify: `client/src/game/rig/animator.ts` (Zustände `cast`, `hit`, `victory`, `defeat`, `battle_idle`)
- Test: `client/src/battle/enemyRig.test.ts`, `client/src/game/rig/animator.test.ts`

**Interfaces:**
- Produces: `EnemyRigDef = { key: string; parts: {id: string; texture: string; pivot: [number, number]; parent?: string; z: number}[]; anims: Record<'idle'|'attack'|'cast'|'hit'|'heal'|'defeat', Keyframe[]> }`; `createEnemyRig(scene: Phaser.Scene, def: EnemyRigDef): EnemyRig` mit `play(anim, opts?)`, `setStatusTint(key)`, `destroy()`. Ohne Textur: prozedurale Silhouette.
- [ ] **Step 1–4:** Failing tests (Keyframe-Interpolation, Hierarchie, `defeat` endet unsichtbar, `reducedMotion` ersetzt Schweben durch statische Pose) → umsetzen → grün.
- [ ] **Step 5:** Commit `M3-C: Teile-Rig für Gegner, Kampfanimationen der Figur`.

### Task 13: Choreografie-Engine in Phaser und Treffer-Rückmeldung

**Files:**
- Modify: `client/src/battle/stepRunner.ts`, `client/src/battle/BattleScene.ts`
- Create: `client/src/battle/feedback.ts` (Zahlen, Krit, Verfehlt, Immun, Absorbiert, Schildbruch, Essenz +/−, Statussymbole), `client/src/battle/icons/` (SVG-Statussymbole)
- Test: `client/src/battle/feedback.test.ts`, `e2e/battle-feedback.spec.ts`

- [ ] **Step 1–4:** Failing tests: jede `StepKind` hat einen Runner; Rückmeldung für `damage`, `heal`, `crit`, `miss`, `status_resist`, `absorb`, `shield_break`, `status_add/expire`, `essence_gain`, Essenzverbrauch bei `cast` → sichtbares Element mit Text/Symbol (prüfbar über `data-feedback` im DOM-Spiegel für Tests) → umsetzen → grün.
- [ ] **Step 5:** Commit `M3-C: Choreografie-Engine und Treffer-Rückmeldung`.

### Task 14: Gate-Assets erzeugen (Figma)

**Files:**
- Create: `tools/assets/battle/` (Zuschnitt, Freistellung, Zerlegung in Teile, WebP/Atlas), `client/public/battle/training/*`, `client/public/battle/enemies/runaway_fire_spirit/*`, `client/public/battle/summons/feuerwyrm/*`, `client/public/battle/cards/{inferno.glutfunke,frost.kristallschild,inferno.ruf_des_feuerwyrms}.webp`
- Modify: `docs/ART_DIRECTION.md` (Kampf-Stilregeln), `docs/ASSET_LICENSES.md`

- [ ] **Step 1:** Stil-Prompt aus `ART_DIRECTION.md` um Kampfregeln erweitern (Licht von oben links, Palette, Konturen, keine Schrift im Bild).
- [ ] **Step 2:** Mit Figma `generate_image` erzeugen: Arena-Hintergrund Trainingsarena (Ebenen für Tiefe), Feuergeist (freistellbar, in 4–6 Teile zerlegbar), Feuerwyrm-Beschwörung (Kopf, Hals, Körper, Flügel getrennt zerlegbar), 3 Kartenillustrationen, 3 Effekttexturen (Flammenzunge, Glut, Eissplitter). Höchstens 3 Versuche je Asset; jeder Versuch mit Prompt in `ASSET_LICENSES.md`.
- [ ] **Step 3:** Pipeline: Freistellen, Zerlegen, WebP, Atlas; Größenbudget Gate-Set ≤ 2,5 MB.
- [ ] **Step 4:** Commit `M3-C: Gate-Assets Trainingsarena, Feuergeist, Feuerwyrm, drei Karten`.

### Task 15: Gate-Choreografien

**Files:**
- Create: `client/src/battle/vfx/inferno.glutfunke.json`, `frost.kristallschild.json`, `inferno.ruf_des_feuerwyrms.json`, `client/src/battle/arenas/training.ts` (Kreis, Runen, Licht, schwebende Kristalle, Umgebungsanimation je Profil)
- Test: `client/src/battle/vfx/gate.test.ts`

- [ ] **Step 1:** Ruf des Feuerwyrms nach Direktive 06: glühendes Portal öffnet sich → Wyrm steigt empor (Teile-Animation) → Brüllen (Kamera-Schub, Klang) → Flammenatem (Partikel + Textur, Bahn auf Ziel) → Treffer → Wyrm zerfällt in Glut; volle und kurze Fassung.
- [ ] **Step 2:** Glutfunke (Projektil + Einschlag) und Kristallschild (Eiskristalle formen Kuppel, Schildblase bleibt sichtbar bis `shield_break`/Ablauf).
- [ ] **Step 3: Test** – Choreografien parsen, Dauern einhalten, `low` behält Zahlen und Schildanzeige.
- [ ] **Step 4:** Commit `M3-C: Gate-Choreografien Glutfunke, Kristallschild, Ruf des Feuerwyrms`.

### Task 16: Spielbarer Gate-Ausschnitt

**Files:**
- Modify: Testinhalt `backend/tests/Support/fixtures/content-gate/` (Inferno-Charakter Stufe 3 mit den drei Gate-Karten gegen Feuergeist, nur Testumgebung), `e2e/battle-gate.spec.ts`

- [ ] **Step 1:** E2E-Lauf vom Herausfordern bis zum Sieg mit Glutfunke, Kristallschild und Ruf des Feuerwyrms (fester Test-Seed), Rückkehr in die Welt; Bildschirmaufnahme über Playwright `recordVideo` (1280×720, Hoch-Profil) und eine Aufnahme 844×390.
- [ ] **Step 2:** Screenshots je Phase (Übergang, Hand, Zielwahl, Glutfunke-Einschlag, Schildkuppel, Wyrm-Portal, Flammenatem, Sieg) auf 667×375, 844×390, 1920×1080 bei `deviceScaleFactor: 2`; dieselben Szenen auf `low`.
- [ ] **Step 3:** Leistungsmessung im Gate (Chromium, 4× CPU-Drosselung, 844×390): Bilder/s während des Wyrms (Median, 1-%-Tief), JS-Heap, Assetgröße. Ausdrücklich als Emulation gekennzeichnet.
- [ ] **Step 4:** Commit `M3-C: Spielbarer Gate-Ausschnitt mit Aufnahmen`.

### Task 17: Gate-Review und Vorlage (HALT)

- [ ] **Step 1:** Visuelles Review mit dem Skill `ui-design-review` und `premium-ui-ux`: Konsistenz mit „Arkane Buchmalerei“, Lesbarkeit, Touch, Kontrast; Befunde beheben.
- [ ] **Step 2:** Bericht `docs/reviews/2026-12-M3C-gate.md` mit Screenshots, Video, Messwerten, offenen Schwächen.
- [ ] **Step 3:** **Halt.** Dem Nutzer vorlegen. Teil D beginnt erst nach ausdrücklicher Freigabe; Änderungswünsche fließen vorher in eine Ergänzung dieses Plans.

## Teil D · Serienproduktion (nach Gate-Freigabe)

Jede Aufgabe folgt dem Muster der Gate-Aufgaben (Assets → Choreografie/Rig → Test → Screenshot-Review) und dem im Gate bestätigten Stil. Details, die das Gate ändert, kommen als Plan-Ergänzung vor Task 18.

### Ergänzung nach Gate-Freigabe (26.12.2026)

- Gate freigegeben: Stil „Arkane Buchmalerei“ wie in `docs/reviews/2026-12-M3C-gate.md` gezeigt gilt für Teil D unverändert.
- Kristallschild bleibt bei 125 % des Kartenbudgets (Ruling 9 durch den Nutzer bestätigt).
- Spielfigur bleibt in Teil D im bisherigen Stil; der hochwertigere Figurenstil folgt später.
- Asset-Säume der Gate-Assets werden kostenfrei über die Pipeline (Farbkorrektur) behoben, keine Neugenerierung.
- Keine ForgeGUI-Generierung (Teil 2 braucht erneute Freigabe); neue Klänge bleiben prozedurale Platzhalter.
- Bilder für Teil D erzeugt der Controller über Figma (Ruling 3); Rohdaten unter `.superpowers/series-assets/` (gitignored), Prompts wörtlich in `ASSET_LICENSES.md`.

### Task 18: Arenen Bibliothek der Geheimnisse, Verzauberter Innenhof, Stilles Archiv
- Je Arena: Hintergrund mit Tiefenebenen, eigener Kampfkreis und Runen, Lichtstimmung, Umgebungsanimation (Bibliothek: schwebende Bücher; Innenhof: Eisnebel, Blütenblätter; Archiv: Staub im Lichtschacht, Siegel), schwebende Kristalle, Schatten je Profil. Test: Positionen, Profilverhalten, Screenshots je Arena × 3 Viewports. Commit je Arena.

### Task 19: Alle 24 Karten
- 21 weitere Illustrationen (Figma), Effektsymbole, Detailtexte aus `CombatView.cards`. Test: jede Spell-ID hat Illustration oder prozeduralen Ersatz + Eintrag in `ASSET_LICENSES.md`; Visueller Abgleich aller Karten in einer Übersichtsseite (nur Dev).

### Task 20: Lebendige Gegner (7 + Arkaner Kristall)
- Besen, Puppe, Bücherwurm, Schattengeist, Frostling, Kristallwächter, Runengolem, Arkaner Kristall: Bild, Teile, alle 8 Animationen (Leerlauf, Atmen/Schweben, Angriff, Zauber, Treffer, Heilung, Status, Niederlage). Test je Gegner: `EnemyRigDef` vollständig, Screenshot-Reihe.

### Task 21: Signaturzauber Frost, Tempest, Nature, Umbra
### Task 22: Signaturzauber Celestial, Astral, Chronos
- Choreografien exakt nach Direktive 06, je Zauber eigene Bewegung, Kamera, Licht, Klang, Trefferreaktion; Beschwörungen als zerlegte KI-Bilder. Prüfkriterium: kein Signaturzauber teilt mehr als den Runenkreis mit einem anderen (Test vergleicht Schrittfolgen). Video-Frames je Zauber im Review.

### Task 23: Grund- und Zweitzauber (14) und vier Elementarreaktionen
- Eigene Choreografie je Zauber (Test: keine zwei Choreografien mit identischer Schrittfolge), Reaktionsinszenierungen Wildfeuer, Kristallentladung, Arkane Finsternis, Raumzeitbruch; vollständige Ereignisabdeckung (Test listet alle `CombatEventType` und verlangt je eine Darstellung).

### Task 24: The Forgotten Guardian
- Cinematische Vorstellung (Erwachen aus dem Regal, Titelband), Bossmusik (vorhandene ForgeGUI-Musik falls Audit „übernehmen“, sonst prozedural), Phase 1 Runenschild mit großem Schulsymbol, Phase 2 Kristallbeschwörung mit Verbindungsstrahl, Phase 3 Urteil mit Rundenzähler und `announce_cancel`-Darstellung, Phasenzwischenspiele, Niederlage (zerfällt zu Buchseiten). Test über Test-Inhaltswurzel (E3).

## Teil E · Integration, Robustheit, Abnahme

### Task 25: Gegner in der Welt, Sieg/Niederlage, Rückkehr
- `enemy_spawn`/`combat_zone` für die sieben regulären Gegner in `arcantis.arena`, `arcantis.library`, `arcantis.plaza` (Placement-Test wie M2: keine Portale/Wanderwege, Distanzregel), Gegner sichtbar mit Leerlaufanimation in der Welt, Abklingzeit sichtbar. Sieg-Bildschirm (Banner, EP-Leiste, Gold, freigeschaltete Zauber, Statistik, Stufenaufstieg mit Lichtstrahl), Niederlage („ohne Verlust in Sicherheit gebracht“), ausstehende Belohnung (E1) wird beim nächsten Betreten angezeigt. Rückkehr auf die Serverposition.

### Task 26: Mobile Robustheit
- `visibilitychange` → laufende Choreografie abbrechen, Audio pausieren, beim Zurückkehren `resume` + `state(since)`; Netzabbruch-Anzeige und Wiederverbindung; Kontextverlust der Leinwand; Asset-Fehler; Safe Areas; Grafikprofile inkl. Energiesparmodus; `shortAnimations` und Geschwindigkeitswahl 1×/2×/Kurz im Einstellungsmenü. Notausgang-Dialog (E2) erscheint nur nach Server-Antwort `combat_invalid`/`not_abandonable`-Prüfung.

### Task 27: End-to-End-Suite
- Playwright gemäß Direktive 12: Kampfstart aus der Welt, Arenenübergang, Kartenwahl, Zielwahl, Zauberanimation, Statuseffekte, je Elementarreaktion ein Lauf (Spec §14.3), Sieg, Niederlage, Flucht, Wiederverbindung mitten im Kampf, gleichzeitige und wiederholte Requests (zwei Tabs, doppeltes Absenden), fehlerhafte Assets (Route-Abbruch), reduzierte Grafik, alle 6 Viewports, Boss über Test-Inhaltswurzel.

### Task 28: Leistungsmessung
- `docs/PERFORMANCE.md`: Bundle-Größen (Kern vs. Kampf-Chunks), Ladezeit erster Kampf (simuliert 4G/„Fast 3G“), Bilder/s und Speicher je Profil bei 4× CPU-Drosselung für Arena-Leerlauf, normalen Zauber, jeden Signaturzauber, Bossphase 3; Methode und Grenzen (Emulation ≠ Gerät).

### Task 29: Regression, Doku, Abschlussreview
- Volle Regression (PHPUnit inkl. `http-race`, PHPStan, typecheck, lint, Vitest, Build, Playwright komplett mit `ratelimit:clear` und migrierter Dev-DB). Doku: COMBAT_SYSTEM, API, DATABASE (0008), ARCHITECTURE (Battle-Client), ART_DIRECTION, ASSET_LICENSES, TESTING, PERFORMANCE, PROGRESS (M3-C-Abschnitt, „Übergabe an M3-D“), KNOWN_ISSUES, CHANGELOG. Abschlussbericht `docs/reviews/2026-12-M3C-final.md` mit echten Screenshots, Testergebnissen, Messwerten, offenen Punkten.

---

## Übergabe an M3-D (nicht Teil dieses Plans)

Karte „Stilles Archiv“ mit Runengolem und Boss in der Welt, Bossquest, Kampfprotokoll-Panel (Spec §9.5), Kampftutorial als Quest „Die erste Prüfung“ im Weltablauf, Hetzner-Staging-Paket mit Anleitungen (Spec §14.10), ForgeGUI Teil 2 ab 14.01.2027 nach erneuter Kostenfreigabe.
