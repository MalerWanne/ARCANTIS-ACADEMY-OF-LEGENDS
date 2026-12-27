# ARCANTIS – Art Direction & Stilbibel

> Status: Stand Paketabschluss M3-C (27.12.2026). §1–3 sind die Stilbibel (Konzept); umgesetzt ist nur, was ausdrücklich als vorhanden vermerkt ist – für den Kampf §3a (Kampf-Stilregeln, im Qualitäts-Gate vom 26.12.2026 vom Nutzer freigegeben), §4 und §6.

Ergänzt [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) (UI) um die Bildsprache von Illustrationen, Figuren,
Welt und Effekten. Herkunftsnachweise je Asset gehören in `docs/ASSET_LICENSES.md`.

---

## 1 · Stilbibel

**Leitmotiv:** „Arkane Buchmalerei bei Nacht“ – gemalte, warme Fantasy-Illustration mit dem Gefühl
eines illuminierten Grimoires. Märchenhaft, einladend, detailreich in der Mitte, ruhig an den
Rändern (Platz für UI).

| Aspekt | Vorgabe |
|---|---|
| Palette | Grundton Nachtblau `#0B1020` bis Königsviolett `#33245E`; Magie in Violett `#8056CC`; Akzente in Gold `#DDB66B` und Kerzenlicht `#FFF1CF`; Schulfarben nur als Akzent (Feuer orange, Frost eisblau usw., siehe `schools.json`) |
| Licht | Zwei Quellen: kühles Mond-/Magielicht (violett-blau) von oben, warmes Kerzen-/Fensterlicht (gold) aus der Szene. Lichtkanten statt harter Schlagschatten. Leichte Vignette. |
| Pinsel | Digitale Malerei mit sichtbarem, weichem Pinselduktus; Konturen gemalt, nicht als harte Vektorlinie; feine Goldglanzpunkte. Keine Fotorealistik, kein Cel-Shading, kein Pixel-Art. |
| Formen | Hohe, schlanke Türme, Spitzbögen, Kuppeln; organisch geschwungene Magieformen; Runen als Kreise und Rauten. |
| Atmosphäre | Nebel, schwebende Lichtpartikel, Sternenhimmel, großer Mond. Staunen vor Bedrohung. |
| Figuren | Proportionen leicht stilisiert (eher „Bilderbuch-heroisch“ als Chibi), klare Silhouetten, ausdrucksstarke Gesichter, freundliche Augen. |
| Altersfreigabe | ab 12: keine Verletzungen, kein Blut, Gegner eher unheimlich als grausam. |

## 2 · Verbote (gelten für jedes Asset)

1. **Kein Kopieren** von Stil, Figuren, Kreaturen, Orten, Logos oder Kompositionen bestehender
   Spiele, Filme, Serien oder Künstler. Keine Prompts mit Spiel-, Studio- oder Künstlernamen.
2. **Kein Text im Bild** – keine Buchstaben, Zahlen, Schilder, Runen, die wie Schrift lesbar sind.
   Alle Texte kommen aus der UI.
3. **Keine Logos, Wasserzeichen, Signaturen**, keine Markenprodukte.
4. Keine realen Personen oder deren Abbildungen.
5. Keine Rahmen, Kartenränder oder UI-Elemente im Bild (macht der Code).
6. Keine sexualisierte Darstellung, keine Gewaltdetails.

## 3 · Wiederverwendbarer Stil-Prompt

Der Prompt besteht aus einem festen **Stilblock** und einem **Motivblock**. Der Stilblock wird
unverändert verwendet; nur der Motivblock ändert sich. (Englisch, da Bildgeneratoren damit
verlässlicher arbeiten.)

```
STIL:
Painterly digital fantasy illustration, soft visible brushwork, warm storybook atmosphere,
night scene. Palette: deep midnight blue (#0B1020), royal violet (#33245E), glowing arcane violet
(#8056CC), burnished gold accents (#DDB66B), warm candlelight (#FFF1CF). Two-source lighting:
cool violet-blue moonlight from above, warm golden window/candle light within the scene.
Soft rim light, gentle vignette, floating light motes, light mist. Detailed focal area,
calm edges with room for interface. Original design.

VERBOTE:
No text, no letters, no numbers, no writing, no logo, no watermark, no signature, no frame,
no border, no UI. Not in the style of any existing game, film or artist. No gore, no blood.

MOTIV:
<Motiv, Blickwinkel, Format, Schulfarbe als Akzent>
```

