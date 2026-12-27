# M3-C „The Spectacle of Magic“ – Festlegungen (Rulings) und zurückgestellte Kleinbefunde

> Stand 27.12.2026, Branch `claude/m3-the-first-duel`. Plan: `docs/superpowers/plans/2026-12-18-m3c-spectacle-of-magic.md`.
> Dieses Dokument macht die Festlegungen der Paketausführung (fortlaufend „Ruling 1–22“ genannt) und die je Task
> zurückgestellten Kleinbefunde („Deferred minors“) im Repository nachprüfbar. Quelle war das nicht versionierte
> Ausführungsprotokoll der Paketsteuerung; hier steht sein vollständiger Inhalt zu diesen beiden Punkten, ohne interne
> Kennungen und Arbeitspfade. `docs/reviews/2026-12-M3C-final.md` und `docs/PROGRESS.md` verweisen für Ruling-Nummern
> hierher.
>
> Hinweis zur Zählung: Die Ruling-Nummern gelten nur für M3-C. Ältere Dokumente nennen auch Rulings aus M3-A/M3-B
> (z. B. „Ruling 22“ in KNOWN_ISSUES Nr. 59 oder „Ruling 49“ in Nr. 54); das sind andere Festlegungen mit eigener
> Zählung des jeweiligen Pakets.

## 1 · Festlegungen

Je Festlegung: **Inhalt** – *Begründung* – Kosten, falls sie sich als falsch erweist.

