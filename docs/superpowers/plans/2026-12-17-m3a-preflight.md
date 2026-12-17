# M3-A – Stabilisierung und Performance – Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Die Welt kampfsicher machen (eine Sperrreihenfolge, Zustandsversion, idempotenter, serverseitig geprüfter Kampfbeginn), Ladefehler abfangen und die Grafik in echte Profile Niedrig/Hoch/Ultra überführen – als Fundament für die Kampf-Engine in M3-B.

**Architecture:** Jede schreibende Welt- und Kampfanfrage sperrt zuerst `character_combat_state` (`CombatLock`), dann die Position. `CombatGate::begin` prüft Zone, Abstand, Stufe, Flags und Abklingzeit in derselben Transaktion und ruft eine Fabrik für die Kampfsitzung auf (in M3-B die Engine; hier nur in Tests eine Attrappe – es entsteht **kein** HTTP-Endpunkt ohne Engine). Idempotenz ist an Charakter, Endpunkt und Request-Hash gebunden. Client: Ladeaufgaben mit Zeitlimit, einmaliger Wiederholung, Ersatzgrafik und Fehlerseite; Grafikprofile als reine Funktion, die Szene, Umgebung und Audio steuert.

**Tech Stack:** PHP 8.3 eigener Kern, MariaDB, PHPUnit/PHPStan 8; React 19, Zustand, Phaser 4.3, Vitest, Playwright (`--trace off`).

**Spec:** `docs/superpowers/specs/2026-12-16-m3-first-duel-design.md` – Abschnitte 6.1–6.5 und 14.4–14.5 (14 hat Vorrang).

## Global Constraints

- Sprache in Spiel und Doku Deutsch, Bezeichner Englisch.
- Server ist einzige Autorität; SQL nur über `Database::run/one/all/scalar` mit Platzhaltern.
- Sperrreihenfolge überall: `character_combat_state` → `character_positions` → `combat_sessions` → `combat_participants`/Belohnungstabellen.
- Idempotenz: UNIQUE `(character_id, idem_key)`, gespeichert Endpunkt + SHA-256 des kanonischen Inhalts + Antwort (Status + Body), 24 h; gleicher Inhalt → gespeicherte Antwort, anderer Inhalt oder Endpunkt → 422 `idempotency_conflict`; Eintrag in derselben Transaktion wie die Wirkung.
- Leseanfragen (`GET`) schreiben keinen Kampfzustand.
- Zonenprüfung beim Herausfordern: gleiche Karte, Abstand ≤ 2,2 Kacheln (Client 1,9), `minLevel`, `requiresFlag`, Charakter idle, Abklingzeit. Fehlercodes: `too_far`, `wrong_map`, `level_too_low`, `locked`, `cooldown`, `in_combat`, `unknown_spawn`.
- Abklingzeit nach Sieg: Standard 60 s, Trainingspuppe 0, Boss 600 s.
- Laden: 15 s je Asset, 60 s gesamt, eine automatische Wiederholung; Fehlerseite mit „Erneut laden“, „Zum Hauptmenü“, „Technische Details“. Kein endlos schwarzer Bildschirm.
- `client_error_logs`: nur Konto-ID der Sitzung, Asset-Schlüssel, Fehlerart, Viewport, Profil, Build-Version; 30 Tage Aufbewahrung.
- Profile: Niedrig (Auflösung 0,75 × CSS-Pixel, DPR ≤ 1, Partikel 15, 0 dynamische Lichter, Blob-Schatten, keine Hintergrundanimation, keine Kreaturen, kein Hall), Hoch (DPR ≤ 1,5, Partikel 60, ≤ 6 Lichter, weiche Schatten, an, ≤ 2 Kreaturen, leichter Hall), Ultra (DPR ≤ 2, Partikel 120, alle Lichter, alle Kreaturen, voller Hall). Energiesparen erzwingt Niedrig; reduzierte Bewegung schaltet Shake/Zeitlupe/schnelle Kamerafahrten ab.
- Automatik nur bei Profil „Automatisch“: Median < 28 fps in den ersten 10 s einer Karte → einmal eine Stufe tiefer + Hinweis. Manuelle Profile werden nie geändert.
- Messwerte immer mit Methode und Kennzeichnung „headless/simuliert“; keine erfundenen Gerätewerte.
- Jede Migration `.up.sql` + `.down.sql`, Up/Down/Up-Test. Keine neuen Ränge. Kein `git stash`.
- Bestehende Tests (132 PHPUnit, 170 Vitest, 32 Playwright) bleiben grün.

