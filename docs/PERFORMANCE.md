# Leistung der Weltszene (M3-A, Task 6 und 7)

> Zwei Teile: die Weltszene (M3-A, dieser erste Teil, Stand 17.12.2026) und der Kampf (M3-C Task 28, Teil
> „Leistung des Kampfes“ weiter unten, Stand 27.12.2026). Beide sind **ausschließlich simuliert** (Headless-Chromium,
> Software-Rendering); auf keinem echten Gerät gemessen. Im Kampf verfehlen Hoch und Ultra das Projektziel ≥ 30 fps
> in der Emulation deutlich, Niedrig den Richtwert 50 fps in mehreren Signaturzaubern und in Bossphase 3
> (KNOWN_ISSUES Nr. 99).

Stand 17.12.2026. **Alle Werte in diesem Dokument sind simuliert**: Headless-Chromium 158 im Container,
WebGL über SwiftShader (Software-Rasterung auf der CPU, 4 Kerne), `deviceScaleFactor` 1 sofern nicht anders
angegeben. Kein Wert stammt von einem echten Gerät. Headless ≠ Gerät: Ein Mobil-Grafikchip rastert um
Größenordnungen schneller als SwiftShader, hat aber eigene Grenzen (Speicherbandbreite, Wärme, Pixeldichte 2–3).
Die Messungen taugen zum **Vergleichen** (vorher/nachher, Faktor an/aus) und zum Finden von Ursachen, nicht als
Aussage „läuft auf Gerät X mit Y fps“.

## Ziel