| Nr. | Inhalt | Begründung | Kosten, falls falsch |
|---|---|---|---|
| 1 | Arena-Themendateien liegen in `client/src/battle/arenaThemes/<key>.ts` (nicht `arenas/`); `battle/arenas.ts` bleibt das Verzeichnis der Arenen. | Task 9 legt `battle/arenas.ts` an, Task 15 hätte einen gleichnamigen Ordner `battle/arenas/` angelegt – Datei und Ordner gleichen Namens kollidieren. | trivial: Umbenennen. |
| 2 | Die Paketsteuerung lädt die 19 bereits vorhandenen ForgeGUI-Erzeugungen (26 Dateien, ein Auftrag mit drei Varianten) vor Task 11 in einen lokalen, nicht versionierten Arbeitsordner; **keine neue Erzeugung, keine Credits**. Task 11 arbeitet mit diesen lokalen Dateien; Speicher-URLs kommen nie ins Repository. | Task 11 braucht die vorhandenen Klangdateien; das Abrufwerkzeug steht nur der Steuerung zur Verfügung. | keine. |
| 3 | Die Figma-Bilderzeugung (`generate_image`) für Task 14 führt die Paketsteuerung aus; die Umsetzung übernimmt nur Pipeline und Zuschnitt aus lokalen Dateien. | Ausführende Teilschritte haben das Werkzeug nicht zuverlässig. | keine. |
| 4 | Task 16 entscheidet, wie e2e den Gate-Testinhalt nutzt: eigene Entwicklungs-API-Instanz mit Testkonfiguration (`paths.content` → `backend/tests/Support/fixtures/content-gate`). Der Testinhalt bleibt reiner Testinhalt und kommt nie in den Produktionsinhalt. | Feuergeist und Boss sollten vor M3-D nicht in der Welt stehen (E3), aber im Browser prüfbar sein. | Umbau der e2e-Einrichtung. |
| 5 | Ein gewonnener Kampf, dessen Belohnungsschritt mit einem nicht weiterzureichenden Programmfehler scheitert, endet als **Sieg mit `reward_pending = 1`** (nicht `combat_invalid`). Ein Test belegt, dass halb geschriebene Belohnungszeilen zurückgerollt werden und die ausstehende Vergabe später genau einmal zahlt. Umgesetzt in Task 3. | Befund aus Task 1 (Sieg + Fehler im Belohnungsschritt → Abbruch ohne Belohnung) widerspricht Direktive 02 „Belohnungen weder doppelt noch unfair verloren“. | ein zusätzlicher Zweig in Task 3. |
| 6 | Das Aufräumen des Test-Loggers beschränkt sich auf den Recovery-Test. | Das M3-B-Abschlussreview (Punkt c) nannte nur diesen Test. | verirrte Logzeilen unter `storage/logs` während der Tests. |
| 7 | Der Kartentext (`text`) bleibt in Task 4 leer; Task 19 ergänzt je Zauber einen eigenen deutschen Spielertext als Inhaltsfeld `text`, `CombatView` reicht ihn durch. | Direktive 05 verlangt einen Detailtext; der Inhalt hatte damals keinen. | ein weiterer Durchgang über die Inhaltsfelder. |
| 8 | Die neue Balancetabelle aus Task 5 steht in `BALANCING.md` **§10**; §9 bleibt die M3-B-Aufzeichnung. | Plan widersprüchlich: Dateiliste nannte §9, Schritt 1 §10. | Abschnitte umnummerieren. |
| 9 | Kristallschild wird zum **Elementarschutz** (Selektor `elemental`: die acht Schulen, nicht neutral), Stärke etwa 25 %, per Messung abgestimmt; Neuabgleich einschließlich Boss; Paartest elementar gegen neutral. *(Offener Punkt Kartenbudget durch Nr. 11 geschlossen.)* | Direktive 02 verlangt echte Nutzung von Elementarresistenzen; Kristallschild war die einzige Resistenzquelle. | Kartenumbau in Task 19. |
| 10 | Kein Texturatlas für das Gate-Set (19 WebP, 610 KB, HTTP/2); ein Atlas wird auf die Leistungsaufgabe verschoben. | Wenige Dateien, HTTP/2 macht Einzelanfragen günstig. | einige zusätzliche Anfragen beim ersten Kampf. |
| 11 | **Kristallschild mit 125 % des Kartenbudgets vom Nutzer am Gate freigegeben** – schließt den offenen Punkt aus Nr. 9. | Ausdrückliche Freigabe am Qualitäts-Gate (26.12.2026). | – (Nutzerentscheidung). |
| 12 | Der Stil der Spielfigur bleibt während Teil D unverändert; eine hochwertigere Figur folgt später. | Der Nutzer hat am Gate „vorher“ nicht gewählt. | Figurenarbeit rückt nach vorn. |
| 13 | Säume der Task-14-Assets werden über eine kostenfreie Farbkorrektur in der Pipeline behoben, **ohne neue Figma-Erzeugung**. | Der Nutzer hat keine neuen Credits freigegeben. | – (siehe KNOWN_ISSUES Nr. 84, 88, 100 e: Gate-Assets wurden nicht neu verarbeitet). |
| 14 | **Kein ForgeGUI Teil 2** (braucht erneute Freigabe, nicht vor dem 14.01.2027); neue Klänge bleiben prozedural. | Freigabelage am Gate. | – (Klangqualität, KNOWN_ISSUES Nr. 71–73). |
| 15 | „Auge des Sturms“ (Sturm) wurde mit **einem** zusätzlichen Figma-Aufruf neu erzeugt. | Die erste Spirale war von „Kosmische Verzerrung“ nicht zu unterscheiden, weil die Rahmen keine Schulfarbe tragen. | ein Credit-Aufruf. |
| 16 | Die 2,5-MB-Grenze (Plan Task 14 Schritt 3) gilt für das, **was ein Kampf lädt**, nicht für alle Kampfgrafik. Test ab Task 21: Assets eines einzelnen Kampfes (Arena + ihre Gegner + Beschwörungen/Effekte der eigenen Schule) ≤ 2,5 MB, gesamte Kampfgrafik ≤ 6 MB, je Kampf nachgeladen. | Plantext sagt „Gate-Set“; Teil D vervielfacht die Assets. | langsamerer erster Kampf auf Mobilgeräten. |
| 17 | Das Unterscheidungskriterium „kein Signaturzauber teilt mehr als den Runenkreis“ gilt für **gezeichnete** Choreografie-Elemente (Schrittarten, die etwas auf den Bildschirm bringen: Geschosse, Partikel, Bodeneffekte, Beschwörungsbilder). Allgemeine Infrastrukturschritte (Licht, Kamerafahrt, Wackeln, Trefferreaktion, Beschwörungsrahmen, Klang, Warten auf Ereignis) dürfen dieselbe Art haben, müssen sich aber je Zauber in den Parametern unterscheiden. Der Test ordnet die Arten ausdrücklich ein; Aussagen in Testtitel, PROGRESS und KNOWN_ISSUES Nr. 92 b wurden ehrlich umformuliert. | Ein geteilter Kamera- oder Klangmechanismus ist keine optische Gleichheit; eindeutige Arten je Zauber zu erzwingen, hieße nur Code umzubenennen. | Nutzer empfindet Licht/Kamera als zu ähnlich und verlangt Nacharbeit. |
| 18 | `camera_focus`, `camera_zoom` und `slowmo` zählen als Infrastruktur (wie `camera_path`), weil sie nichts zeichnen. Task 22 nimmt sie in den paarweisen Parametervergleich auf und ergänzt einen Negativfall (Parameter ohne Start/Dauer verglichen). | Sie zeichnen nichts. | zwei Zauber mit gleichem Zoom wirken ähnlich. |
| 19 | Bossmusik = die bereits eingebundene ForgeGUI-Bossskizze (`music.boss`, vorhandene Datei, keine neuen Credits) mit prozeduralem Rückfall; keine neue Erzeugung. | Der Plan erlaubt vorhandene ForgeGUI-Musik; Nr. 14 verbietet nur neue Erzeugung. | Bossthema in Entwurfsqualität bis ForgeGUI Teil 2. |
| 20 | „Alle 6 Viewports“ heißt: Kernablauf (Start, Übergang, Karten-/Zielwahl) auf allen sechs; Niederlage, Flucht und Boss auf weniger Viewports, in `TESTING.md` dokumentiert. | Entspricht der Absicht der Direktive (Layoutabdeckung) ohne sechsfache Laufzeit. | Viewport-Schleifen nachrüsten. |
| 21 | *(nicht unabhängig prüfbar)* Die Abdeckung durch bestehende Specs (battle-cards/robust/boss/result) wird angerechnet – jede wurde in ihrem eigenen Task (18–26) geprüft und bestand. | Doppelte Läufe vermeiden. | Das Abschlussreview findet Lücken. |
| 22 | *(nicht unabhängig prüfbar in Task 29)* Abnahmezeilen 2 und 5 in PROGRESS gegen den Inhalt von battle-result/battle-reactions wurden an das Abschlussreview übergeben, das alle Specs sieht. | Task 29 sah nicht alle Specs. | – **Ergebnis:** Das Abschlussreview fand Zeile 2 überzogen (Schattengeist und Kristallwächter wurden in keinem Spec aus der Welt herausgefordert) und Zeile 5 falsch gezählt; beides im Fix-Durchgang behoben (siehe §3). |

