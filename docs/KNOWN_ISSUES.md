# Bekannte Probleme und offene Punkte

> Stand M3-A (Paketabschluss, 17.12.2026; Version weiterhin 0.3.0-m2q, vorher Abnahme M2-Quality Task 15, 14.12.2026). Sortiert nach Schwere. Erledigte Punkte werden mit Datum entfernt und im CHANGELOG erwähnt.

## Vor einem öffentlichen Betrieb zu lösen

1. **Nicht auf Hetzner getestet.** PHP-/MariaDB-Version, `memory_limit`, gleichzeitige PHP-Prozesse, `.htaccess`-Verhalten und DocumentRoot-Einstellung sind auf dem echten Tarif zu prüfen (`php backend/bin/arcantis doctor`).
2. **Keine Tests auf echten Geräten.** Alle Mobile-Prüfungen sind Browser-Emulationen (Playwright) bzw. Screenshots. iOS Safari (Safe Areas, Audio-Freischaltung, PWA-Standalone) und Android Chrome sind ungeprüft.
3. **2FA nur für den Betreiber.** Der Login erzwingt TOTP für Accounts mit hinterlegtem Geheimnis. Es fehlen: Selbsteinrichtung (QR-Code), Wiederherstellungscodes, Pflicht-2FA für alle Accounts mit Teamrechten. Muss vor M7 (Teamwerkzeuge) stehen.
4. **Keine Passwort-zurücksetzen- und E-Mail-Bestätigungsfunktion** (kein Mailversand implementiert).
5. **Lizenz:** GPLv3 ist mit dem Apple App Store schwer vereinbar; Asset-Lizenz noch nicht festgelegt; Urheberrechtsstatus KI-generierter Bilder ungeklärt.
6. **Repository ist öffentlich.** Keine Geheimnisse committen; ein automatischer Secret-Scan (gitleaks) fehlt noch.
7. **Kein Release-Paket** (`npm run release` existiert noch nicht); Deployment derzeit nur manuell.

## Funktional

8. Gelöschte Charaktere werden nur deaktiviert (Soft Delete); eine Wiederherstellung durch das Team und eine endgültige Löschfrist (Datenschutz) sind nicht umgesetzt. Die Oberfläche sagt das ehrlich.
9. Registrierungslimit 5 pro Stunde und IP kann Spieler hinter geteilten IPs (Schulen, Mobilfunk-NAT) treffen. Behelf: `php backend/bin/arcantis ratelimit:clear`. Ein feineres Verfahren ist offen.
10. Service Worker nur im Produktionsbuild aktiv und dort ungetestet.
11. Der Browser meldet beim Start ohne Sitzung einen 401 von `/api/v1/auth/me` in der Konsole. Das ist erwartetes Verhalten, sieht aber nach einem Fehler aus. Ebenso erscheint beim Antippen einer versperrten Barriere (Garten, Wohnviertel, Katakomben, Weltportale) ein 403 von `/api/v1/world/portal` als Ladefehler in der Konsole – das ist die gewollte Serverablehnung, die den Sperrtext liefert. Seit Task 15 prüft jeder Test in `e2e/world.spec.ts` die Browser-Konsole: erlaubt ist allgemein nur der 401; diese 403-Ablehnungen von `/world/portal` (die Barriere wird dort mehrfach angesprochen, jede Ablehnung ist erlaubt) erlaubt allein der Tutorial-Test, der die Gartenbarriere absichtlich antippt (`allowConsole`).

## Technische Schulden (aus dem Code-Review vom 13.12.2026)

Behoben am selben Tag: TOTP-Wettlauf, Registrierung im Wartungsmodus, nicht atomarer Installer, Origin-Prüfung bei leerer Liste, `router.php` im DocumentRoot, Lücken in `OperatorGuard`, Rollenrechte-Drift im Seeder, fest verdrahtete Datenbankangabe im Status. Offen:

- **Aussperren per E-Mail-Limit:** 8 Login-Versuche pro 15 min je E-Mail-Adresse werden vor der Passwortprüfung gezählt. Wer die Adresse kennt, kann den Login 15 Minuten blockieren. Abwägung gegen Passwort-Raten; ein abgestuftes Verfahren (z. B. Limit je E-Mail+IP-Netz) ist offen.
- **Wartungsmodus-Ausnahme:** `admin.access` (auch Helper und Game Assistent) umgeht den Wartungsmodus. Bewusst gewählt, damit das Team testen kann; ggf. auf eigenes Recht umstellen.
- **Migrationen sind nicht transaktional:** MySQL/MariaDB committen DDL implizit. Eine Migration, die mittendrin scheitert, hinterlässt einen Teilzustand. Daher vor Produktionsmigrationen immer Backup.
- `app.key` dient für HMAC und Verschlüsselung; getrennte, abgeleitete Schlüssel wären sauberer.
- `admin_audit_logs` ist nur per Konvention unveränderlich (keine DB-Rechte/Trigger).
- `beta.only`, `feature_flags`, `idempotency_keys` sind angelegt, aber noch ungenutzt; `accounts.last_character_id` hat keinen Fremdschlüssel.
- Charakternamen sind durch die Kollation akzent- und groß/kleinschreibungsunabhängig eindeutig („Élan“ = „elan“). Das ist gewollt (Schutz vor Verwechslung), aber dokumentationswürdig.
- Der Vite-Build leert `public/` nicht (`emptyOutDir: false`, weil dort auch `api/` und `.htaccess` liegen); alte gehashte Assets sammeln sich an. Das Release-Paket muss sauber gebaut werden.
- PHPStan prüft `backend/tests/` nicht.
- Unveränderliche Cache-Header gelten auch für ungehashte Dateien wie `icons/icon.svg`.

## Grafik und UX

12. Die Welt-Figuren kommen aus dem Richtungs-Rig (`client/src/game/rig/`, fünf gezeichnete Ansichten, Westen gespiegelt, rund vier Kopflängen). Animationen (Stand/Atmen, Laufen mit Bein- und Armschwung, magischer Leerlauf, Interaktion, Erscheinen, Teleport) entstehen als Transformationen der Teile (Drehen, Heben, Stauchen), nicht als gezeichnete Einzelbilder – ein Laufzyklus mit echten Zwischenposen fehlt. Die Editor-Vorschau ist weiterhin die einfachere, kindlich proportionierte SVG-Paperdoll (gleiche Farbtabelle `ui/palette.ts`). Je Figur werden beim Betreten der Welt rund 45 SVG-Teilbilder dekodiert (Desktop simuliert: ~0,1–0,4 s für fünf NPCs).
13. KI-Bilder: Testbatch (fünf Bilder), Welt-Props/Böden und die acht Lehrer-Porträts. Kartenillustrationen (außer einer) und Porträts der übrigen NPCs (Liora, Cassian, Mirela, Wenna) fehlen; diese zeigen im Gespräch die gerenderte Figur.
14. Der Schulquiz-Dialog scrollt auf 844×390, weil nicht alle Antworten auf einmal passen.
15. Kein Kontrast-Audit mit Werkzeug durchgeführt; Farben wurden nur visuell geprüft.
16. Weltgrafik ist gemischt: freistehende Props, Fassaden und Böden kommen aus der KI-Sprite-Pipeline (`tools/assets` → `client/public/world/`, Herkunft in `ASSET_LICENSES.md`), anschließende Blöcke (Mauern, Geländer, Hecken) bleiben prozedural gezeichnet, weil KI keine nahtlos anschließenden Segmente liefert. Sie wirken weniger malerisch als die Props. Fehlt eine Grafikdatei, zeichnet die Szene prozedural (ohne Ladezeitbegrenzung: ein hängender Abruf hält die Welt leer).
17. Auf 844×390 kann das Questziel oben rechts Namensschilder von NPCs am oberen Bildrand verdecken.
18. Bildraten wurden nur im Container mit Software-Rendering gemessen (siehe `PROGRESS.md`). Auf echten Mittelklasse-Smartphones ungeprüft. Seit M3-A Task 7 gibt es die Profile Niedrig/Hoch/Ultra/Automatisch und einen echten Energiesparmodus (erzwingt Niedrig, 30 Bilder/s); headless je Profil vermessen (`PERFORMANCE.md`), auf Geräten nicht. Zum Messen auf eigenen Geräten: `?perf=1`. Seit M3-A Task 6 Messwerkzeug `tools/perf/profile-world.mjs` und Befund in `PERFORMANCE.md` (Füllrate; nach den Korrekturen headless 844×390 57–60 fps, 1920×1080 12–22 fps, 844×390 mit DPR 2 17–22 fps). Größte verbleibende Last: Lichtflächen und Auflösung (DPR) – die Profile setzen dort an (headless Platz 1920×1080: Niedrig 28,4, Hoch 12,8 fps). Der gebackene Boden kostet je Karte 3,5–21 MB zusätzlichen Texturspeicher (Niedrig: ein Viertel, 0,9–5,4 MB). Die Automatik („Automatisch“) wurde im Test nur mit künstlichen Messwerten ausgelöst; ob 28 fps / 10 s auf Geräten die richtige Schwelle ist, ist offen. Niedrig wirkt durch die Hochskalierung (0,75 × CSS-Pixel) etwas weicher, Namensschilder inklusive.