**Formate:** Hintergründe 16:9 (Hauptmotiv mittig-oben, untere 30 % ruhig für Menü),
Porträts 1:1 (Brustbild, Blick leicht seitlich, dunkler Hintergrund), Kartenillustrationen
annähernd 1:1 (Motiv zentriert, wird oben in der Karte beschnitten).

**Kuratierung:** pro Motiv mehrere Varianten erzeugen, auswählen nach Palettentreue, Silhouette,
Abwesenheit von Text-Artefakten und „KI-Look“ (verschmolzene Finger, unsinnige Architektur).
Danach farblich auf die Palette nachkorrigieren.

## 3a · Kampf-Stilregeln (ab M3-C, Gate-Set Task 14)

Gelten zusätzlich zu §1–3 für alles, was in der Kampfarena erscheint (Arena, Gegner, Beschwörungen,
Kartenillustrationen, Effekte). Wortlaut der verwendeten Prompts: `docs/ASSET_LICENSES.md`,
Abschnitt „Kampf-Gate-Assets“.

| Regel | Vorgabe |
|---|---|
| Licht | **Eine Hauptquelle von oben links** (Mond/Magielicht), dazu weiches Randlicht. Alle Figuren und Arenen gleich beleuchtet, damit Teile verschiedener Bilder zusammenpassen. Im Prompt: „Light from the upper left, soft rim light“. |
| Palette | Stilbibel §1 (Nachtblau, Königsviolett, Arkanviolett, Gold, Kerzenlicht); Schulfarbe nur als Akzent der Figur bzw. des Effekts (Inferno orange/gold, Frost eisblau/blassblau). |
| Konturen | Gemalte, weiche Konturen („painted outlines, not hard vector lines“); klare, lesbare Silhouette auch bei 120 px Figurenhöhe. |
| Kein Text | Keine Buchstaben, Zahlen, Schrift, keine schriftähnlichen Runen, keine Logos/Signaturen (§2). Runenkreise zeichnet der Code. |
| Figuren | Einzeln, ganzer Körper, Seitenansicht, mittig mit Rand, auf flachem `#FF00FF`-Magenta ohne Bodenschatten. **Gegner blicken nach links** (zur Spielfigur), **Beschwörungen des Spielers nach rechts**. Gliedmaßen, Kopf, Flügel, Schweif deutlich voneinander getrennt („clearly separated parts“), damit die Pipeline sie in 4–6 Rig-Teile zerlegen kann. Altersfreigabe ab 12: unheimlich statt grausam. |
| Arena | Zwei Ebenen 16:9: **Hintergrund** (Architektur hinten, vorne ein ruhiger, schlichter Steinboden ohne Kreise – den Kampfkreis zeichnet der Code; unteres Drittel ruhig und dunkel für die Kartenhand) und **Vordergrund** (Rahmung nur am linken/rechten Rand, Mitte Magenta), deckungsgleich skaliert. |
| Kartenillustration | Quadratisch, Motiv zentriert; die Karte zeigt einen Ausschnitt ≈ 1,44 : 1 (oben/unten beschnitten). Kein Rahmen im Bild (Rahmen, Kosten, Werte macht der Code). |
| Effekte | Ein Element, mittig, auf reinem Schwarz `#000000`, leuchtend; die Pipeline rechnet Schwarz in Transparenz um (für ADD- und NORMAL-Mischung). Gekürzter Stilblock mit Akzentfarben der Schule. |
| Auflösung | Hintergrund ≤ 1920 px breit; Figurenteile ≈ Bildschirmgröße bei 1920×1080 × 2 (Feuergeist und Serien-Gegner 4 px, Feuerwyrm 6 px je Rig-Einheit; Serien-Gegner auf ≈ 100 Rig-Einheiten Höhe normiert, Größe im Kampf über `scale`); Karten 512²; Effekte ≤ 512 px. Budget je Kampf (Ruling 16, ab Task 21): was ein Kampf lädt – Arena-Ebenen, die möglichen Gegner dieser Arena, die Beschwörungen der Schule der eigenen Figur und die Effekte – ≤ 2,5 MB (Stand Task 22, alle acht Schulen geprüft: höchstens 0,65 MiB, Innenhof mit Feuerwyrm; Himmlisch mit Phönix und Lichtfeder 0,60 MiB); alle Kampfgrafiken zusammen ≤ 6 MB (Stand Task 22: 2,67 MiB). Geladen wird je Kampf, nicht alles vorab: `BattleScene` übergibt `loadBattleAssets` nur Arena, Gegner des Kampfes, `summonsForSchool(Schule)` und `fxForSchool(Schule)` (Effekte, die nur ein Signaturzauber braucht: Lichtfeder für Himmlisch, Sternenfragment für Astral); geprüft in `client/src/battle/battleArt.test.ts`. Beschwörungsteile 5 px je Rig-Einheit (Frosttitan, Wächter, Schattenhand, Sonnenphönix, Uhr). Frei drehende Teile (Uhrzeiger) bekommen keine Naht; die Fläche darunter füllt die Pipeline aus den eigenen Pixeln des tragenden Teils (`fill`). |