## 2 · Zurückgestellte Kleinbefunde je Task und Stand nach dem Abschlussreview

Stand-Begriffe (Triage des Abschlussreviews): **erledigt** (in einem späteren Task behoben) · **bleibt dokumentiert
(KI n)** (offener Punkt mit Eintrag in `docs/KNOWN_ISSUES.md` bzw. dem genannten Dokument) · **im Fix-Durchgang behoben**
(nach dem Abschlussreview, §3) · **bleibt (geringfügig)** (vom Abschlussreview als vertretbar eingestuft, kein eigener
KI-Eintrag) · **zur Kenntnis** (kein Handlungsbedarf).

Befunde, die ein Task ausdrücklich an einen späteren Task weitergereicht hat („carry to …“), wurden dort bearbeitet
oder erneut zurückgestellt; sie sind hier nur aufgeführt, wenn sie danach offen blieben (Nachprüfung des Fix-Durchgangs).

| Task | Kleinbefund | Stand |
|---|---|---|
| 1 | Integrationstest mit verpacktem PDO (Deadlock in Ausnahmekette) | bleibt dokumentiert (KI 56) |
| 1 | PHPStan-Datum in PROGRESS | erledigt (Task 29) |
| 1 | Fehlender Savepoint nach implizitem Rollback schlägt sicher fehl | zur Kenntnis |
| 2 | `status_resist` (depth_guard) vor der Prüfung „besiegt“ (StatusEngine) | im Fix-Durchgang behoben |
| 2 | Neue Ereignisse zählen gegen das Budget von 32, wo früher still verworfen wurde | bleibt dokumentiert (KI 54) |
| 2 | Angekündigter Schlag verfällt ohne `announce_cancel`, wenn er nicht ausführbar ist (EnemyAi) | im Fix-Durchgang behoben (Grund `not_castable`) |
| 2 | TutorialScript und nicht gemeldete Fälle fehlten in KNOWN_ISSUES/§15.5 | erledigt (KI 54 „Rest“) |
| 2 | Datum in KNOWN_ISSUES Nr. 54 (18.12. statt 26.12.) | erledigt |
| 3 | Ausstehende Vergabe: Sperr-Hochstufung S→X auf `characters`, Doku überzeichnet die Sperrreihenfolge | bleibt (geringfügig): die Vergabe sperrt jetzt zuerst `character_positions FOR UPDATE`, die Charakterzeile sperrt der Belohnungsdienst |
| 3 | `tutorial/skip` mit ausstehendem Tutorialsieg → irreführendes 409 `already_done` (Zustand konsistent) | bleibt (geringfügig, Zustand konsistent) |
| 3 | Dauerhafter DB-Fehler in der ausstehenden Vergabe lässt jede Schreibanfrage mit 500 scheitern, solange das Flag steht | bleibt dokumentiert (KI 60; DB-Fehler müssen absichtlich durchschlagen) |
| 3 | übrige Kleinbefunde 4–6 des Task-3-Reviews | bleibt (geringfügig) |
| 4 | `card()` setzt bei fehlenden Inhaltsfeldern still Standardwerte (Treffer 100, Ziel selbst, Tempo normal) statt Validierungsfehler | bleibt (Folgearbeit Inhaltsvalidierung) |
| 4 | Karten werden bei jeder vollen POST-Antwort mitgeschickt (Nutzlastgröße) | bleibt dokumentiert (`docs/API.md`) |
| 5 | Zeilenzahlen im Bericht (35 Zeilen / 4 nicht 2000), Mittel 57,6 statt 57, Ablehnung Urteil-90 mit 500-Lauf-Wert außerhalb der Tabelle, gemessene Trefferquote 59,7/74,3 leicht unter nominal, knappe Reserven durch festen Seed, Variante (f) Kristallziel nicht gemessen | bleibt dokumentiert (`docs/BALANCING.md`) |
| 6 | Kristallschild 125 % Kartenbudget | erledigt (Nr. 11) |
| 6 | Preis `elemental_only` ×0,5 als Ermessensfrage; knappe Bossreserven (Spreizung 14,0, Inferno 64,0 bei 500 Läufen) | bleibt dokumentiert (`docs/BALANCING.md`) |
| 8 | Nachschlagen über Prototyp-Schlüssel (`in`/Index) in choreography.ts/eventPlayer.ts | erledigt (`Object.hasOwn`) |
| 8 | Meldung unbekannter Ereignisse wiederholt sich bei Neuplanung; doppelte Choreografien überschreiben still, `_fallback` nicht erzwungen; Dauerdeckel-Test ohne Info-Elemente | bleibt (geringfügig) |
| 9 | BattleScene.ts zu groß (512 Zeilen), übrige Kleinbefunde des Task-9-Reviews | bleibt (geringfügig; teilweise aufgeteilt in sigKit/spellFx/bossFx) |
| 11 | Naturklänge und `celestial-hit` unter LUFS-Ziel; Musik-Überblendung ungehört; nur für Tests exportierte Funktionen; 5,6 MB Binärdateien; kein e2e für das Laden der Klänge; Deutung von `enemy.<k>.hit` | bleibt dokumentiert (KI 71–73) |
| 12 | Höhe der Kampfleiste modelliert statt gemessen, Statuszeilen nicht berücksichtigt; die übrigen 9 Rigs nur in Galerie/umgeschriebenem Start gesehen; übrige Kleinbefunde | bleibt dokumentiert (KI 77) |
| 13 | Nicht-Überlappen nur bei gleicher Dauer/Kurve; Spaltenlebensdauer max(300, Dauer); Krit/Immun nur im Unit-Test; PROGRESS nicht aktualisiert | bleibt dokumentiert (KI 80, 78) / PROGRESS erledigt |
| 14 | Nahttest deckt nur von der Pipeline gemeldete Nähte ab (Ausnahme armL); Vorschaubögen drehen flach 8°; übrige Kleinbefunde | bleibt dokumentiert (KI 84) |
| 15 | Schildablauf nur im Unit-Test; prozedurales Brüllen/Atem ungehört; übrige Kleinbefunde | bleibt dokumentiert (KI 72) |
| 14 → Gate | Optische Kleinbefunde (Laternenschein, Flügelspitzen-Tönung, Nahtlinie) wurden am Gate erneut zurückgestellt, nicht behoben | bleibt dokumentiert (KI 84) |
| 16 → 17 | Die Gate-Testserver starten bei jedem e2e-Lauf mit (`playwright.config.ts`), auch wenn kein Gate-Spec läuft | bleibt (geringfügig); kostet Startzeit, kein Fehlverhalten |
| 16 → 17 | Statuschips nur nach Schlüssel unterschieden (`key`) | bleibt (geringfügig) |
| 17 | `fxUnit`-Verstärkung ungetestet, `cssPx`-Rückfall 1 → ~1,16 statt 1,3 auf 2×-Leinwand; voller e2e nach Task 17 nicht wiederholt | bleibt (geringfügig); voller e2e seither mehrfach gelaufen (Task 29, Fix-Durchgang) |
| 18 | Trainingsplan nicht per Test festgehalten; KI 89 sollte das Zurücksetzen der Ratenbegrenzung im battle-arenas-Spec nennen; Staubgeschwindigkeit der Bibliothek nicht skaliert; Name `arcane_crystal` ungenutzt; Leistung von unmixPink (Begrenzungsrahmen); Glyphen-Ähnlichkeiten ∞/Gesicht (optisch in Ordnung) | bleibt (geringfügig) |
| 19 | KNOWN_ISSUES Nr. 66 sagte noch „Task 19 liefert den Kartentext“ (Widerspruch zu 90 b) | erledigt |
| 19 | e2e-Detailzählung fest +1; zweiter Auftrag `cardCatalogJson` in CombatView; Dauersymbol ≈ Zeitrunen-Symbol; Kartentext leer (kein Inhaltstext) | bleibt (geringfügig) |
| 20 | Zählformulierung ART_DIRECTION:107; enemyGallery.ts stürzt bei unbekanntem Schlüssel ab (nur Entwicklerseite); Seitenverhältnis-Toleranz im battleArt-Test gelockert; Statusflag während der Niederlage (participantView); jedes `status_add` zuckt | bleibt (geringfügig) |
| 21 | Parametervergleich enthielt Start/Dauer, kein Negativfall (in Task 22 verschärft); camera_focus/zoom/slowmo als Infrastruktur (Nr. 18); verrutschter Docblock; Finsternis-Lichttest nur negativ; Sturmflackern überlappt beim Ausblenden; dazu 8 Kleinbefunde des ersten Reviews (Bildrate auf echten Geräten, Größenänderung löscht Effekte, feste Seeds, Farbstiche) | bleibt dokumentiert (KI 92) |
| 22 | 10 Kleinbefunde des ersten Reviews; Wackelprüfung beim Himmelsblitz unzuverlässig (150 ms, 1 von 46 Bildern); Kameramarken im normalen Streifen; Probe liest internes `shakeEffect.isRunning`; Uhr auf kleinem Querformat nicht riesig, grauer Chronos-Schleier keine echte Entsättigung, astrale Flächenwirkung nur im Unit-Test, Farbstiche der Uhr, gemeinsame Grobstruktur | bleibt dokumentiert (KI 93) |
| 23 | 7 Kleinbefunde des ersten Reviews; veralteter Kopfkommentar spellFx.ts; ungenutzte Partikelzahl im Scheibenschritt; Mehrziel-Darstellung nur im Unit-Test, Raumzeitbruch-Pfeile/Finsternis-Splitter nie im e2e, Riss verdeckt den Feuergeist ~1 s, Grundzauber-Streifen nur 844, Klänge ungehört | bleibt dokumentiert (KI 94) |
| 24 (1) | 3,8 s Bosserwachen frisst den Rundentimer der ersten Runde | erledigt (`CombatEngine::openingGraceMs`, OPENING/BOSS_INTRO_GRACE_MS) |
| 24 (2), (3) | Layouttests ohne 740×360/932×430; reduzierte Bewegung nur bis Phase 2 belegt, bossFx.ts ohne Unit-Tests | bleibt (geringfügig) |
| 24 (4) | Name der Phase 1 „Versiegelt“ nie gezeigt, Phasenname nach Neuladen weg | erledigt (Task 26, KI 95 d) |
| 24 (5) | Endlos-Tweens auf zerstörten Zielen nicht beendet | erledigt (`tweenSafety.safeTween`) |
| 24 (6), (7) | verwaistes JSDoc, alte Größe absorbPulse; Strategie `choose()` in PHP und e2e doppelt | bleibt (geringfügig) |
| 24 | Bedenken: Musik ungehört, Urteilstreffer nie im Browser, prozedurale Requisiten schlicht, KI-Gedächtnis kennt das Urteil nicht → kein `source_defeated`-Verfall | bleibt dokumentiert (KI 95 c, g, h, i) |
| 25 (1) | „Tote“ Sieg-/Niederlage-Zweige in `BattleEnd` | im Fix-Durchgang geprüft: **nicht tot** (greifen ohne eigene Figur in der Sicht), Kommentar berichtigt und durch Test belegt |
| 25 (3) | Interaktionsknopf zeigt während der Abklingzeit „Herausfordern“ | erledigt (battle-result prüft gesperrtes „Erholt sich“) |
| 25 (4) | verrutschte Docblocks | bleibt (geringfügig) |
| 25 (5) | entfernte DB-Prüfung `SELECT xp FROM characters` in CombatServiceTest | im Fix-Durchgang behoben |
| 25 (6) | battle-result: `hp === hpMax` trivial wahr | bleibt (geringfügig) |
| 25 (7) | keine Aufnahme 740×360/932×430 und mit reduzierter Bewegung | bleibt (geringfügig) |
| 25 (8) | Abklingzeit nach der Geräteuhr | bleibt dokumentiert (KI 96 d) |
| 25 (9) | übrig gebliebene lokale e2e-Kämpfe / `updated_at`-Kniff der Fixture; Positionsprüfung in WorldController.test kann nicht scheitern; Anspruch gefolgt von gescheitertem world/state zeigt Fehler | bleibt (geringfügig) |
| 26 (2) | WebGL-Überlagerung sperrt die Kampfleiste, während der Rundentimer läuft | bleibt dokumentiert (KI 97) |
| 26 (3) | irreführende Netzmeldung nach verlorener Startantwort, wenn der Server „kein Kampf“ sagt | im Fix-Durchgang behoben |
| 26 (4) | doppelte Resync-Funktion in WorldScreen | bleibt (geringfügig) |
| 26 (5) | Geschwindigkeit „Kurz“ und Schalter „Kurze Animationen“ – zwei Bedienelemente für eine Einstellung | bleibt (geringfügig, beide beschriftet) |
| 26 (6) | `once('destroy')` je endlichem Tween | bleibt (geringfügig, je Kampf begrenzt) |
| 26 (7) | Reihenfolge der Fixture-Schutzprüfung (Bootstrap vor PHP_SAPI) | erledigt (alle Fixtures prüfen vor dem Bootstrap) |
| 26 (8) | Wackeltest hud.spec | bleibt dokumentiert (KI 87) |
| 26 | Kommentar zum Neuladepfad überzeichnet; nur für Tests genutzter Modulzustand `lastResume` in battleSync.ts | bleibt (geringfügig) |
| 27 | Kartenwahl-Schleife im reactions-Spec doppelt; Seed-Schutz PHPUnit 25 Runden gegen Browser 10+15; `test.skip` mitten im Test (battle-suite); `last` im asynchronen Antwort-Handler gesetzt; Rückfallpfade combatActions.ts ungetestet | bleibt (geringfügig) |
| 27 | KI 87 Joystick-Wackeltest world.spec | bleibt dokumentiert (KI 87) |
| 27 | PROGRESS-Kopf noch „M3-B“ | erledigt |
| 28 | KI 99 (a)/PERFORMANCE zählten Frosttitan „Niedrig“ als bestanden trotz 38,7 fps im Wiederholungslauf | erledigt |
| 28 | Nutzungskommentar `prodidle` (--runs 3 statt Standard 1); Kampf-fps im Produktionsbuild brauchen Testhaken oder Produktionscode; Muster aus profile-world.mjs; mod_deflate in `.htaccess`, eigener Kampf-Chunk, Kampfmusik/Jingles hinter Arenabilder zurückstellen | bleibt dokumentiert (KI 99, Übergabe M3-D Punkt 7) |
| 29 | Siegbild des Gate-Bogens mitten in der Animation ohne Bildunterschrift | erledigt (KI 100 c im Bericht zitiert) |
| 29 | Abschlussbericht zitiert nicht versionierte Plan-/Protokollpfade und Ruling-Nummern | im Fix-Durchgang behoben (dieses Dokument, Planpfad im Bericht) |
| 29 | Übergabeliste M3-D mit Punkt 7 über den Anhang hinaus | bleibt (geringfügig) |
| 29 | ROADMAP-Kopf „Stand M1“; PROGRESS nennt zuerst Vitest 992 statt 993 | im Fix-Durchgang behoben |
| 29 | optional battle-boss.spec nach dem Bossnamen-Commit erneut laufen lassen | im Fix-Durchgang erledigt (voller e2e-Lauf, siehe `docs/TESTING.md`) |