## Review Focus

1. **Gleichzeitiger Kampfbeginn und Portal/Sync aus zwei Verbindungen** → genau ein Ausgang: entweder Kampf mit unveränderter Rückkehrposition oder Bewegung ohne Kampf; nie beides → Task 4.
2. **Wiederholte Anfrage nach Netzabbruch mit gleichem Schlüssel** (Antwort ging verloren) → identische Antwort, kein zweiter Kampf → Task 2/3.
3. **Fremder oder manipulierter `spawnKey`** (andere Karte, Spawn ohne Zone, Leerstring, 200 Zeichen) → 404 `unknown_spawn`/409, keine Zeile geschrieben → Task 3.
4. **Weltgrafik lädt nicht (404/Hänger) auf langsamem Netz** → nach spätestens 60 s Fehlerseite statt schwarzem Bild; entbehrliche Props fallen prozedural zurück → Task 5.
5. **Alte gespeicherte Einstellungen** (`graphics`/`effects` aus 0.3.0) → sinnvolles Profil, kein Absturz → Task 7.

---

### Task 1: Sperrreihenfolge und Zustandsversion (Race Condition schließen)

**Files:**
- Create: `database/migrations/0006_combat_preflight.up.sql`, `.down.sql`
- Create: `backend/src/Domain/Combat/CombatLock.php`
- Modify: `backend/src/Domain/Combat/CombatState.php`, `backend/src/Domain/World/WorldService.php`, Charakteranlage (`backend/src/Domain/Character/CharacterService.php`)
- Test: `backend/tests/Integration/CombatLockTest.php`, Erweiterung `CombatStateTest.php`, `MigrationTest.php`; `DbTestCase::setUp` leert neue Tabellen

**Interfaces:**
- Produces: `CombatLock::acquire(int $characterId): array{status: 'idle'|'in_combat', combatRef: ?string, stateVersion: int}` – muss innerhalb einer laufenden Transaktion gerufen werden (sonst `\LogicException`); legt fehlende Zeile per `INSERT IGNORE … 'idle'` an und sperrt sie `FOR UPDATE`.
- Produces: `CombatState::enterLocked(int $characterId, string $combatRef, array $returnPos, int $expectedVersion): int` (neue Version) und `CombatState::leaveLocked(int $characterId, string $combatRef): array{map,x,y}`; beide setzen voraus, dass `CombatLock::acquire` in derselben Transaktion lief. `enter`/`leave` bleiben als Hüllen (eigene Transaktion + acquire).
- Migration 0006 legt an: Spalte `character_combat_state.state_version INT UNSIGNED NOT NULL DEFAULT 0`; Rückfüllung einer idle-Zeile für jeden Charakter; Tabellen `combat_idempotency`, `character_spawn_cooldowns (character_id, spawn_key VARCHAR(64), available_at DATETIME(3), PK beider)`, `client_error_logs` (id, account_id NULL, kind VARCHAR(32), asset VARCHAR(128), viewport VARCHAR(16), profile VARCHAR(16), build VARCHAR(32), message VARCHAR(255), created_at, Index created_at).