## 4 · Hybrid-Pipeline (Plan §13)

KI-Bilder dort, wo sie stark sind; eigene Code-/Vektorkunst dort, wo Konsistenz über viele Frames
oder exakte Wiederholbarkeit nötig ist.

| Asset-Typ | Methode |
|---|---|
| Titel-Hintergrund, Ladebild-Illustrationen, Weltpanoramen | KI (Figma), Ebenen getrennt für Parallaxe, farblich auf Palette nachkorrigiert |
| NPC-Porträts, Lehrer, Bosse (Dialogbilder) | KI mit festem Stil-Prompt + Referenz-Seed, kuratiert |
| Zauberkarten-Illustrationen (48 Alpha) | KI; Kartenrahmen, Seltenheit, Kosten im Code (SVG/CSS) |
| Schulsymbole, Rangabzeichen, Icons | Eigene Vektorgrafik (SVG), ein konsistenter Icon-Stil; KI höchstens als Skizze |
| Isometrische Tiles & Props | KI-Einzelprops + eigene Vektor-Tiles im 2:1-Raster; Packer erzeugt Atlanten |
| Spielfiguren (Paperdoll, 8 Richtungen, Laufzyklus) | Eigene geschichtete Vektor-Paperdoll – KI liefert keine konsistenten Sprite-Sheets |
| Zaubereffekte | Phaser-Partikel, Shader, prozedurale Runen + KI-Einzelbilder als Erscheinungen |
| Musik/SFX | CC0/CC-BY (geprüft, dokumentiert) + prozedurale Synthese; keine KI-Musik ohne klare Lizenz |
| Schriften | OFL-Fonts, selbst gehostet |

Heute umgesetzt ist davon: KI für Titel, Ladebilder, ein Porträt und eine Kartenillustration;
eigene SVGs für Schulsiegel, Rangabzeichen, Rahmenecken und die Paperdoll; Musik und Klänge
prozedural über WebAudio (`client/src/audio/engine.ts`). Seit M3-C Task 19 (26.12.2026) haben alle
24 Zauberkarten eine gemalte Illustration (`client/public/battle/cards/`, Übersicht `client/cards.html`, nur Dev).
Seit M3-C Task 20 sind alle acht Gegner außer dem Boss (Puppe, Besen, Feuergeist, Bücherwurm,
Schattengeist, Frostling, Kristallwächter, Runengolem) und der Arkane Kristall gemalte, in 4–6 Teile zerlegte Figuren
mit acht Animationen (`client/public/battle/enemies/`, Übersicht `client/enemies.html`, nur Dev).

