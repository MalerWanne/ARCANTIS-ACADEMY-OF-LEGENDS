# ART_PROBE_M2 – KI-Probe für isometrische Props (Gate)

Stand: 2026-12-14 · Plan: M2 Quality, Task 1

## Zweck und Ergebnis

Geprüft wird, ob KI-erzeugte Einzelprops brauchbar in die isometrische Welt (Kacheln 64×32, 2:1 dimetrisch) passen.
**Ergebnis: 6 von 6 bestanden (2 davon mit Auflagen). Gate bestanden, weiter mit Task 2.**
Die Bewertung ist eine Sichtprüfung am Raster-Overlay, keine Pixelmessung der Kantenwinkel; Winkelangaben sind Augenmaß.

## Erzeugung

- Werkzeug: Figma MCP `generate_image`, Modell `gpt-image-2.5-flare`, je Prop ein Durchlauf, 1024×1024, Figma-Datei „ARCANTIS – World Props“.
- Datum: 2026-12-14.
- Prompt je Bild = Stilblock aus `docs/ART_DIRECTION.md` §3 (gekürzt: Palette, Zwei-Quellen-Licht, Verbote – ohne Nebel/Vignette/Lichtpartikel-Zeilen, damit das Einzelobjekt freisteht) + Motiv:
  `game prop sprite, isometric 2:1 dimetric, 30° camera, viewed from south-east, single object, plain flat #FF00FF background, no shadow on ground.` + Objektbeschreibung:
  1. Fassade: Eingangshalle der Akademie, hohe Steinfront, Spitzbogenportal, zwei Flankentürme, warme Fenster, Schieferdach
  2. Brunnen: runder Steinbrunnen, gestuftes Becken, leuchtendes arkanviolettes Wasser
  3. Laterne: schlanker Schmiedeeisenpfosten mit Goldzier, Kerzenlicht im Glas
  4. Kristall: großer violetter Kristall schwebt über kleinem Steinsockel, Lichtpartikel
  5. Bücherregal: hohes Holzregal mit Büchern und Schriftrollen, Goldzier, einige Bücher leuchten
  6. Baum: knorriger Einzelbaum, dunkel-türkise Krone, violette Blüten
- Download: die in `generate_image` zurückgegebene PNG-URL (`image.url`) per `curl` nach `tools/assets/raw/probe/` (gitignored). Nachbearbeitung: keine.
- Prüfwerkzeug: `node tools/assets/grid-overlay.mjs <bild>` schreibt `<name>-grid.png` (cyan: 2:1-Rautenraster, Kachel auf Objektbreite/4 skaliert, am Fußpunkt der Bounding-Box verankert; gelb: Bounding-Box).
- Kein Asset aus dieser Probe wird ausgeliefert; Herkunftseinträge in `docs/ASSET_LICENSES.md` folgen mit den tatsächlich übernommenen Props.

## Kriterien

- **Perspektive:** Kanten im 2:1-Winkel (±4°) am Raster.
- **Freistellbarkeit:** einfarbiger Hintergrund, Objektkanten ohne Magenta-Verschmelzung. Hintergrund bei allen sechs ca. (248–253, 1–5, 251–253), also flach mit minimalem Rauschen; per Toleranz-Key sauber trennbar.
- **Stimmigkeit:** gemeinsame Palette, Licht, Pinselduktus.

## Bewertung je Bild

| Prop | Perspektive | Freistellbarkeit | Stimmigkeit | Urteil |
|---|---|---|---|---|
| Fassade | Sockel, Treppe, Dachfirst im 2:1-Raster; die Türme verjüngen sich und der linke wirkt größer als der rechte (leichte Zentralperspektive), Senkrechte kippen minimal | gut (0,5 % Pixel nahe Schlüsselfarbe) | passt | **bestanden, mit Auflage** |
| Brunnen | Beckenellipse ca. 0,44:1 statt 0,5:1, ca. 3° flacher; innerhalb der Toleranz | gut (1,0 %) | passt | **bestanden** |
| Laterne | Sockelkanten sauber im Raster, Ausleger frei | gut (2,5 %, Glühen der Kerze) | passt | **bestanden** |
| Kristall | Sockel exakt im Raster | schwach am Aura-Ring: halbtransparente Magenta-nahe Ringe und Partikel (6,3 % Pixel nahe Schlüsselfarbe) mischen mit dem Hintergrund | passt | **bestanden, mit Auflage** |
| Bücherregal | Regalbretter und Oberkante laufen auf dem Raster | gut (0,4 %) | passt | **bestanden** |
| Baum | organisch, Winkelprüfung nicht aussagekräftig; Standfläche wirkt aus ca. 2:1 | gut (1,2 %) | passt | **bestanden** |

## Auflagen für Task 2 (Pipeline)

1. **Skalierung:** Das Modell füllt jede Leinwand, Größenverhältnisse stimmen nicht. Jedes Prop wird einzeln auf seinen Grundriss in Kacheln skaliert und am Fußpunkt verankert (Brunnen 3×3, Fassade ca. 4×3, Laterne/Regal 1×1 usw.), die Maße stehen im Manifest.
2. **Fassade:** nur als Einzelsprite verwenden, Zentralperspektive nicht korrigierbar; Grundrissmarker (Fußpunkt) von Hand setzen.
3. **Kristall:** Aura-Ringe und Partikel nicht aus dem Bild übernehmen. Nur Kristall und Sockel freistellen, die Aura entsteht als Phaser-Partikel/Glow. Beim Freistellen Magenta-Randsaum entfernen (Despill).
4. **Freistellen allgemein:** Toleranz-Key auf ca. (250, 2, 252), danach Rand-Despill; stichprobenartig auf hellem und dunklem Untergrund prüfen.
5. **Stil:** alle sechs wirken wie aus einer Hand (gemalte Konturen, Gold-/Violett-Palette, warme Innenlichtquellen). Das Modell kennt keine Seed-Referenz; für weitere Props denselben Stilblock unverändert nutzen und jeweils kuratieren.

## Risiken (ehrlich)

- Je Prop ist nur eine Variante erzeugt worden; Streuung zwischen Durchläufen ist ungeprüft.
- Nahtlose Bodenkacheln wurden nicht getestet (nicht Teil dieser Probe), nur Einzelobjekte.
- Der Baum und die Fassade sind nicht kachelbar und brauchen Standflächenfreiraum in den Karten.
- Der urheberrechtliche Schutz KI-generierter Bilder ist unsicher (siehe `docs/ART_DIRECTION.md` §6.1).