- [ ] **Step 1:** Tests schreiben: `testAcquireOutsideTransactionThrows`, `testAcquireCreatesIdleRowAndReturnsVersion0`, `testEnterLockedRejectsStaleVersion` (409 `stale_state`), `testEnterAndLeaveBumpVersion`, `testWorldWriteActionsLockCombatRowFirst` (in einer zweiten Verbindung `SELECT … FOR UPDATE NOWAIT` auf die Kampfzeile, während eine Weltaktion mit eingehängtem Haltepunkt läuft – erwartet Lock-Fehler 3572/1205), `testWorldStateGetWritesNoCombatRow` (Charakter ohne Zeile, `GET /world/state` → keine Zeile entsteht), `testNewCharacterHasIdleRow`, Migration Up/Down/Up.
- [ ] **Step 2:** Tests laufen lassen → FAIL.
- [ ] **Step 3:** Migration, `CombatLock`, `enterLocked/leaveLocked`, Charakteranlage legt idle-Zeile an. In `WorldService` entfällt die Vorabprüfung `assertNotInCombat` vor der Transaktion; jede schreibende Methode (`sync`, `usePortal`, `talk`, `choose`, `completeProlog`, `completeArrival`, `discover`, `moveFirst`) ruft als **erste** Anweisung ihrer Transaktion `CombatLock::acquire` und wirft bei `in_combat` 409. `state()` liest den Status ohne zu schreiben (kein `acquire`). Haltepunkt für Tests: optionaler `?\Closure $afterLock` im Konstruktor von `WorldService` (nur Tests setzen ihn).
- [ ] **Step 4:** PHPUnit + PHPStan Level 8 grün.
- [ ] **Step 5:** Commit `M3-A: Sperrreihenfolge Kampfzustand → Position, Zustandsversion (Migration 0006)`.

### Task 2: Idempotenz gebunden an Charakter, Endpunkt und Inhalt

**Files:**
- Create: `backend/src/Domain/Combat/IdempotencyStore.php`
- Test: `backend/tests/Integration/IdempotencyStoreTest.php`

**Interfaces:**
- Consumes: Tabelle `combat_idempotency (character_id INT UNSIGNED, idem_key CHAR(36), endpoint VARCHAR(48), request_hash CHAR(64), response_status SMALLINT UNSIGNED, response_body MEDIUMTEXT, created_at DATETIME(3), PK (character_id, idem_key), Index created_at)` aus Task 1.
- Produces: `IdempotencyStore::once(int $characterId, string $endpoint, string $key, array $payload, callable $effect): array{status: int, body: array<string,mixed>, replayed: bool}` – muss in einer Transaktion laufen; `$effect(): array{status:int, body:array}`; Schlüssel muss UUID v4 sein (sonst 400 `invalid_idempotency_key`); Hash = SHA-256 über `json_encode` des rekursiv nach Schlüsseln sortierten Payloads. Wirft der Effekt eine `HttpException`, wird **nichts** gespeichert (Rollback).
- Produces: `IdempotencyStore::canonicalHash(array $payload): string`.
- Cron (`Console::cron`) löscht Einträge älter als 24 h.

- [ ] **Step 1:** Tests: `testFirstCallRunsEffectAndStores`, `testSameKeySamePayloadReplaysWithoutEffect` (Effekt-Zähler bleibt 1, Body identisch), `testSameKeyOtherPayloadIs422Conflict`, `testSameKeyOtherEndpointIs422Conflict`, `testKeysAreScopedPerCharacter` (Charakter B mit Schlüssel von A → eigener Effekt), `testPayloadKeyOrderDoesNotMatter`, `testFailedEffectStoresNothing`, `testInvalidKeyRejected`, `testCronPurgesOldEntries`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementieren. **Step 4:** PASS + PHPStan.
- [ ] **Step 5:** Commit `M3-A: Idempotenzspeicher für Kampfendpunkte`.

### Task 3: Kampfbeginn-Tor mit Zonenprüfung

**Files:**
- Create: `backend/src/Domain/Combat/CombatGate.php`, `backend/src/Domain/Combat/ChallengeRules.php`
- Modify: `backend/src/Domain/World/MapGrid.php` (Spawn-Lookup), `tools/content/build-maps.mjs` + `content/maps/*.json` (optional `requiresFlag`, `cooldownSeconds` an `enemy_spawn`), `backend/src/Cli/Console.php` (`combat:release`)
- Test: `backend/tests/Unit/ChallengeRulesTest.php`, `backend/tests/Integration/CombatGateTest.php`