**Stand Paketabschluss M3-C (27.12.2026):** Im Kampf ist alles Bildmaterial gemalt (Figma `generate_image`, Stil
„Arkane Buchmalerei“ nach §3a, je Bild in der Regel ein Versuch, Herkunft und Prompt in `ASSET_LICENSES.md`): vier
Arenen (Trainingsarena, Bibliothek der Geheimnisse, Verzauberter Innenhof, Stilles Archiv, je Hinter- und Vordergrund),
24 Kartenillustrationen, acht Gegner, der Arkane Kristall, der Boss „The Forgotten Guardian“ (Task 24), sechs
Beschwörungen der Signaturzauber (Feuerwyrm, Frosttitan, Wächter des Weltenbaums, Schattenhand, Sonnenphönix, riesige
Uhr) und fünf Effekttexturen. Farbsäume werden nach der Gate-Entscheidung über eine Farbkorrektur in der Pipeline
(`unmixPink` in `tools/assets/battle/battle.config.json`) behoben, nicht durch Neuerzeugung; die Serienassets nutzen
sie, die **Gate-Assets selbst wurden nach dem Gate nicht neu verarbeitet** – rosa Lichthof am Laternenglas und
lachsrosa Flügelspitzen des Wyrms sind weiter offen (KNOWN_ISSUES Nr. 84/88). Effekte, Kampfkreise, Runen,
Boss-Inszenierung und Ersatzgrafik zeichnet der Code. Kampfklänge: ForgeGUI-Dateien (Schulklänge, Wildfeuer, Kampf-,
Sieg-, Niederlagen- und Tutorialmusik, Boss-Musik als Entwurf) plus prozedurale WebAudio-Klänge für alles andere;
ForgeGUI Teil 2 ist nicht freigegeben. Offene Stilpunkte: Spielfigur (Paperdoll, §6.2) wirkt neben den gemalten
Figuren fremd; Restfarbstiche einzelner Beschwörungen (KNOWN_ISSUES Nr. 88, 92, 93).

## 5 · Asset-Verarbeitung

**Implementiert:** `tools/assets/build-art.php` (PHP + GD).

```bash
php tools/assets/build-art.php
```

- Liest alle PNG aus `assets-src/ai/` (kuratierte Quellbilder, im Repo).
- Schreibt WebP (Qualität 80) nach `client/public/art/` als `<name>-<breite>.webp`.
- Breiten nach Präfix: `title-` und `loading-` → 1600/960 · `portrait-` → 512/256 ·
  `card-` → 512/256 · sonst 1024. Bikubische Skalierung, Seitenverhältnis bleibt erhalten.
- Gibt die Dateigröße je Variante aus.

**Namenskonvention:** `<typ>-<motiv>.png` in Kleinbuchstaben mit Bindestrich, z. B.
`portrait-ignara-vesk.png`, `card-frost-eiswall.png`.

**Kampfgrafiken (ab M3-C Task 14):** `node tools/assets/battle/build-battle-assets.mjs [--raw=<ordner>]
[--preview=<ordner>]` – Hintergrund/Vordergrund, Freistellen und Zerlegen der Figuren in Rig-Teile,
Karten und Effekte nach `client/public/battle/` (+ `manifest.json`), Teilegeometrie nach
`client/src/battle/battleArt.json`; Parameter in `tools/assets/battle/battle.config.json`,
`--preview` schreibt Kontaktbögen (zusammengesetzt, mit gedrehten Gelenken, Teile einzeln auf hellem
und dunklem Grund). An Nähten (sich berührende Teile, `seams` in `battleArt.json`) darf keine Animation
mehr als ≈ 15° Relativdrehung erzeugen (`SEAM_ROT_LIMIT`, geprüft in `battleArt.test.ts`). Freistell-Werkzeuge teilt sie mit der Welt-Pipeline (`tools/assets/lib/keying.mjs`).
Ab Teil D (Task 18) liest sie Einträge mit `"raw": "series"` aus `.superpowers/series-assets/raw/` und kennt für
Vordergründe zusätzlich `protect` (Polygone, in denen magentanahe Motivteile nur bei fast reiner Schlüsselfarbe
ausgestanzt werden), `warmHalo` (warmen Lichtschein auf Magenta über den Grünkanal entmischen statt rosa Saum),
`unmixPink` als Polygonliste (Rosa-Entmischung nur dort), `haloTint` (weißlichen Kerzenschein nach dem Entmischen in Kerzenfarbe tönen), `openKey` (Polygone, in denen eingeschlossene Magentataschen
weich ausgestanzt werden, plus stark magentastichige Pixel) und `bleed` (Farbe in die transparente Fläche ausdehnen,
gegen Säume durch die halb aufgelöste WebP-Farbe; schwache und grünstichige Kantenpixel nehmen die Farbe des
deckendsten Nachbarn).

**Geplant (noch nicht implementiert):** AVIF-Varianten, Hash-Dateinamen, Atlas-Packing für Tiles
und Props, Asset-Manifest für Lazy Loading je Gebiet, automatische Herkunftseinträge.

## 6 · Bestand

### 6.1 KI-Illustrationen (vorhanden, `assets-src/ai/`)

