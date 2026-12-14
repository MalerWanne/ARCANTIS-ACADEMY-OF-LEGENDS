# Bekannte Probleme und offene Punkte

> Stand M2-Quality, Abnahme Task 15 (0.3.0-m2q, 14.12.2026). Sortiert nach Schwere. Erledigte Punkte werden mit Datum entfernt und im CHANGELOG erwähnt.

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
11. Der Browser meldet beim Start ohne Sitzung einen 401 von `/api/v1/auth/me` in der Konsole. Das ist erwartetes Verhalten, sieht aber nach einem Fehler aus. Ebenso erscheint beim Antippen einer versperrten Barriere (Garten, Wohnviertel, Katakomben, Weltportale) ein 403 von `/api/v1/world/portal` als Ladefehler in der Konsole – das ist die gewollte Serverablehnung, die den Sperrtext liefert. Seit Task 15 prüft jeder Test in `e2e/world.spec.ts` die Browser-Konsole: erlaubt ist allgemein nur der 401; den 403 erlaubt allein der Tutorial-Test, der die Gartenbarriere absichtlich antippt (`allowConsole`).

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
18. Bildraten wurden nur im Container mit Software-Rendering gemessen (siehe `PROGRESS.md`). Auf echten Mittelklasse-Smartphones ungeprüft; ein Energiesparmodus (Auflösung 1×, weniger Partikel) existiert, ist aber nicht vermessen.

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
28. Kampfzonen und Kampfzustand (Task 13) sind nur Schnittstellen: Es gibt in M2 keinen Kampf. Die Übungspuppen der Trainingsarena sagen beim Untersuchen ehrlich „Übungskämpfe folgen mit M3.“; der Hinweis entsteht im Client ohne Serveranfrage. `combat_zone.minLevel` wird noch nirgends geprüft. Ein Kampfabbruch (z. B. hängende Zeile `in_combat`) lässt sich noch nicht über eine Oberfläche oder einen CLI-Befehl lösen – da in M2 nichts einen Kampf beginnt, kann es diesen Zustand aber nur durch direkte Datenbankeingriffe geben. M3 muss beim Kampfende `CombatState::leave` aufrufen und die gelieferte Rückkehrposition selbst nach `character_positions` schreiben (`leave` tut das bewusst nicht). Offene Wettlaufbedingung: Die Welt prüft den Kampfzustand ohne Sperre vor ihrer Transaktion; ein gleichzeitiges `enter` und `sync` könnte die Figur nach dem Speichern der Rückkehrposition noch bewegen. In M2 unerreichbar (kein Aufrufer von `enter`); **M3 muss `enter` innerhalb der Positionssperre ausführen** (oder die Kampfzeile nach `lockPosition` mit `FOR UPDATE` prüfen), siehe `COMBAT_SYSTEM.md` Abschnitt 14.
29. Gebietsmusik und Umgebungsklang (Task 14) sind **nicht mit dem Ohr geprüft**: Klangbild, Pegelverhältnis zwischen Schichten und Musik, Überblendung und Lautstärke auf Smartphone-Lautsprechern sind ungehört. Automatisch geprüft sind nur Rezepte, Pegelgrenzen, Zuordnung der Karten, Überblendungs-Zeitpunkte und das Abräumen des WebAudio-Graphen (mit einer Attrappe, nicht im echten Browser-Audio). Der E2E-Test (`world.spec.ts`, Tutorial) prüft nur den **angeforderten** Klang (`music`, `ambient`, Rezept und `playing` aus `audio.worldState()`), nicht den tatsächlich aufgebauten WebAudio-Graphen im Browser. Eine Änderung der Qualitätsstufe (Energiesparen, Effekte „niedrig“) wirkt per Überblendung neu, eine eigene Stummschaltung gibt es nicht (Lautstärke 0). Die CPU-Last des Faltungshalls auf echten Geräten ist nicht gemessen (bei „low“ und Effektlautstärke 0 wird die Umgebung nicht mehr in den Hall geschickt). Wird die Karte gewechselt, während der Kontext angehalten ist (Hintergrund), läuft die Ausblendrampe auf der angehaltenen AudioContext-Uhr, der Abbau aber nach Wanduhr – beim Fortsetzen ist dann ein Knacken möglich (selten, ungehört). Der einmalige Gesten-Listener hört auf `pointerdown`/`keydown`/`touchstart`; auf Touch-Geräten zählen Browser eher `touchend`/`click` als Aktivierung – praktisch entschärft, weil jeder Weg in die Welt über einen Klick im Titel führt, der das Audio freischaltet. Umgebungsklang folgt der Effektlautstärke, die Gebietsmusik der Musiklautstärke.
31. Kosmetik aus der Screenshot-Abnahme (Task 15, alle sechs Viewports, simuliert): Steht die Figur direkt vor einer versperrten Barriere, überdeckt je nach Viewport/Kamerastand mal die Figur das Schild „Verbotener Garten – versperrt“ (844×390), mal das Schild die Figur (932×430, 1180×820). Am Ankunftspunkt eines Durchgangs (z. B. Trainingsarena → „› Akademieplatz“) liegt die Durchgangsbeschriftung über dem Kopf der Figur. Die mittige Meldung (Sperrtext) verdeckt auf 667×375/740×360 für ihre Anzeigedauer die Figur. Nicht behoben, weil eine saubere Lösung die Tiefenordnung der Beschriftungen insgesamt betrifft (Task 9 hat Barriereschilder bewusst hinter Figuren gelegt).
32. Die Ratenbegrenzung der Welt-Endpunkte (`state` 60, `sync` 240, Aktionen 120 je Minute und Account) und das Registrierungslimit (5 je Stunde und IP) sind implementiert, aber nicht automatisiert getestet; nur das Login-Limit je E-Mail hat einen Test (`AuthApiTest::testLoginIsRateLimitedPerEmail`). Einzige Lücke bei §11-Bedingung 14 („Sicherheitsrelevante API-Manipulationen getestet“), siehe `PROGRESS.md`.