**Interfaces:**
- Consumes: `CombatLock::acquire`, `CombatState::enterLocked/leaveLocked`, `IdempotencyStore::once`.
- Produces: `ChallengeRules::check(array $char, array $pos, array $flags, MapGrid $map, string $spawnKey, ?\DateTimeImmutable $cooldownUntil, \DateTimeImmutable $now): array{spawn: array, zone: array}` – wirft `HttpException` mit den Codes aus den Global Constraints (`unknown_spawn` = 404, `too_far`/`wrong_map` = 409, `level_too_low`/`locked` = 403, `cooldown` = 409 mit `retryAfter` Sekunden).
- Produces: `CombatGate::begin(int $accountId, string $spawnKey, string $idemKey, callable $createSession): array{status:int, body:array}` – eine Transaktion: Charakter wählen, `acquire` (409 `in_combat`), Position sperren, `ChallengeRules::check`, `$createSession(array $char, array $spawn, array $zone): array{combatRef: string, body: array}`, `enterLocked` mit aktueller Position als Rückkehr, alles in `IdempotencyStore::once($charId, 'combat.start', $idemKey, ['spawnKey'=>…], …)`.
- Produces: `CombatGate::finish(int $characterId, string $combatRef, string $outcome, ?string $spawnKey, int $cooldownSeconds): array{map,x,y}` – `acquire`, `leaveLocked`, Rückkehrposition nach `character_positions` schreiben, bei `$outcome === 'victory'` Abklingzeit setzen; schreibt **keine** Belohnungen (die kommen in M3-B in derselben Transaktion vom Aufrufer).
- CLI: `php backend/bin/arcantis combat:release <characterId>` – technischer Abbruch für Betreiber: `finish(…, 'aborted', null, 0)`, Audit-Eintrag, keine Belohnung; ohne laufenden Kampf Meldung „nicht im Kampf“.
- Kein HTTP-Endpunkt in M3-A (kommt mit der Engine in M3-B).

- [ ] **Step 1:** Unit-Tests `ChallengeRulesTest`: je Fehlercode ein Fall (Abstand 2,21 → `too_far`, 2,2 → ok), Spawn auf anderer Karte → `wrong_map`, unbekannter/leerer/überlanger Schlüssel → `unknown_spawn`, Stufe < `minLevel` → `level_too_low`, fehlendes `requiresFlag` → `locked`, Abklingzeit in 30 s → `cooldown` mit `retryAfter` 30.
- [ ] **Step 2:** Integrationstests `CombatGateTest`: `testBeginEntersCombatWithReturnPosition`, `testBeginTwiceSecondIs409InCombat`, `testBeginReplaySameKeyReturnsSameBodyAndCreatesOneSession` (Attrappen-Zähler 1), `testFailingCreateSessionLeavesCharacterIdle`, `testWorldActionsBlockedAfterBegin` (sync/portal → 409), `testFinishVictorySetsCooldownAndReturnsPosition`, `testFinishWritesNoGoldOrXp`, `testReleaseCliFreesStuckCharacter`.
- [ ] **Step 3:** FAIL. **Step 4:** Implementieren; Puppen in `arena.training` bekommen `cooldownSeconds: 0`. **Step 5:** PASS, PHPStan, `node tools/content/build-maps.mjs` und Kartentests grün.
- [ ] **Step 6:** Commit `M3-A: Kampfbeginn-Tor mit serverseitiger Zonenprüfung und combat:release`.

### Task 4: Echte Parallelitätstests

**Files:**
- Create: `backend/tests/Concurrency/worker.php`, `backend/tests/Integration/ConcurrencyTest.php`

**Interfaces:**
- Consumes: `CombatGate::begin/finish`, `WorldService::sync/usePortal/discover`.
- Produces: `worker.php <szenario> <accountId> <startAtMicrotime>` – eigener Prozess mit **eigener** DB-Verbindung (gleiche Testkonfiguration), wartet bis zum gemeinsamen Startzeitpunkt (Busy-Wait auf `microtime`), führt eine Aktion aus, gibt JSON `{ok, status, code}` auf STDOUT aus.
- `ConcurrencyTest` startet je Szenario 2–8 Worker per `proc_open`, sammelt Ergebnisse, prüft danach die Datenbank.