| Datei | Motiv | Verwendung |
|---|---|---|
| `title-academy-night.png` | Akademie bei Nacht mit Mond, Kristallturm, Portal | Titelbildschirm (mit CSS-Animationen: Kamerafahrt, Wolken, Fensterflackern, Kreaturen-Silhouetten, Nebel) |
| `loading-library.png` | Bibliothek mit schwebenden Büchern | Ladebildschirm |
| `loading-forbidden-garden.png` | Verbotener Garten mit Nebel und Glühpflanzen | Ladebildschirm |
| `portrait-vaelorian.png` | Erzmagister Vaelorian | Prolog-Dialog, Designseite |
| `card-inferno-hoellenwyrm.png` | Feuerwyrm (Inferno) | Beispiel-Zauberkarte auf der Designseite (kein Spielinhalt) |

Je Datei existieren zwei WebP-Varianten in `client/public/art/`. Herkunft: KI-gestützt erzeugt
(Figma AI), kuratiert – Nachweise gehören in `docs/ASSET_LICENSES.md`. Hinweis: Der
urheberrechtliche Schutz KI-generierter Bilder ist unsicher; Assets erhalten eine eigene Lizenz,
nicht GPL.

### 6.2 Eigene Vektorkunst (vorhanden)

- Rahmenecken (`Frame`), Schulglyphen und Rangglyphen (`client/src/ui/glyphs.tsx`, 24er-Raster,
  gefüllte Formen mit Gravurlinie), Umschlag und Wachssiegel im Prolog.
- **Paperdoll** (`client/src/ui/Paperdoll.tsx`): geschichtete SVG-Figur (Koordinatensystem 200×300)
  mit getrennt einfärbbaren Ebenen für Körperbau, Haut, Gesichtsform, Augen und Augenfarbe, Frisur
  und Haarfarbe, Kleidung und Robenfarbe; Schulfarbe am Zauberstabglühen; dezente Atem-, Glüh- und
  Partikelanimation (bei reduzierter Bewegung aus). Nur **Frontalansicht**.

**Ehrliche Einordnung:** Die Paperdoll ist derzeit einfach und wirkt durch den großen Kopf eher
**chibi-artig**. Das passt nicht vollständig zur Stilbibel (§1: „Bilderbuch-heroisch“). Geplant ist
ein **hochwertigerer Figurenstil**: realistischere Proportionen (ca. 1:6), gemalte Schattierung
per Verlaufsebenen, detailliertere Roben mit Faltenwurf, Ausrüstungsebenen (Hut, Stab, Umhang) und
die acht Blickrichtungen mit Laufzyklus für die isometrische Welt (M2/M4). Die Ebenenstruktur bleibt
erhalten, damit gespeicherte Aussehensdaten (`appearance`-JSON) gültig bleiben.

### 6.3 Geplant

| Paket | Umfang | Meilenstein |
|---|---|---|
| Lehrerporträts | 8 + Liora, Cassian, Wenna Quill | M2–M4 |
| Weltpanoramen / Ladebilder | alle 9 Gebiete von Arcantis | M2/M5 |
| Isometrische Tiles & Props | Akademie, Garten, Katakomben | M2 |
| Kartenillustrationen | 24 (M3, geliefert), 48 (M4) | M3/M4 |
| Gegner- und Bossbilder | 8 Kampfgegner, Arkaner Kristall und Boss „The Forgotten Guardian“ (M3-C, geliefert), 25 Gegner, 6 Bosse | M3-C/M5 |
| Zaubereffekte | Partikel/Shader je Schule | M3/M4 |

Vor jedem größeren Paket: Test-Batch (z. B. 3 Porträts + 3 Kartenbilder) zur Prüfung von Qualität
und Konsistenz; fällt er schwach aus, wird die Methode neu entschieden.

## 7 · Abnahme-Checkliste je Bild

- [ ] Palette eingehalten, Schulfarbe nur als Akzent
- [ ] kein lesbarer Text, kein Logo, keine Signatur
- [ ] keine Ähnlichkeit zu bekannten Figuren/Orten/Spielen
- [ ] keine Anatomie- oder Architekturfehler im Fokusbereich
- [ ] ruhige Zone für UI vorhanden (bei Hintergründen)
- [ ] Herkunftseintrag in `docs/ASSET_LICENSES.md` (Tool, Prompt, Datum, Nachbearbeitung)
- [ ] `php tools/assets/build-art.php` ausgeführt, WebP-Größen geprüft