## Welt (M2)

19. **`content/` muss mit deployt werden** – Server liest Karten, NPCs und Dialoge zur Laufzeit von dort. Das Release-Paket existiert noch nicht.
20. Kein Mehrspieler: andere Spieler sind unsichtbar, `instance_id` ist vorbereitet, aber fest `1` (M6).
21. Eine Serverkorrektur setzt die Figur hart zurück (kein weiches Angleichen). Bei sehr langsamen Netzen und gleichzeitig niedriger Bildrate kann das spürbar sein; in Tests trat keine Korrektur bei regulärem Laufen auf.
22. `anti_cheat_events` werden geschrieben, aber noch nirgends angezeigt (Teamoberfläche M7).
23. Der Wegfinder plant nur innerhalb einer Karte; Ziele auf anderen Karten zeigt nur der Pfeil (über Portale).
24. Wandernde NPCs (Task 11) bewegen sich nur im Client; jeder Spieler sieht sie an anderer Stelle (kein gemeinsamer Zustand, bewusst ohne Sync). Der Server prüft die Gesprächsreichweite gegen den ganzen Wanderbereich – ein NPC am anderen Ende seines Bereichs ist damit bis zu Bereichsgröße weiter weg ansprechbar als sichtbar (über die API, nicht über die Oberfläche).
25. Entdeckungen (Task 12, eingeengt in Fix-Runde 1): Die **Lesetexte** liegen nicht mehr im Client-Bundle – das Vite-Plugin `client/build/publicContent.ts` liefert dem Client nur `key`, `map`, `x`, `y`, `range`, `kind`, `title` (geprüft in `publicDiscoveries.test.ts` und per Suche im Produktions-Build). Weiterhin im Bundle, weil Funkeln, Knopf und Karte sie brauchen: Titel und Orte aller 13 Entdeckungen sowie die Karte des Stillen Archivs samt Sperrtext der Nische. Wer den Quelltext liest, sieht also, *wo* etwas zu finden ist und wie es heißt, aber nicht, was dort steht. Fund, Zähler und Durchgang entscheidet allein der Server.
26. Die Regalnische vor dem versteckten Stillen Archiv ist vor dem Fund als Lücke zwischen den Regalen sichtbar; wer hineinläuft, bekommt den ehrlichen Sperrtext („… klingt hohl …“) als Hinweis. Das ist gewollt, verrät aber den Ort.
27. Der Fundzähler (`discoveries.found/total`) ist noch kein Erfolgssystem; Entdeckungen geben bewusst keine Belohnung. Erfolge folgen später.
28. Kampf-Fundament (Stand M3-A, 17.12.2026): **Der Wettlauf zwischen Kampfbeginn und Welt-Schreibzugriffen (`enter` gegen `sync`/`portal`) ist geschlossen** – eine Sperrreihenfolge mit `CombatLock` zuerst, Zustandsversion, serverseitige Zonenprüfung (`minLevel`, Flags, Abstand, Abklingzeit), Idempotenzspeicher und `php backend/bin/arcantis combat:release <characterId>` für hängende Zeilen (Tasks 1–4, `ConcurrencyTest` mit mehreren Datenbankverbindungen; Details `ARCHITECTURE.md` ADR-13/14). **Weiterhin offen:** Es gibt noch keinen Kampf und **keinen HTTP-Endpunkt zum Kampfbeginn** (`CombatGate::begin` ist nur im Code und in Tests aufrufbar); die Übungspuppen sagen beim Untersuchen ehrlich „Übungskämpfe folgen mit M3.“ (Hinweis im Client, ohne Serveranfrage). Die Recovery mit echten Kampfsitzungen (Spec 6.2/14.5: Abwesenheit ist kein Abbruch, Auflösung ohne Daemon) ist M3-B; M3-A liefert nur `combat:release`. M3-B muss `CombatGate::finish` bzw. `leaveLocked` zum Kampfende nutzen (schreibt die Rückkehrposition). Grenzen der Tests: Die Erkennung einer fehlenden Sperre im Portalpfad liegt je Lauf bei etwa zwei Dritteln (Wiederholungen statt Beweis); die Sperrreihenfolge ist für die Weltpfade per Test erzwungen, bei `lockPosition` nur dokumentiert; die Entdeckungs-Transaktion mit Flag-Schreibzugriff wird von der Gegenprobe nicht erfasst.
29. Gebietsmusik und Umgebungsklang (Task 14) sind **nicht mit dem Ohr geprüft**: Klangbild, Pegelverhältnis zwischen Schichten und Musik, Überblendung und Lautstärke auf Smartphone-Lautsprechern sind ungehört. Automatisch geprüft sind nur Rezepte, Pegelgrenzen, Zuordnung der Karten, Überblendungs-Zeitpunkte und das Abräumen des WebAudio-Graphen (mit einer Attrappe, nicht im echten Browser-Audio). Der E2E-Test (`world.spec.ts`, Tutorial) prüft nur den **angeforderten** Klang (`music`, `ambient`, Rezept und `playing` aus `audio.worldState()`), nicht den tatsächlich aufgebauten WebAudio-Graphen im Browser. Eine Änderung des Grafikprofils (Niedrig halbiert die Schichten; Hall: Niedrig aus, Hoch leicht, Ultra voll) wirkt per Überblendung neu, eine eigene Stummschaltung gibt es nicht (Lautstärke 0). Die CPU-Last des Faltungshalls auf echten Geräten ist nicht gemessen (Profil Niedrig: kein Bus speist den Hall; Hoch: nur Musik und Effekte; Effektlautstärke 0: Umgebung nicht). Wird die Karte gewechselt, während der Kontext angehalten ist (Hintergrund), läuft die Ausblendrampe auf der angehaltenen AudioContext-Uhr, der Abbau aber nach Wanduhr – beim Fortsetzen ist dann ein Knacken möglich (selten, ungehört). Der einmalige Gesten-Listener hört auf `pointerdown`/`keydown`/`touchstart`; auf Touch-Geräten zählen Browser eher `touchend`/`click` als Aktivierung – praktisch entschärft, weil jeder Weg in die Welt über einen Klick im Titel führt, der das Audio freischaltet. Umgebungsklang folgt der Effektlautstärke, die Gebietsmusik der Musiklautstärke.
31. Kosmetik aus der Screenshot-Abnahme (Task 15, alle sechs Viewports, simuliert): Steht die Figur direkt vor einer versperrten Barriere, überdeckt je nach Viewport/Kamerastand mal die Figur das Schild „Verbotener Garten – versperrt“ (844×390), mal das Schild die Figur (932×430, 1180×820). Am Ankunftspunkt eines Durchgangs (z. B. Trainingsarena → „› Akademieplatz“) liegt die Durchgangsbeschriftung über dem Kopf der Figur. Die mittige Meldung (Sperrtext) verdeckt auf 667×375/740×360 für ihre Anzeigedauer die Figur. Nicht behoben, weil eine saubere Lösung die Tiefenordnung der Beschriftungen insgesamt betrifft (Task 9 hat Barriereschilder bewusst hinter Figuren gelegt).

