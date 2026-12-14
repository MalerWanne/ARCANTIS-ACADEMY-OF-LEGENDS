# M2 Quality – „The World Comes Alive“ (Design, kurz)

Freigegeben am 14.12.2026. Grundlage: „ARCANTIS – M2 QUALITY DIRECTIVE“.

## Absicht
Der erste Eindruck soll das Spielversprechen einlösen: eine lebendige, entdeckbare Akademie statt einer schlichten Karte mit beweglicher Figur – bevor M3 den Kampf aufsetzt. M0/M1 und die bestehende Serverautorität bleiben erhalten.

## Ziele / Nicht-Ziele / Anti-Ziele
- **Ziele:** hochwertige Iso-Grafik, animierte individualisierte Figuren, Ankunftssequenz, vollständiges HUD mit Minimap, zehn verbundene Gebiete (teils versperrt), acht Lehrer mit Persönlichkeit, lebendige NPCs, Geheimnisse, M3-Schnittstellen, Umgebungsklang, Abnahme nach §11.
- **Nicht-Ziele:** Kampf, Belohnungen, Inventar/Zauberbuch-Funktionen, Mehrspieler.
- **Anti-Ziele:** funktionslose Buttons, Werte ohne Serverquelle, Gold-Vergabewege vor M4, KI-Assets mit falscher Perspektive, fremde Spielassets, „getestet“ ohne Beleg.

## Ansatz (gewählt)
Fünf Abschnitte mit je Tests, Screenshots, Push:
1. **Grafik:** KI-Probe (Figma `generate_image`) für isometrische Gebäude/Props; Übernahme nur bei passender Perspektive, Maßstab, Freistellung. Bei schwacher Probe Rückfrage vor einem Ausweichen. Herkunft je Asset in `ASSET_LICENSES.md`.
2. **Figuren:** geschichtete Paperdoll mit 4 gezeichneten Richtungen (gespiegelt 8), Stand/Lauf/Leerlauf/Interaktion/Erscheinen/Teleport; Editor-Auswahl bleibt sichtbar.
3. **Ankunft + HUD:** überspringbare Kamerasequenz, Vaelorian begrüßt, Flag `arrival_seen`. HUD: Porträt, Level/XP, HP/Mana (Serverformel je Level+Schule), Gold (neue Kontostand-Tabelle, Start 0, keine Vergabewege), Minimap. Nicht vorhandene Menüs erscheinen nicht.
4. **Welt:** neue Gebiete Eingangshalle, Halle der Schulen, Markt, Arena; Garten, Wohnviertel, Katakomben sichtbar versperrt. Lehrer laut Direktive ersetzen die Namen in `shared/data/schools.json`. NPCs mit Wanderbereichen und Blick zum Spieler. Geheimnisse als serverseitige Entdeckungs-Flags (Grundlage für spätere Erfolge).
5. **M3-Vorbereitung + Klang:** Kampfzonen und Gegner-Spawns als Kartendaten, Serverschnittstellen für Kampfzustand ohne Belohnungen; Umgebungsklang je Gebiet; Abnahme.

Verworfen: rein prozedurale Grafik (von der Direktive ausgeschlossen); vollständige Spritesheets per KI (KI liefert keine konsistenten Animationsframes).

## Dem Umsetzenden überlassen
Kartenlayouts, Dialogtexte, genaue HP/Mana-Formel, Animationsdetails, Minimap-Darstellung – im Rahmen von Designsystem und Serverautorität.