- [ ] **Step 1:** Szenarien als Tests, jedes 20 Wiederholungen: `testBeginVsPortal`, `testBeginVsSync`, `testBeginVsBegin` (8 Worker, verschiedene Schlüssel → genau 1 Erfolg, 7× 409), `testBeginSameKeyParallel` (4 Worker, gleicher Schlüssel und Inhalt → genau 1 Sitzung; die Kampfzeilen-Sperre serialisiert, die übrigen 3 bekommen die gespeicherte Antwort mit identischem Body), `testFinishVsFinish` (genau 1 Erfolg, 1× 409 `not_in_combat`), `testBeginVsDiscover`. Invarianten danach: höchstens eine Zeile `in_combat`; ist der Charakter im Kampf, entspricht `return_*` der Position **vor** jeder parallelen Bewegung bzw. die Position wurde nach dem Kampfbeginn nicht verändert; Attrappen-Sitzungszähler = Zahl der erfolgreichen `begin`.
- [ ] **Step 2:** Gegenprobe dokumentieren: mit vorübergehend auskommentiertem `acquire` in `usePortal` muss `testBeginVsPortal` fehlschlagen (Ausgabe im Bericht, Änderung nicht committen).
- [ ] **Step 3:** PASS (Laufzeit < 60 s gesamt).
- [ ] **Step 4:** Commit `M3-A: Parallelitätstests mit mehreren Datenbankverbindungen`.

### Task 5: Loading Recovery und Fehlerprotokoll

**Files:**
- Create: `client/src/app/loading/loadTasks.ts`, `client/src/app/loading/LoadError.tsx`, `client/src/net/clientErrors.ts`, `backend/src/Http/Controller/ClientErrorController.php`
- Modify: `client/src/game/createGame.ts`, `client/src/game/sprites.ts`, `client/src/app/screens/WorldScreen.tsx`, `client/src/app/preload.ts`, `backend/src/Kernel/App.php`, `backend/src/Cli/Console.php`
- Test: `client/src/app/loading/loadTasks.test.ts`, `backend/tests/Integration/ClientErrorApiTest.php`, `e2e/loading.spec.ts`

**Interfaces:**
- Produces: `loadWithTimeout<T>(task: () => Promise<T>, opts: { timeoutMs: number; retries: number; label: string }): Promise<T>` (wirft `LoadFailure { label, kind: 'timeout'|'http'|'decode', attempts }`); `runLoadPlan(plan: { critical: LoadItem[]; optional: LoadItem[] }, onProgress, { totalTimeoutMs }): Promise<{ failedOptional: string[] }>` – kritischer Fehler oder Gesamtzeit überschritten → wirft `LoadFailure`; optionale Fehler werden gesammelt und gemeldet.
- Kritisch: eigene Figur, Kartendaten, Phaser-Chunk. Optional: Welt-Sprites (prozeduraler Rückfall existiert), NPC-Figuren (Platzhalterfigur).
- `POST /api/v1/client-errors {kind, asset, viewport, profile, build, message}` – Sitzung erforderlich, CSRF, Ratenbegrenzung 30/h je Konto, Felder auf Länge gekürzt/validiert, 204. Cron löscht Einträge > 30 Tage.
- `LoadError`-Ansicht im Stil der Buchmalerei: Überschrift „Die Welt konnte nicht geladen werden“, verständlicher Grund, Knöpfe „Erneut laden“ (lädt neu), „Zum Hauptmenü“, aufklappbar „Technische Details“ (Label, Fehlerart, Versuche, Build).