## Offene Punkte aus M3-A (17.12.2026)

Quellen: Reviews der Tasks 5–7 (`.superpowers/sdd/2026-12-17-m3a-preflight/`). Alle Bildraten unten sind **headless/simuliert** (SwiftShader, Software-Rasterung), nicht auf echten Geräten gemessen.

### Laden und Fehlerseite (Task 5)

32. `?loadTimeout=<ms>` wirkt auch im Produktionsbuild und bleibt beim „Erneut laden“ erhalten. Es kann Zeitlimits nur **verkürzen** (nie verlängern oder abschalten), ist aber eine Testhilfe, die ein Spieler per URL auslösen kann.
33. Läuft das Gesamtlimit (60 s) ab, während nur noch **entbehrliche** Aufgaben offen sind, erscheint die Fehlerseite statt des prozeduralen Rückfalls (Spec 6.4 verlangt dort den Rückfall).
34. Der Aufbau der Platzhalterfiguren (Ersatz für gescheiterte NPC-Rigs) liegt außerhalb des 60-s-Fensters und hat selbst kein Zeitlimit.
35. Erreicht die Szene nie `READY` (z. B. Fehler beim Aufbau nach dem Laden), bleibt der Bildschirm schwarz – bestand schon vor M3-A und ist nicht vom Ladeplan abgedeckt.
36. Die Fehlerseite läuft auf 844×390 mit geöffneten „Technischen Details“ um wenige Pixel über (Bildlauf nötig, Inhalt bleibt erreichbar).

