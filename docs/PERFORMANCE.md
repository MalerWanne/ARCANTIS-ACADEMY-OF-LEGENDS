# Leistung der Weltszene (M3-A, Task 6 und 7)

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