- [ ] **Step 1:** Vitest: Zeitlimit greift (Fake-Timer), genau eine Wiederholung, Gesamtlimit 60 s, optionale Fehler brechen nicht ab, Fortschritt zählt echt.
- [ ] **Step 2:** PHPUnit: 204 mit Sitzung, 401 ohne, 403 ohne CSRF, 429 nach 30, überlange Felder gekürzt, keine IP/E-Mail gespeichert, Cron-Aufbewahrung.
- [ ] **Step 3:** FAIL → implementieren → PASS.
- [ ] **Step 4:** Playwright `loading.spec.ts`: (a) Route `/world/*.webp` → 404: Welt startet mit prozeduralen Props, eine Meldung an `client-errors`; (b) Phaser-Chunk hängt (Route nie beantwortet) → Fehlerseite spätestens nach Gesamtlimit (im Test per Testparameter `?loadTimeout=3000` verkürzt), „Zum Hauptmenü“ führt zur Charakterauswahl.
- [ ] **Step 5:** Screenshots der Fehlerseite auf 667×375 und 1920×1080 prüfen.
- [ ] **Step 6:** Commit `M3-A: Ladezeitlimits, Ersatzgrafik, Fehlerseite und Fehlerprotokoll`.

### Task 6: Performance-Untersuchung (11 fps im Stillen Archiv)

**Files:**
- Create: `tools/perf/profile-world.mjs`, `docs/PERFORMANCE.md`
- Modify: `client/src/game/WorldScene.ts` und Helfer, je nach Befund

**Interfaces:**
- Produces: `node tools/perf/profile-world.mjs <map> <breite> <höhe>` → JSON mit fps (Median über 5 s nach 4 s Ruhe), Draw Calls (falls über Renderer-Statistik verfügbar), Anzahl Spielobjekte gesamt/sichtbar, Partikel, Lichter, RenderTextures, Texturspeicher (Summe Breite × Höhe × 4), DPR, JS-Heap.
- Test-Hook `__arcantisTest.perfStats()` liefert diese Werte (nur im Testmodus wie bestehendes `fps()`).

- [ ] **Step 1:** Ist-Messung aller 8 Karten auf 844×390 und 1920×1080 (headless) in `PERFORMANCE.md` mit Methode.
- [ ] **Step 2:** Ursachen eingrenzen, je Faktor ein Messlauf mit abgeschaltetem Faktor: Lichter, Partikel, animierte Objekte, unsichtbare Objekte außerhalb der Kamera, RenderTexture-Größe, DPR, Audio-Hall (Hall-Last per `performance.now`-Profil im Audio-Graph nicht messbar → ehrlich vermerken).
- [ ] **Step 3:** Die drei größten Ursachen beheben (z. B. Culling unsichtbarer Objekte, Lichtpools in statische RenderTexture backen, Texturgrößen begrenzen); keine optische Verschlechterung im Profil Hoch (Vorher/Nachher-Screenshots).
- [ ] **Step 4:** Nach-Messung derselben Matrix in `PERFORMANCE.md`; Ziel dort benennen (≥ 30 fps geeignete Mobilgeräte, 60 starke Geräte) und klarstellen, dass headless ≠ Gerät.
- [ ] **Step 5:** Vitest/Playwright bestehender Tests grün. Commit `M3-A: Performance-Untersuchung und Behebung der Hauptursachen`.

### Task 7: Grafikprofile, Energiesparen, Automatik, Messanzeige

**Files:**
- Create: `client/src/state/graphicsProfile.ts`, `client/src/game/autoQuality.ts`, `client/src/app/hud/PerfOverlay.tsx`
- Modify: `client/src/state/settings.ts`, `client/src/app/screens/MenuPanels.tsx` (Einstellungen), `client/src/app/screens/WorldScreen.tsx`, `client/src/game/WorldScene.ts`, `client/src/game/ambience.ts`, `client/src/audio/ambient.ts`
- Test: `client/src/state/graphicsProfile.test.ts`, `client/src/game/autoQuality.test.ts`, `settings.test.ts` anpassen, `e2e/graphics.spec.ts`