### Grafikprofile und Performance (Tasks 6–7)

37. **Keine Gerätemessung.** Alle Werte (`PERFORMANCE.md`) stammen aus Headless-Chromium mit SwiftShader. 1920×1080 liegt in Hoch/Ultra headless weiter unter 30 fps (Akademieplatz: Niedrig 28,4 / Hoch 12,8 / Ultra 12,4). Messung auf dem eigenen iPhone folgt über das Staging-Paket (M3-B); bis dahin sind die Schwellen (28 fps / 10 s der Automatik) ungeprüft.
38. Der gebackene Boden wird nach einem WebGL-Kontextverlust (`RESTORE_WEBGL`) neu gebacken – dieser Pfad ist **nicht getestet**.
39. Der echte Messpfad der Automatik („Automatisch“) ist nicht Ende-zu-Ende abgedeckt: die Playwright-Konfiguration fixiert das Profil auf „Hoch“, die Automatik wurde nur mit künstlichen Messwerten getestet. Ein Profilwechsel im selben Bild zweimal hintereinander oder bei fehlender Szene kann verloren gehen bzw. eine zweite Absenkung auslösen (Task-7-Review).
40. Im Profil **Niedrig** (0,75 × CSS-Pixel, hochskaliert) sind Namensschilder in der Leinwand unscharf und schwer lesbar (z. B. „Mirela Pim“). Abhilfe (Beschriftung in voller Auflösung oder als DOM) ist offen.
41. „Weiche“ und „dynamische“ Schatten sehen bis M3-B gleich aus (Unterschied nur im Profil-Parameter). Im Profil Niedrig kann ein kleiner Emitter (z. B. Entdeckungsfunkeln) auf 0 Partikel fallen.
42. Die Profiling-Läufe (`tools/perf/profile-world.mjs`) legen Konten `perf-…@arcantis.test` in der **lokalen Entwicklungsdatenbank** an (nur Dev, nie Produktion); das Werkzeug übergibt das DB-Passwort auf der Kommandozeile.
43. Task-6/7-Nebenpunkte (Reviews): gebackener Boden braucht je Karte 3,5–21 MB Texturspeicher (Niedrig ein Viertel); `perfProbe` liegt als toter Code im Produktionsbundle; `perfStats().dpr` ist das Browser-DPR, nicht das Rendern-Verhältnis; die Anzeige `?perf=1` ist nicht an DEV gebunden (reine Anzeige, im Produktionsbuild enthalten).