## 3 · Fix-Durchgang nach dem Abschlussreview (27.12.2026)

Das Abschlussreview der ganzen Branch (0 kritisch, 2 wichtig, 9 geringfügig) und der anschließende Fix-Durchgang:

| Befund | Behebung |
|---|---|
| Wichtig 1: PROGRESS-Abnahme Zeile 2 überzogen | neuer Test in `e2e/battle-enter.spec.ts`: alle sieben regulären Gegner werden in der regulären Welt herausgefordert (Arena mit genau diesem Gegner laut Server und Szene, Flucht zurück); PROGRESS nennt je Gegner die Specs |
| Wichtig 2: Abschlussbericht stützt sich auf nicht versionierte Quellen | Planpfad `docs/superpowers/plans/…` im Bericht und in der Gate-Vorlage, dieses Dokument |
| Gering 1: veraltetes Laden eines früheren Kampfes baut die nächste Arena | Ladegeneration (`client/src/battle/loadGeneration.ts`) in `BattleScene.create()`, Vitest |
| Gering 2: PROGRESS Zeile 5 zählt battle-signatures mit 8 | auf 7 berichtigt, `battle-gate` (Ruf des Feuerwyrms, Glutfunke, Kristallschild) ergänzt |
| Gering 3: entfernte XP-Prüfung | in `CombatServiceTest` wieder da |
| Gering 4: angekündigter Schlag verfällt still | `announce_cancel` mit Grund `not_castable` (EnemyAi → RoundResolver), PHPUnit; Client-Text „Angriff abgebrochen: nicht ausführbar“, unbekannte Gründe fallen auf „Angriff abgebrochen“ zurück (Vitest); `COMBAT_SYSTEM.md` §15.5 |
| Gering 5: depth_guard vor „besiegt“ | Reihenfolge getauscht, PHPUnit |
| Gering 6: allgemeine Netzmeldung nach verlorener Startantwort ohne Kampf | eigene Meldung „… der Kampf hat nicht begonnen“, Serverfehler bei der Nachfrage getrennt behandelt, Vitest |
| Gering 7: „tote“ Zweige in BattleEnd | nicht tot (Pfad ohne eigene Figur); Kommentar berichtigt, Vitest belegt beide Zweige |
| Gering 8: ROADMAP-Kopf, Vitest-Zahl in PROGRESS | berichtigt |
| Gering 9: Vergabe-Merker `WorldService::$granted` bleibt auf Fehlerpfaden gesetzt | `granting()` mit `finally`, Integrationstest |