**Interfaces:**
- Produces: `type GraphicsProfile = 'low' | 'high' | 'ultra'`; Einstellung `graphicsProfile: 'auto' | GraphicsProfile` (Standard `'auto'`, Start bei `'high'`); `profileParams(s: { profile: GraphicsProfile; powerSaver: boolean; reducedMotion: boolean }): { resolutionScale: number; dprCap: number; particles: number; dynamicLights: number; shadows: 'blob'|'soft'|'dynamic'; backgroundAnimation: boolean; creatures: number; reverb: 'off'|'light'|'full'; cameraShake: boolean; slowMotion: boolean }` mit den Werten der Global Constraints. `particleBudget`/`ambienceQuality` werden daraus abgeleitet oder ersetzt.
- Migration alter Einstellungen: `effects`/`graphics` 'low' → `'low'`, 'medium' → `'high'`, 'high' → `'auto'` (Schlüssel `arcantis.settings.v1` bleibt, fehlende Felder ergänzt).
- Produces: `class AutoQuality { constructor(onDowngrade: (to: GraphicsProfile) => void); sample(fps: number, tMs: number): void; reset(): void }` – nur in den ersten 10 s nach `reset()`, Median < 28 → genau ein Abstieg je Karte; Hinweistext „Grafik automatisch auf ‚{Profil}' gesenkt, um flüssig zu bleiben.“
- `?perf=1` blendet `PerfOverlay` ein (fps, Profil, DPR, Partikel, Objekte) – ohne Testmodus nutzbar, damit der Nutzer auf eigenen Geräten messen kann.

- [ ] **Step 1:** Vitest: Werte je Profil exakt wie Global Constraints; Energiesparen → `low`-Werte unabhängig vom Profil; reduzierte Bewegung → `cameraShake`/`slowMotion` false; Migration alter Einstellungen; `AutoQuality` (Median 27 → Abstieg einmal, 29 → keiner, nach 10 s keiner, Ultra → Hoch → Niedrig nur über zwei Karten).
- [ ] **Step 2:** FAIL → implementieren; Szene, Umgebung und Audio lesen nur `profileParams`. **Step 3:** PASS.
- [ ] **Step 4:** Einstellungsmenü: Auswahl „Automatisch / Niedrig / Hoch / Ultra“ mit kurzer Erklärung; Energiesparmodus zeigt „erzwingt Niedrig“.
- [ ] **Step 5:** Playwright `graphics.spec.ts`: Profilwechsel wirkt (`perfStats().particles`, DPR), `?perf=1` zeigt Overlay; fps-Vergleich Niedrig/Hoch/Ultra im Stillen Archiv auf 844×390 und 1920×1080 in `PERFORMANCE.md` (headless).
- [ ] **Step 6:** Screenshots Einstellungen + Welt je Profil auf 667×375, 844×390, 1180×820, 1920×1080.
- [ ] **Step 7:** Commit `M3-A: Grafikprofile Niedrig/Hoch/Ultra, echter Energiesparmodus, Automatik, Messanzeige`.

### Task 8: Paketabschluss M3-A

**Files:**
- Modify: `docs/KNOWN_ISSUES.md` (#28 Wettlauf geschlossen, Rest aktualisieren), `docs/PROGRESS.md` (Abschnitt M3-A, §22 Nr. 1, 16 teilweise, 21), `CHANGELOG.md`, `docs/ARCHITECTURE.md` (Sperrreihenfolge, Idempotenz), `docs/DATABASE.md` (0006), `docs/API.md` (`client-errors`), `docs/SECURITY.md`, `docs/ANTI_CHEAT.md`, `docs/ASSET_LICENSES.md` (ForgeGUI-Nutzungsrechte: Creator-Tarif mit „Commercial License“ laut Tarifseite, FAQ „Assets created using ForgeGUI are fully yours“, AGB ohne Eigentumsklausel für Ausgaben, bezahlte Generierungen privat, Dateien liegen unter nicht erratbaren, aber öffentlich abrufbaren Speicher-URLs; KI-Urheberrecht ungeklärt; Probe-Generierungen vom 17.12.2026 mit Job-IDs)
- [ ] **Step 1:** Volle Regression: `npm run typecheck && npm run lint && npm test`, PHPUnit, PHPStan, `npm run build`, Playwright komplett (`--trace off`, vorher `ratelimit:clear`). Ergebnisse mit Zahlen in PROGRESS.
- [ ] **Step 2:** Doku aktualisieren. **Step 3:** Commit `M3-A: Dokumentation und Abnahme des Pakets`.