- **≥ 30 fps** auf geeigneten Mobilgeräten (Mittelklasse, Querformat, Profil „Hoch“).
- **60 fps** auf starken Geräten und Desktop-Rechnern.
- Ob diese Ziele erreicht werden, ist **nur auf echten Geräten** feststellbar und steht aus (Gate vor M3-Abschluss,
  `KNOWN_ISSUES.md` #18). Die Headless-Werte unten erreichen das Ziel bei 844×390 (Mobil-Querformat, DPR 1), bei
  1920×1080 und bei 844×390 mit DPR 2 nicht – dort begrenzt die Software-Rasterung.

## Methode

Werkzeug: `node tools/perf/profile-world.mjs <karte> <breite> <höhe> [Optionen]` (Dev-Server 5173 und API 8080
müssen laufen). Es legt über die API ein Testkonto mit Figur an, setzt **nur in der lokalen Dev-Datenbank** die
Flags `arrival_seen` und alle `discovered:<key>` (dadurch ist das versteckte Stille Archiv betretbar, keine
Ankunftssequenz, alle Funkeln im Zustand „gefunden“) und stellt die Figur per `characters.map_key` an den ersten
Startpunkt der Zielkarte. Dann: Karte laden, 4 s Ruhe, 5 s Messfenster, Ausgabe JSON.

| Wert | Quelle |
|---|---|
| **fps (Bilder/s)** – Hauptwert | Phasers Bildzähler `game.loop.frame` / Fensterdauer; gegengeprüft per eigener `requestAnimationFrame`-Zählung (beide stimmen überein) |
| fps() Phaser-Median | Median von `__arcantisTest.fps()` alle 250 ms = Phasers `actualFps` (nur zum Vergleich mit älteren Messungen) |
| Bildzeit Median / P95 | Abstände der `requestAnimationFrame`-Aufrufe |
| Draw Calls | gezählte `gl.drawElements`/`gl.drawArrays` je Bild im Messfenster (Zähler im Testmodus) |
| Überdeckung | Summe der auf den Bildschirm geschnittenen Bildflächen aller sichtbaren Objekte / Bildschirmfläche (Rechteckflächen, inkl. transparenter Ränder – genau das, was die GPU füllen muss) |
| Objekte, Partikel, Lichter, RenderTextures, Texturspeicher (Σ Breite × Höhe × 4), DPR (seit Task 7: tatsächlich genutztes Leinwandverhältnis `dpr`, Browserwert `browserDpr`), Profil, Partikelbudget, dynamische Lichter, Zoom, JS-Heap | `__arcantisTest.perfStats()` (`client/src/game/perfProbe.ts`, nur im Testmodus) |

Optionen für Ursachenmessungen: `--off <faktor,…>` (vor der Messung abschalten), `--factors` (je Faktor eine
Messung in derselben Sitzung), `--hud off` (DOM-HUD und Vignette ausblenden), `--dpr 2`, `--unthrottled`
(Chromium ohne VSync-Takt; sonst fallen Bildzeiten in 16,7-ms-Stufen und kleine Unterschiede verschwinden),
`--cpuprofile <datei>`, `--shot <datei>`. Faktoren (`__arcantisTest.perfFactor`): `lights` (Lichtflecke, Schein,
Kristall-Auren, Portal-Schein), `overlay` (Abdunkelung per Multiplikation), `particles` (Emitter, Glitzern),
`animation` (Tweens und Bildfolgen angehalten), `offscreen` (alles außerhalb des Kameraausschnitts ausgeblendet =
ideales Culling), `ground`, `actors` (Figuren und Schatten), `labels`, `all`.

**Wichtiger Befund zur alten Messgröße:** `__arcantisTest.fps()` liefert Phasers `actualFps`, einen gleitenden
Mittelwert (α = 0,25 je Sekunde), der vom Zielwert 60 aus nur langsam fällt. Bei niedrigen Bildraten liegt er
deutlich zu hoch: Akademieplatz 1920×1080 zeigte `fps()` 12, tatsächlich liefen **5,7** Bilder/s. Die früheren
Werte in `PROGRESS.md` (Platz/Markt 14–29 fps bei 1920×1080) waren daher zu optimistisch; die 11 fps des Stillen
Archivs passten zufällig, weil es die einfachste Karte ist. Alle Tabellen hier nennen den gezählten Wert; die
`fps()`-Werte stehen in Klammern daneben.

Streuung: Zwischen Prozessen schwanken Einzelmessungen um etwa ±3 ms (844×390) bzw. ±10–20 ms (1920×1080).
Faktor-Unterschiede kleiner als das gelten als „kein Effekt“.

## Ist-Messung vor den Änderungen und Nach-Messung

Profil wie Standard („Hoch“-Äquivalent: volle Partikel, alle Lichter, Bewegung an), DPR 1, Figur am ersten
Startpunkt, Bildrate gedeckelt auf 60 (VSync). Werte: gezählte fps, in Klammern `fps()`.

| Karte | 844×390 vorher | 844×390 nachher | 1920×1080 vorher | 1920×1080 nachher | Überdeckung 1920 vorher → nachher | Objekte vorher → nachher | Texturen MB vorher → nachher |
|---|---|---|---|---|---|---|---|
| Portalhalle | 31.6 (36) | 57.4 (55) | 6.7 (14) | 12.8 (19) | 4.84 → 4.61 | 419 → 145 | 16.9 → 27.2 |
| Eingangshalle | 35.3 (37) | 59.3 (57) | 7.7 (13) | 15.5 (21) | 3.95 → 3.81 | 424 → 139 | 17.6 → 29.0 |
| Halle der Schulen | 34.6 (38) | 57 (56) | 7 (13.5) | 12.7 (19) | 4.29 → 4.07 | 579 → 214 | 24.3 → 41.7 |
| Akademieplatz | 33.6 (36) | 58 (56.5) | 5.7 (12) | 13 (19) | 4.77 → 4.24 | 784 → 204 | 20.1 → 40.6 |
| Bibliothek | 38.4 (41) | 58.9 (57) | 7.1 (13.5) | 14 (20) | 4.23 → 3.96 | 577 → 183 | 17.5 → 32.0 |
| Marktplatz | 38.9 (40) | 60 (58.5) | 9 (15) | 15.7 (22) | 3.7 → 3.43 | 553 → 144 | 16.6 → 31.9 |
| Trainingsarena | 35.2 (39) | 59.7 (57.5) | 6.9 (13) | 11.8 (19) | 4.26 → 3.97 | 586 → 179 | 17.8 → 32.4 |
| Stilles Archiv | 48.6 (50) | 59.8 (59) | 11.7 (18) | 21.5 (27) | 2.6 → 2.69 | 157 → 76 | 16.3 → 19.8 |

Weitere Kennzahlen (unverändert bzw. nebensächlich): Draw Calls 7–20 je Bild (vorher 8–20), RenderTextures vorher
0, nachher 1 (gebackener Boden), JS-Heap 55–70 MB, Zoom 1 bei 844×390 und 2 bei 1920×1080, Partikel 25–145
lebend (die Zahl schwankt mit der Bildrate, weil Emitter zeitbasiert ausstoßen).

**Mobil-Querformat mit hoher Pixeldichte** (844×390, `deviceScaleFactor` 2 → Leinwand 1688×780, Zoom 2;
entspricht bei der Pixelzahl etwa einem Telefon mit DPR ≥ 2, dessen Leinwand heute auf 2× begrenzt ist):

| Karte | vorher | nachher |
|---|---|---|
| Stilles Archiv | 14.6 (23) | 22.4 (31) |
| Akademieplatz | 9.1 (18) | 17.0 (24) |

## Ursachen

### 1. Es ist Füllrate, nicht Szeneninhalt im Sinne von „zu viele Objekte“

- **CPU-Profil** (Stilles Archiv 1920×1080, 5 s): JavaScript insgesamt < 100 ms, Rest „(program)“ – der
  Hauptthread wartet auf die Rasterung. Spiel-Logik, NPC-Gehirne, Partikel-Updates, Tiefensortierung sind
  vernachlässigbar.
- **Pixelzahl:** 1920×1080 hat 6,3 × so viele Pixel wie 844×390; die Bildzeit wächst etwa im selben Verhältnis
  (Archiv vorher 20,6 → 86,6 ms ungedrosselt). Zusätzlich verdoppelt sich bei 1920×1080 der Kamerazoom (1 → 2),
  sodass die Welt den Bildschirm voller füllt.
- **Faktor-Messungen** (ungedrosselt, vor den Änderungen): Partikel, Animationen, Culling unsichtbarer Objekte,
  Figuren, Namensschilder und DOM-HUD/Vignette ändern die Bildzeit nicht messbar (innerhalb der Streuung).
  Spürbar sind nur flächige Ebenen:

| Faktor ab (vorher) | Archiv 844 Δ ms | Archiv 1920 Δ ms | Platz 844 Δ ms | Platz 1920 Δ ms |
|---|---|---|---|---|
| Referenz (Bildzeit) | 20.6 | 86.6 | 29.2 | 144.3 |
| lights | −5.7 | −20.9 | −4.1 | −25.8 |
| overlay | −1.9 | −16.0 | −2.0 | (+20, Streuung) |
| ground | −1.9 | −10.4 | −9.1 | −39.4 |
| particles / animation / offscreen / actors / labels / DOM-HUD | ±3 | ±6 | ±4 | ±20 |
| all (nichts sichtbar) | −15.7 → 4.7 ms | −61.5 → **26.7 ms** | −24.4 → 5.7 ms | −120.7 → **27.4 ms** |

- **Kein Inhalt, trotzdem 27 ms:** Mit allen Objekten unsichtbar blieb bei 1920×1080 eine Bildzeit von 27 ms
  (37 fps). Eine leere WebGL-Seite schafft dort 60 fps. Gegenproben mit nacktem Phaser 4 (gleicher Browser,
  1920×1080, ungedrosselt): leere Szene 8,6 ms; eine bildschirmfüllende Fläche **30,2 ms mit Multisampling
  (MSAA)**, 14,4 ms ohne; zwei bildschirmfüllende Bilder 64,2 ms mit MSAA, 44,3 ms ohne.

### 2. Die drei größten behebbaren Ursachen (ohne optische Änderung)

1. **Multisampling des WebGL-Kontexts** (`antialiasGL`, Phaser-Standard an). Es glättet nur Polygonkanten; die
   Welt besteht ausschließlich aus Bildern mit transparenten Rändern, Flächen sind achsparallel. Kosten in
   SwiftShader: jede gefüllte Fläche ×1,5–3. → Abgeschaltet, Texturfilterung bleibt linear (`antialias: true`).
2. **Kamera-Hintergrundfüllung**: `cameras.main.setBackgroundColor` zeichnet jedes Bild eine bildschirmfüllende
   Fläche zusätzlich zum Löschen der Leinwand (der Hauptteil der 27 ms Leerlauf-Bildzeit). → Die Farbe wird jetzt
   als Löschfarbe des Renderers gesetzt (gleiche Farbe, keine Fläche). Kamera-Ein-/Ausblendungen sind davon
   unabhängig.
3. **Überdeckung des Bodens**: Jede Rautenkachel ist ein Rechteckbild (66×34), das die Raute nur zur Hälfte füllt;
   benachbarte Rechtecke überlappen, jedes Bodenpixel wurde etwa doppelt gezeichnet (Platz 1920: Boden allein
   1,46 Bildschirmflächen, −39 ms beim Abschalten). → Der Boden wird beim Kartenaufbau einmal in eine statische
   Textur gebacken und als ein Bild gezeichnet (Überdeckung ≤ 1). Auflösung = Quellauflösung der Kacheln
   (2 Texturpixel je Weltpixel), Kachelmitten liegen auf ganzen Pixeln → texelgenaue Kopie. Passt die Textur nicht
   in `MAX_TEXTURE_SIZE`, bleibt es bei Einzelkacheln. Nach einem WebGL-Kontextverlust wird neu gestempelt, beim
   Szenenende wird die Textur freigegeben.

### 3. Verbleibende Kosten (nicht behoben – Aufgabe der Grafikprofile, Task 7)

Nachher, Akademieplatz 1920×1080 ungedrosselt: Referenz 76,1 ms; ohne Lichter 51,4 ms (−23,5), ohne Boden
63,1 ms (−11,7), ohne Abdunkelung 70,7 ms (−4,0), nichts sichtbar 7,7 ms. Überdeckung nach Art: Lichter 1,40,
Boden 0,95, Abdunkelung 1,0, übrige Bilder 0,85.

- **Lichter** sind jetzt die größte Einzelursache: jede Lichtquelle zeichnet zwei große additive Bilder (Fleck am
  Boden unter den Figuren, Schein über allem), dazu Portal- und Funkel-Schein. Das lässt sich ohne sichtbare
  Änderung nicht verkleinern (die Verläufe reichen bis an den Rand; nur die Bildecken, ~21 %, sind leer). Die
  Lichtbudgets der Profile (Niedrig 0, Hoch ≤ 6, Ultra alle) setzen hier an.
- **Auflösung/DPR:** Die Füllrate skaliert mit der Pixelzahl. Telefone mit DPR 2–3 rendern heute bis 2× (Leinwand
  1688×780 bei 844×390). Profil „Hoch“ mit DPR ≤ 1,5 bzw. „Niedrig“ mit 0,75 × CSS-Pixel sind der wirksamste
  Hebel auf Geräten.
- **Abdunkelung** (eine bildschirmfüllende Multiplikationsfläche): nach Wegfall des MSAA nur noch ~4 ms bei
  1920×1080.

### 4. Geprüft und ohne messbaren Effekt

- **Partikel** (25–145 lebend, 16×16-Texturen): kein Effekt.
- **Animationen** (Tweens, Bildfolgen): kein Effekt.
- **Objekte außerhalb der Kamera**: ideales Culling (`offscreen` ausgeblendet, z. B. rund 290 von 778 Objekten auf
  dem Platz) ohne Effekt – außerhalb liegende Dreiecke werden vor der Rasterung verworfen, die CPU-Kosten sind klein.
- **RenderTexture-Größe**: vorher gab es keine RenderTextures; der neue gebackene Boden ist die einzige (Platz
  3272×1640 Pixel).
- **DOM-HUD und Vignette** (`--hud off`): kein Effekt.
- **Audio-Hall**: Der Faltungshall läuft im Audio-Renderthread des Browsers, nicht im Hauptthread. Eine
  `performance.now`-Messung im Audio-Graph ist nicht möglich, das CPU-Profil des Hauptthreads zeigt keine
  Audiokosten. **Nicht gemessen**; im Headless-Browser ohne Audioausgabe ist eine Aussage ohnehin wertlos.

## Optische Prüfung der Änderungen

- **Pixelvergleich** vorher/nachher mit angehaltenen Animationen und ausgeblendeten Lichtern, Partikeln, Figuren
  und Schildern (alles mit zufälliger Phase), nach 15 s Ruhe (Kamera eingeschwungen), Stilles Archiv, Akademieplatz
  und Halle der Schulen auf 844×390 und 1920×1080: Boden, Wände, Aufbauten und Abdunkelung sind **pixelgleich**;
  Unterschiede nur an selbst animierten Dingen (schwebender Kristall, Fahnen-Bildfolge, wiegender Baum,
  Brunnen-Bildfolge, Kreaturen, Spielername im HUD). Anteil Pixel mit Abweichung > 8/255: 0,15–0,74 %, auf dem
  Platz 1920×1080 2,95 % (Brunnen, Baum, Fahnen).
- **Figurenkanten** ohne MSAA in vergrößerten Ausschnitten verglichen: unverändert weich (Teile sind Bilder mit
  transparentem Rand).
- Screenshots aller 8 Karten vorher/nachher auf 844×390 und 1920×1080: `screenshots/perf-before-*.png`,
  `screenshots/perf-after-*.png` (gitignored, lokal).

## Kosten der Änderungen

- **Texturspeicher** steigt um die gebackene Bodentextur: +3,5 MB (Archiv) bis +21 MB (Platz, Halle der Schulen
  +17 MB). Auf Geräten mit wenig Grafikspeicher relevant; das Profil „Niedrig“ backt seit Task 7 mit halber
  Auflösung (ein Viertel, siehe „Grafikprofile“).
- Die Kachelanzahl der Szene sinkt (Platz 784 → 204 Objekte); weniger Objekte zu sortieren und zu übertragen.
- Kartenaufbau: einmaliges Stempeln aller Kacheln in die Textur (im Profil nicht auffällig).

## Grafikprofile (Task 7)

Werte je Profil (`client/src/state/graphicsProfile.ts`, `profileParams`):

| | Niedrig | Hoch | Ultra |
|---|---|---|---|
| Leinwand | 0,75 × CSS-Pixel, DPR ≤ 1 | DPR ≤ 1,5 | DPR ≤ 2 |
| Partikelbudget (alle Emitter zusammen) | 15 | 60 | 120 |
| Dynamische Lichter (Fleck + Schein + Flackern) | 0 – alle als statischer Fleck in den Bodentexturen gebacken | die 6 größten, Rest gebacken | alle |
| Schatten | nur Kontaktschatten (Blob) | Kontakt + Schlagschatten | wie Hoch („dynamisch“, eigener Unterschied erst ab M3-B) |
| Hintergrundanimation (Fahnen, Bäume, Kristalle, Bildfolgen, Lichtflackern, Glitzern) | aus | an | an |
| Kreaturen (Arten) | 0 | 2 | alle (3) |
| Hall | aus (kein Bus speist den Faltungshall) | leicht (Musik/Effekte, Anteil 0,3) | voll (alle Busse, 0,55) |
| Kamerawackeln/Zeitlupe (Kampf, M3-B) | aus | aus | an |
| Bodentextur | halbe Auflösung (1 Texel je Weltpixel) | volle Auflösung (2) | volle Auflösung (2) |

Energiesparen erzwingt die Niedrig-Werte und begrenzt die Welt zusätzlich auf 30 Bilder/s
(`game.loop.setFPSLimit`; gemessen: Archiv 844×390 30,1 statt 60 Bilder/s). „Automatisch“ beginnt bei Hoch und
senkt einmal je Karte eine Stufe, wenn der Median der gezählten Bildrate in den ersten 10 s unter 28 liegt.
Reduzierte Bewegung schaltet Partikel, Hintergrundanimation, Kreaturen, Shake und Zeitlupe ab.

**Messmethode:** wie oben (`profile-world.mjs`, neue Option `--profile low|high|ultra`, `--power-saver`), Headless-Chromium,
SwiftShader, Bildrate gedeckelt auf 60 (VSync), Figur am ersten Startpunkt, 4 s Ruhe, 5 s Messfenster, je ein Lauf.
**Alle Werte simuliert/headless, keine Gerätewerte.** `fpsLoop` zählt seit Task 7 gezeichnete Spielschritte (ohne
Begrenzung identisch mit dem Bildzähler von Task 6). In Klammern `fps()`.

| Karte, Viewport | Niedrig | Hoch | Ultra |
|---|---|---|---|
| Stilles Archiv 844×390 (DPR 1) | 60,1 (59) | 60,1 (58,5) | 60,0 (57) |
| Stilles Archiv 1920×1080 (DPR 1) | **49,9** (47,5) | 21,0 (26) | 19,3 (24) |
| Akademieplatz 844×390 (DPR 1) | 59,4 (57) | 55,6 (53) | 54,0 (52) |
| Akademieplatz 1920×1080 (DPR 1) | **28,4** (33) | 12,8 (19) | 12,4 (19) |
| Akademieplatz 844×390, `deviceScaleFactor` 2 | 60,0 (58) – Leinwand 633×293 | 29,3 (33) – 1266×585 | 16,0 (24) – 1688×780 |

Weitere Kennzahlen (Akademieplatz 1920×1080): Überdeckung Niedrig 3,06 / Hoch 4,03 / Ultra 4,24; lebende Partikel
13 / 40 / 65 (Budget 15 / 60 / 120); Lichtbilder 8 / 20 / 28; Objekte 157 / 195 / 204. Stilles Archiv: 5 Lichtquellen,
daher Hoch = Ultra bei den Lichtern.

Befund: Der Hebel ist die Pixelzahl. Niedrig rendert 0,56 × so viele Pixel und ohne Lichtflächen → auf dem Platz
bei 1920×1080 mehr als doppelt so viele Bilder. Zwischen Hoch und Ultra liegen bei DPR 1 nur die 4 zusätzlichen
Lichter des Platzes (12,8 → 12,4, innerhalb der Streuung); bei DPR 2 halbiert Ultra die Bildrate gegenüber Hoch
(Leinwand 1,78 × so groß). Ob Geräte das Ziel erreichen, bleibt ungemessen.

**Texturspeicher je Profil** (Σ aller Texturen laut `perfStats().textureBytes`; der gebackene Boden ist der Unterschied):

| Karte | Hoch/Ultra | Niedrig | davon Boden Hoch → Niedrig |
|---|---|---|---|
| Akademieplatz | 42,6 MB | 26,4 MB | 21,5 → 5,4 MB (3272×1640 → 1636×820) |
| Stilles Archiv | 20,8 MB | 18,0 MB | 3,7 → 0,9 MB |

Bei Niedrig wird der Boden mit halber Auflösung gebacken (Auflösungsfaktor 0,75: höchstens 1,5 Bildschirmpixel je
Texel bei 1920×1080). Optisch geprüft (Screenshots unten): etwas weicher, keine Kanten- oder Kachelfehler.

**Optische Prüfung der Profile:** Screenshots `screenshots/t7-world-<karte>-<profil>-<breite>.png` (Archiv auf
667×375, 844×390, 1180×820, 1920×1080; Platz auf 844×390 und 1920×1080) und `screenshots/t7-settings-*.png`
(gitignored). Niedrig wirkt beabsichtigt: Lampenlicht liegt als warmer Fleck am Boden (gebacken mit Deckkraft 0,85
statt 0,5, weil der Schein über allem fehlt), Bild und Namensschilder etwas weicher (Hochskalierung durch den
Browser), keine Fahnenbewegung, weniger Funkeln. Hoch und Ultra sind bei DPR 1 kaum zu unterscheiden.

## Wiederholen

```bash
service mariadb start
npm run dev:api & npm run dev &
node tools/perf/profile-world.mjs quiet_archive 844 390
node tools/perf/profile-world.mjs plaza 1920 1080 --unthrottled --off lights
node tools/perf/profile-world.mjs plaza 844 390 --dpr 2 --shot screenshots/perf-plaza-dpr2.png
node tools/perf/profile-world.mjs plaza 1920 1080 --profile low      # Grafikprofil (Standard des Werkzeugs: high)
```

Messanzeige auf eigenen Geräten: `?perf=1` an die Adresse hängen (auch im Produktions-Build) – zeigt gezählte
Bilder/s, Profil, Leinwand-DPR (und Geräte-DPR), lebende Partikel und Objekte. Werte von dort bitte mit Gerät,
Browser und Profil notieren; erst sie sind Gerätewerte.

Jeder Lauf legt ein Testkonto in der Dev-Datenbank an (E-Mail `perf-…@arcantis.test`).

---

# Leistung des Kampfes (M3-C Task 28)

Stand 27.12.2026, Commit-Basis `9179ef7`. **Jeder Wert in diesem Abschnitt ist simuliert (Chromium-Emulation im
Container, headless)** – Headless-Chromium (Playwright-Build unter `/opt/pw-browsers/chromium`), WebGL über
SwiftShader (Software-Rasterung auf der CPU), 4 CPU-Kerne des Containers, keine Wärmedrosselung, kein Akku. Kein
Wert stammt von einem echten Gerät. Die Zahlen taugen zum Vergleichen (Profil gegen Profil, Zauber gegen Zauber,
Netzprofil gegen Netzprofil) und zum Finden der größten Verursacher, nicht als Aussage „läuft auf Gerät X mit Y fps“.

Rohdaten (JSON, je Lauf und Messfenster): `docs/perf/m3c-task28/`. Werkzeuge: `tools/perf/bundle-report.mjs`,
`tools/perf/profile-battle.mjs` (Aufrufe unter „Wiederholen“ am Ende dieses Abschnitts).

## Bundle-Größen (Produktions-Build)

`npm run build` erfolgreich (übliche Chunk-Warnung für `createGame`). Größen aus `tools/perf/bundle-report.mjs`
(gleicher Build mit Quellkarten in ein temporäres Verzeichnis): roh / gzip -9 / brotli -11 in Byte.

| Chunk | geladen | roh | gzip | brotli | Inhalt laut Quellkarte (minifizierte Byte) |
|---|---|---|---|---|---|
| `main-*.js` | sofort (Titel) | 315 418 | 99 626 | 86 371 | React 218 023, übriger Client 69 629, Audio-Code 13 193 |
| `main-*.css` | sofort | 61 911 | 13 245 | 11 746 | – |
| `WorldScreen-*.js` | beim Betreten der Welt (`import()`) | 411 308 | 102 724 | 85 211 | **Kampf 131 385** (React-Kampfoberfläche, Gegner-/Beschwörungsmanifeste, Arena-Themen), Welt 75 602, übriger Client 38 766, Audio-Code 16 249 |
| `WorldScreen-*.css` | mit der Welt | 36 750 | 8 779 | 7 830 | – |
| `createGame-*.js` | mit der Welt | 1 804 595 | 482 235 | 388 724 | Phaser 1 427 299, **Kampf 166 276** (Szene, Choreografie-Engine, Zeichenmodule der Signaturzauber, Boss), Welt 48 586 |

- **Kern vs. Kampf:** Es gibt **keinen eigenen Kampf-Chunk**. Der Kampfcode (≈ 298 KB minifiziert = 131 385 + 166 276,
  ≈ 13 % der 2,22 MB Welt-JavaScripts) liegt in den beiden Welt-Chunks und wird beim Betreten der Welt mitgeladen,
  auch wenn nie gekämpft wird. Das Titelbild braucht nur `main` (99,6 KB gzip, Ziel < 300 KB: erfüllt); Phaser lädt
  erst mit der Welt (erfüllt).
- **Kampfgrafik** (`client/public/battle/`, im Build `battle/`): **2 874 767 Byte = 2,74 MiB gesamt** (Ruling 16:
  ≤ 6 MB → erfüllt), davon Karten 959 772, Beschwörungen 452 414, Gegner 364 410, Innenhof 354 650, Bibliothek
  198 080, Trainingsarena 182 372, Archiv 182 332, Effekte 174 490, Manifest 6 247.
- **Klang** (`audio/`, nicht Teil von Ruling 16): 5,64 MB gesamt (je Datei `.ogg` und `.m4a`; der Browser lädt eine
  Fassung). Kampfmusik `battle.ogg` 603 466, `boss-draft.ogg` 551 248, `victory.ogg` 103 731, `defeat.ogg` 167 836.

## Ladezeit bis zum ersten Kampf (simuliert)

**Bedingungen:** Produktions-Build aus `public/`, ausgeliefert vom lokalen Dateiserver des Werkzeugs (statische
Dateien, `/api` an `php -S` mit 4 Arbeitsprozessen weitergereicht); frischer Browserkontext (leerer Cache, Cache per
CDP abgeschaltet, Service Worker blockiert); Viewport 844×390, `deviceScaleFactor` 2, Touch/Mobil-Emulation, Profil
Hoch; **4× CPU-Drosselung** (`Emulation.setCPUThrottlingRate` 4) während des ganzen Laufs; Figur steht (nur für die
Messung in der Dev-Datenbank gesetzt) in der Trainingsarena neben der Übungspuppe – der erste Kampf ist Frost-Figur
Stufe 1 gegen die Übungspuppe (regulärer Inhalt). Netz per `Network.emulateNetworkConditions`:

| Profil | Latenz (zusätzliche RTT) | Download | Upload | Herkunft |
|---|---|---|---|---|
| **4G** | 165 ms | 1 012 500 Byte/s (9 Mbit/s × 0,9) | 168 750 Byte/s (1,5 Mbit/s × 0,9) | Chrome-DevTools-Voreinstellung „Fast 4G“ |
| **„Fast 3G“** | 562,5 ms | 180 000 Byte/s (1,6 Mbit/s × 0,9) | 84 375 Byte/s (750 kbit/s × 0,9) | Chrome-DevTools-Voreinstellung „Fast 3G“ (heute „Slow 4G“) |

Kompression: `public/.htaccess` enthält **keine** `mod_deflate`-Regel; ob das Hetzner-Paket von sich aus komprimiert,
ist nicht geprüft. Deshalb je Netzprofil zwei Reihen: ohne Kompression (wie die `.htaccess` heute) und mit gzip -6
für HTML/JS/CSS/JSON/SVG (wie es `mod_deflate` täte). Je Reihe 3 Läufe; Median, in Klammern der schlechteste Lauf (ms).

| Netz | Kompression | erste Malung (FCP) | Titel bedienbar („Fortsetzen“) | Welt bereit nach „Fortsetzen“ | **Kampf bereit nach „Herausfordern“** | Kampfdateien fertig |
|---|---|---|---|---|---|---|
| 4G | keine | 832 (896) | 2 080 (2 139) | 7 565 (7 571) | **4 940 (5 117)** | 1 794 (1 819) |
| 4G | gzip | 588 (596) | 1 628 (1 669) | 6 132 (6 217) | **5 142 (5 457)** | 1 840 (1 845) |
| Fast 3G | keine | 3 396 (3 404) | 7 044 (7 056) | 24 514 (24 808) | **9 289 (9 744)** | 8 771 (8 865) |
| Fast 3G | gzip | 1 912 (1 920) | 5 513 (5 536) | 14 627 (14 687) | **9 189 (9 210)** | 8 746 (8 778) |

„Kampf bereit“ = Kampfoberfläche im Zustand `choosing` (`.bt[data-ui="choosing"]`, Kartenhand sichtbar) nach dem Tipp
auf „Herausfordern“; enthält den vollen Übergang Welt→Arena (2,2 s) und das Abspielen der Startereignisse.
„Kampfdateien fertig“ = erste bis letzte Nicht-API-Anfrage dieses Abschnitts.

**Übertragen je Abschnitt** (Byte über die Leitung, erster Lauf): Titel 0,88 MB ohne / 0,65 MB mit gzip (JS 315 559 /
100 143, Schriften 118 386, Titelbild-Grafik ≈ 0,38–0,41 MB); Welt 3,33 / 1,63 MB (JS 2 216 173 / 588 950, Weltgrafik
≈ 0,95–0,99 MB, Gegnerfiguren der Karte 74 034); **erster Kampf 1,34 MB** (kaum komprimierbar): **Kampfgrafik 406 662
in 11 Dateien** (Trainingsarena 182 727, Effekte 108 751, Frosttitan 69 967, eine Karte 45 217), Manifest 6 429 /
1 347, **Klang 923 008** in 6 Dateien (`battle.ogg` 603 643, `victory.ogg` 103 908, `defeat.ogg` 168 013, drei
Effektklänge 47 444), API 1,9 KB. Gesamt vom kalten Start bis zum ersten Kampf 5,55 MB ohne / 3,61 MB mit gzip.

**Befund:**
- Auf 4G ist der Kampfeinstieg mit ≈ 5 s nicht netz-, sondern ablaufgebunden (Dateien nach 1,8 s fertig; Übergang
  2,2 s und Startereignisse bei 4× CPU-Drosselung) – gzip ändert nichts.
- Auf „Fast 3G“ wartet die Arena auf ihre Bilder (`BattleScene` baut nach `loadBattleAssets` auf), und die teilen
  sich die Leitung mit **0,92 MB Klang**, der gleichzeitig startet: Kampfmusik und **beide** Ergebnis-Jingles werden
  bei Kampfbeginn geladen. 1,34 MB / 180 KB/s ≈ 7,4 s + Latenz ≈ 8,8 s gemessen. Ohne den gleichzeitigen Klang
  wären es rechnerisch ≈ 2,3 s für die 0,41 MB Bilder. Nicht behoben (Aufgabe ist Messung), KNOWN_ISSUES Nr. 99 (b).
- Ohne Kompression kostet „Fast 3G“ beim Titel 1,5 s und bei der Welt ≈ 10 s mehr (JS 2,5 MB statt 0,69 MB).
  KNOWN_ISSUES Nr. 99 (c).
- Richtwert der Skill „erster sichtbarer Titelbildschirm < 3 s bei Fast 3G und 4× CPU“: erste Malung 1,9 s mit gzip
  (erfüllt), 3,4 s ohne (verfehlt); bedienbar ist der Titel erst nach 5,5 s bzw. 7,0 s (wartet auf `auth/me`).

## Kampfgrafik je Kampf gegen Ruling 16 (simuliert gemessen)

| Messung | Kampfbilder | Ruling 16 |
|---|---|---|
| Erster Kampf (Frost Stufe 1 gegen Übungspuppe, Produktions-Build), nur Kampfabschnitt | **406 662 Byte (0,39 MiB)**, 11 Dateien | ≤ 2,5 MB je Kampf: erfüllt |
| Dasselbe inkl. der vorher in der Welt geladenen Gegnerfiguren | 480 696 Byte (0,46 MiB) | erfüllt |
| Gate-Läufe (Testinhalt, alle `/battle/`-Bilder der ganzen Sitzung: Weltgegner der Gate-Arena + Kampf + Karten der Hand) | 637 480 (Sturm) bis **845 018 Byte (0,81 MiB, Inferno mit Feuerwyrm und drei Karten)**; Boss 762 604 (Wächter, Kristalle, Archiv, Uhr) | erfüllt (obere Schranke, enthält Weltgegner) |
| Alle Kampfgrafiken | 2 874 767 Byte (2,74 MiB) | ≤ 6 MB: erfüllt |

Lazy: Kampfbilder werden erst bei „Herausfordern“ geladen (außer den Gegnerfiguren, die in der Welt stehen und dort
schon gebraucht werden). Der Unit-Test `battleArt.test.ts` prüft das Budget weiterhin statisch über alle Schulen.

## Bilder/s und JS-Heap je Grafikprofil bei 4× CPU-Drosselung (simuliert)

**Bedingungen:** Gate-Instanz der E2E-Tests (Vite-Dev-Server 5174 mit Testinhalt, API 8081 – dieselben Fixtures
`set-level`/`set-spells`/`set-milestone` und gepinnten Seeds wie `battle-gate`, `battle-signatures`, `battle-boss`);
Viewport 844×390, `deviceScaleFactor` 2, Touch/Mobil-Emulation; Profile über die gespeicherte Einstellung,
geprüft mit `__arcantisTest.graphics()` (Leinwandpixel je CSS-Pixel: Niedrig 0,75 → 633×293, Hoch 1,5 → 1266×585,
Ultra 2 → 1688×780); Kampfgeschwindigkeit 1×, volle Animationen. **4× CPU-Drosselung nur in den Messfenstern**
(Aufbau und Aussetz-Runden ungedrosselt). Bildrate gedeckelt auf 60 (VSync-Takt von Headless-Chromium).
Bilder/s aus `requestAnimationFrame`-Abständen, Heap aus `performance.memory.usedJSHeapSize` (Chromium mit
`--enable-precise-memory-info`), alle ~250 ms. **Wichtig:** Der Dev-Server liefert unminifizierten Code und den
React-Entwicklungsbuild; die Testschnittstelle `__arcantisTest`, über die die Messung den Beginn jeder Choreografie
findet, gibt es nur dort. Eine Gegenprobe im Produktions-Build (nur Arena-Leerlauf, siehe unten) zeigt dieselbe
Bildrate und etwa den halben JS-Heap.

Fenster: **Leerlauf** 3 × 3 s, Spieler am Zug; **normaler Zauber** vom Beginn der Choreografie 2,0 s (Glutfunke,
Kristallschild); **Signaturzauber** 6,0 s (Ruf des Feuerwyrms 5,6 s = seine volle Dauer). Die Fenster sind feste
Obergrenzen nach den Dauerregeln (normal ≤ 2,0 s, Signatur ≤ 6,0 s), nicht die tatsächliche Choreografiedauer: laut
`client/src/battle/vfx/*.json` dauern Glutfunke 1,46 s, Kristallschild 1,30 s, die Signaturzauber 5,4–5,6 s (Auge
des Sturms 5,4, Sternenkatastrophe 5,5, übrige 5,6). Der Rest des Fensters (0,4–0,6 s bei den Signaturen außer dem Feuerwyrm, 0,5–0,7 s bei
normalen Zaubern) zeigt das Ausklingen (Treffer, Zahlen, Rückkehr zur Hand); ist er günstiger als die Choreografie,
liegt die gemessene Bildrate etwas zu hoch – bei den normalen Zaubern am stärksten. Nicht neu gemessen. **Bossphase 3:** Leerlauf
3 × 3 s mit Urteilszähler und Aura sowie zwei Runden Abspielen (vom Tipp bis zum nächsten Zug, 2,7–4,5 s).
Läufe: Inferno (Leerlauf, normale Zauber, Feuerwyrm) 3 je Profil, jede andere Signatur und der Boss 2 je Profil.

Spalten: **n** Messfenster; **fps Median** über die Fenster; **schlechtestes Fenster**; **5-%-Tief** = 1000 / P95 der
Bildabstände, schlechtestes Fenster (die Bildrate, die 95 % der Bilder mindestens erreichen); **max. Bildzeit**
längster einzelner Bildabstand; **Heap** Median der Fenstermediane / Maximum aller Proben (MB = 2²⁰ Byte).

| Szenario | Profil | n | fps Median | schlechtestes Fenster | 5-%-Tief | max. Bildzeit ms | Heap MB Median / max |
|---|---|---|---|---|---|---|---|
| Arena-Leerlauf (Trainingsarena, Feuergeist) | Niedrig | 9 | 59,7 | 58,7 | 59,5 | 49,9 | 73,3 / 85,3 |
| | Hoch | 9 | 25,0 | 23,2 | 20,0 | 83,3 | 80,7 / 88,5 |
| | Ultra | 9 | 15,3 | 14,2 | 12,0 | 100,0 | 76,3 / 83,3 |
| Normaler Zauber: Glutfunke | Niedrig | 3 | 56,9 | 55,9 | 59,5 | 66,7 | 73,8 / 80,6 |
| | Hoch | 3 | 21,1 | 20,9 | 10,0 | 116,7 | 79,5 / 84,7 |
| | Ultra | 3 | 13,0 | 12,3 | 7,5 | 166,6 | 78,0 / 83,9 |
| Normaler Zauber: Kristallschild | Niedrig | 3 | 56,9 | 50,3 | 29,9 | 99,9 | 77,1 / 82,1 |
| | Hoch | 3 | 23,5 | 22,2 | 15,0 | 116,6 | 80,5 / 85,4 |
| | Ultra | 3 | 13,6 | 13,0 | 6,7 | 200,0 | 75,4 / 82,1 |
| Ruf des Feuerwyrms (Inferno) | Niedrig | 3 | 59,3 | 58,7 | 59,5 | 66,7 | 75,5 / 83,6 |
| | Hoch | 3 | 21,2 | 21,0 | 15,0 | 116,6 | 80,4 / 86,8 |
| | Ultra | 3 | 13,9 | 12,2 | 10,0 | 166,7 | 75,9 / 86,9 |
| Zorn des Frosttitans | Niedrig | 2 | 56,5 | 56,0 | 59,5 | 116,7 | 79,7 / 90,0 |
| | Hoch | 2 | 17,2 | 17,1 | 12,0 | 149,9 | 80,1 / 87,1 |
| | Ultra | 2 | 10,7 | 10,1 | 7,5 | 183,3 | 77,0 / 86,6 |
| Auge des Sturms | Niedrig | 2 | 50,0 | 46,3 | 29,9 | 116,7 | 76,6 / 85,3 |
| | Hoch | 2 | 13,9 | 13,1 | 10,0 | 166,8 | 78,8 / 86,2 |
| | Ultra | 2 | 8,5 | 8,5 | 5,5 | 233,3 | 76,3 / 86,1 |
| Wächter des Weltenbaums | Niedrig | 2 | 48,8 | 42,8 | 20,0 | 283,3 | 76,8 / 84,6 |
| | Hoch | 2 | 14,1 | 14,0 | 7,5 | 166,7 | 78,9 / 87,0 |
| | Ultra | 2 | 10,1 | 10,0 | 6,0 | 183,2 | 83,2 / 86,9 |
| Fluch der Finsternis | Niedrig | 2 | 50,4 | 48,8 | 29,9 | 100,0 | 76,9 / 87,4 |
| | Hoch | 2 | 16,1 | 14,8 | 7,5 | 166,7 | 81,7 / 89,2 |
| | Ultra | 2 | 10,1 | 9,6 | 6,0 | 216,7 | 77,7 / 86,7 |
| Ruf des Sonnenphönix | Niedrig | 2 | 40,8 | 39,1 | 20,0 | 166,7 | 81,0 / 90,6 |
| | Hoch | 2 | 13,3 | 12,6 | 7,5 | 200,0 | 78,8 / 86,3 |
| | Ultra | 2 | 8,2 | 7,4 | 4,3 | 300,0 | 74,5 / 85,3 |
| Sternenkatastrophe | Niedrig | 2 | 46,7 | 41,5 | 29,9 | 166,8 | 75,9 / 85,2 |
| | Hoch | 2 | 13,2 | 12,6 | 10,0 | 250,1 | 76,5 / 85,9 |
| | Ultra | 2 | 8,5 | 8,2 | 6,0 | 299,9 | 76,1 / 82,3 |
| Zerbrochene Ewigkeit | Niedrig | 2 | 35,6 | 33,9 | 20,0 | 216,8 | 82,4 / 89,4 |
| | Hoch | 2 | 12,8 | 12,7 | 8,6 | 199,9 | 78,5 / 89,5 |
| | Ultra | 2 | 8,2 | 8,1 | 5,0 | 283,4 | 77,5 / 85,5 |
| Bossphase 3, Leerlauf (Archiv, Urteil, Aura) | Niedrig | 6 | 48,4 | 47,0 | 29,9 | 50,0 | 91,8 / 100,6 |
| | Hoch | 6 | 18,1 | 17,2 | 15,0 | 83,4 | 79,5 / 87,5 |
| | Ultra | 6 | 11,1 | 10,1 | 7,5 | 200,0 | 78,8 / 84,6 |
| Bossphase 3, Runde abspielen | Niedrig | 4 | 36,6 | 32,0 | 7,5 | 183,2 | 73,2 / 76,5 |
| | Hoch | 4 | 13,7 | 13,3 | 6,0 | 250,0 | 82,6 / 101,4 |
| | Ultra | 4 | 9,3 | 9,0 | 4,6 | 266,7 | 76,5 / 85,5 |

**Ursachen-Gegenproben** (je ein Lauf Inferno, `docs/perf/m3c-task28/diag-*.json`): ohne CPU-Drosselung (1×) Hoch
Leerlauf 34,4 / Feuerwyrm 30,2 fps, Ultra 20,5 / 17,3; mit `deviceScaleFactor` 1 (Leinwand Hoch = Ultra = 844×390)
Hoch 33,9 / 31,4, Ultra 35,6 / 32,8, Niedrig 59,3 / 49,1. Die Bildrate hängt also an beidem: an der Pixelzahl
(SwiftShader rastert auf denselben 4 Kernen, die Drosselung wirkt darauf nicht) und an der gedrosselten
Hauptschleife. Zwischen zwei Läufen derselben Bedingung streuen Fenster um bis zu ±4 fps bei Hoch und bis zu ±10 fps
bei Niedrig (z. B. Bossphase 3 Leerlauf Niedrig 48 im Batch, 60 in einem Vorlauf); bei Signaturzaubern mit Niedrig
auch mehr: Ein Funktionslauf nach der Überarbeitung des Werkzeugs (Fix-Runde 1, `fix1-fps-frost.json`) ergab für
Zorn des Frosttitans 38,7 fps statt 56,0/57,0 im Batch, die Bossphase 3 (`fix1-fps-boss.json`) Leerlauf 50,9–54,6
und Runde 39,3/42,1 statt 48,4/36,6. Werte nahe der 50-fps-Grenze sind daher nur auf ±10–20 fps belastbar.

**Gegenprobe Produktions-Build** (Fix-Runde 1, `tools/perf/profile-battle.mjs prodidle`, `prodidle.json`): Arena-
Leerlauf im Produktions-Build (`public/`, minifiziert, React-Produktionsbuild), erster Kampf gegen die Übungspuppe
(regulärer Inhalt, gleiche Trainingsarena, aber anderer Gegner als der Feuergeist der Gate-Läufe), gleiche
Bedingungen (844×390, DPR 2, 4× CPU nur im Fenster, 3 × 3 s); je Profil 3 Läufe = 9 Fenster. Das Profil ist die
gespeicherte Einstellung, geprüft über das Verhältnis Leinwandpixel / CSS-Pixel (0,75 / 1,5 / 2 wie erwartet).
Zum Vergleich der Dev-Build-Leerlauf aus der Tabelle oben:

| Profil | Produktions-Build fps Median (schlechtestes Fenster, 5-%-Tief) | Dev-Build fps Median (schlechtestes Fenster) | Heap MB Median / max Produktion | Heap MB Median / max Dev |
|---|---|---|---|---|
| Niedrig | 59,0 (57,3; 59,5) | 59,7 (58,7) | 37,0 / 40,6 | 73,3 / 85,3 |
| Hoch | 22,0 (21,4; 15,0) | 25,0 (23,2) | 37,4 / 41,7 | 80,7 / 88,5 |
| Ultra | 13,5 (12,2; 8,6) | 15,3 (14,2) | 38,1 / 42,2 | 76,3 / 83,3 |

Befund: Im Leerlauf ist der Produktions-Build nicht schneller (Hoch/Ultra sogar 2–3 fps niedriger – innerhalb der
Streuung bzw. durch den anderen Gegner erklärbar); der Dev-Build verzerrt die Leerlauf-Bildrate also nicht nach unten.
Der JS-Heap ist im Produktions-Build etwa halb so groß (≈ 37–42 MB statt 73–89 MB) – die Heapwerte der Tabelle oben
sind Dev-Build-Werte und überschätzen den Produktionsbedarf. **Grenze der Gegenprobe:** Niedrig erreicht im Leerlauf
in beiden Builds die 60-fps-Grenze (VSync-Deckel), deshalb sagt sie nichts über den Mehraufwand des Dev-Builds bei
Last. Gerade die Ergebnisse **unter 50 fps mit Niedrig** (Signaturzauber, Bossphase 3) sind hauptschleifengebunden
(Pixelzahl klein) und damit am stärksten dem Mehraufwand des Dev-Builds (unminifiziert, React-Entwicklungsbuild)
ausgesetzt; Zauber und Bossphase 3 im Produktions-Build zu messen, ginge nur mit einer Erkennung des
Choreografiebeginns ohne Testschnittstelle (z. B. über die Antwort von `combat/action` und eine feste Verzögerung)
und mit gepinnten Seeds, die der Produktionsserver (`app.env` production) nicht annimmt – nicht gemacht.

**Befund:**
- **Niedrig** hält in Leerlauf, normalen Zaubern, Feuerwyrm und Frosttitan 50–60 fps – beim Frosttitan **nicht
  verlässlich**: der Batch ergab 56,0/57,0, ein späterer Lauf 38,7 fps (siehe Streuung oben), er zählt daher nicht
  als sicheres Bestehen des Richtwerts; die übrigen Signaturzauber
  fallen auf 36–50 fps (Zerbrochene Ewigkeit 35,6, Sonnenphönix 40,8), die abgespielte Bossrunde auf 36,6 (schlechtestes
  Fenster 32,0). Der Skill-Richtwert „≥ 50 fps bei 4× Drosselung“ wird damit auch mit Niedrig **verfehlt**
  (simuliert): im Median von 4 der 8 Signaturzauber (Wächter 48,8, Sternenkatastrophe 46,7, Sonnenphönix 40,8,
  Zerbrochene Ewigkeit 35,6), im schlechtesten Fenster zusätzlich von Auge des Sturms (46,3) und Fluch der Finsternis
  (48,8), und in Bossphase 3 (Leerlauf 48,4, Runde 36,6).
- **Hoch** liegt bei 12,8–25 fps, **Ultra** bei 8–15 fps – weit unter dem Projektziel „≥ 30 fps auf geeigneten Geräten
  mit Hoch“. Das ist ein Headless-Wert mit Software-Rasterung bei DPR 2; ein Geräte-Grafikchip rastert um
  Größenordnungen schneller. Ob Geräte das Ziel erreichen, ist **ungemessen** (KNOWN_ISSUES Nr. 18 und Nr. 99 (a)).
- Teuerste Choreografien (Hoch): Zerbrochene Ewigkeit 12,8, Sternenkatastrophe 13,2, Sonnenphönix 13,3, Auge des
  Sturms 13,9 fps – die drei Zeichenmodule aus Task 22 und die Vollbild-Wolkendecke; günstigste Signatur: Feuerwyrm 21,2.
- Einzelbilder > 200 ms (Ruckler) treten bei Hoch/Ultra in fünf Signaturzaubern und in der Bossrunde auf, bei
  Niedrig einmal (Wächter des Weltenbaums, 283 ms); eine Long-Task-Messung (PerformanceObserver) wurde nicht gemacht.
- **JS-Heap** bleibt in allen Szenarien bei 73–92 MB im Median und höchstens 101,4 MB (Bossrunde, Hoch); kein
  Anstieg über die Läufe erkennbar (je Lauf ein neuer Kontext, kein Dauertest auf Lecks).

## Nicht gemessen

- **Echte Geräte** (iPhone/Android): keine. Alle Zahlen sind Emulation.
- **GPU-Speicher/Texturspeicher des Kampfes**: `perfStats()` gibt es nur für die Weltszene; für `BattleScene` keine Zählung.
- **Long Tasks** und Eingabeverzögerung: nicht erfasst.
- **Fps im Produktions-Build**: nur Arena-Leerlauf gemessen (Gegenprobe oben). Zauber, Signaturzauber und Bossphase 3
  nur im Dev-Build: Die Messung findet den Beginn jeder Choreografie über `__arcantisTest` (nur im Dev-Build), und der
  Boss sowie die gepinnten Seeds gibt es nur in der Gate-Instanz (Testinhalt, `app.env` testing).
- **Wärmedrosselung, Akku, Speicherdruck** eines Telefons: im Container nicht nachbildbar.
- **Brotli/gzip auf Hetzner**: nicht geprüft, ob der Server komprimiert; deshalb beide Varianten simuliert.
- **Kampf auf langsamen Netzen mit Bossmusik**: die Ladezeit ist nur für den ersten regulären Kampf gemessen, nicht
  für den Boss (der zusätzlich `boss-draft.ogg` 551 KB lädt).

## Wiederholen

```bash
mysqld_safe &                                                      # bzw. service mariadb start
npm run build                                                      # Produktions-Build nach public/
PHP_CLI_SERVER_WORKERS=4 php -S 127.0.0.1:8080 -t public public/router.php &
ARCANTIS_CONFIG=$PWD/e2e/fixtures/gate-config.php PHP_CLI_SERVER_WORKERS=4 php -S 127.0.0.1:8081 -t public public/router.php &
npx vite --config e2e/gate.vite.config.ts &                        # Gate-Client 5174
php backend/bin/arcantis ratelimit:clear
node tools/perf/bundle-report.mjs > bundle.json
node tools/perf/profile-battle.mjs load --net fast3g --compress none --runs 3 --out load.json
node tools/perf/profile-battle.mjs fps --scenario inferno --runs 3 --out fps-inferno.json   # frost … chronos, boss
node tools/perf/profile-battle.mjs fps --scenario inferno --profiles high --cpu 1 --dpr 1   # Gegenprobe
node tools/perf/profile-battle.mjs prodidle --profiles low,high,ultra --runs 3                 # Leerlauf im Produktions-Build
```

Jeder Lauf legt Testkonten in der Dev-Datenbank an (`perf-battle-…@arcantis.test` bzw. `e2e-perf-battle-…`). Ein
voller Satz (9 Szenarien × 3 Profile, wie oben) dauerte im Container ≈ 48 min.
