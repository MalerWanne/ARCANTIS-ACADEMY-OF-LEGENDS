---
name: ui-design-review
description: Prüft Screens und Komponenten von ARCANTIS visuell und funktional gegen das Designkonzept „Arkane Buchmalerei“, Barrierefreiheit und mobile Querformat-Tauglichkeit mittels echter Browser-Screenshots auf vier Viewports. Wird ausgelöst, wenn eine UI-Änderung abgeschlossen ist, ein Screen bewertet werden soll oder vor einem Meilenstein-Abschluss.
---

# UI-Design-Review

## 1. Umgebung starten
```bash
npm run dev:api   # PHP-API auf 127.0.0.1:8080
npm run dev       # Vite auf 127.0.0.1:5173 (proxy /api → 8080)
```
Beide als Hintergrundprozesse starten und nach dem Review wieder beenden.
Design-System-Seite: `http://127.0.0.1:5173/design.html` (Quelle `client/design.html`, `client/src/design/`).

## 2. Screenshots auf allen Prüf-Viewports
`tools/screenshot.mjs` – Signatur: `node tools/screenshot.mjs <url> <datei> [breite] [höhe] [fullPage]`. Das Tool wartet auf `networkidle` + 800 ms und gibt Konsolenfehler aus.
```bash
for vp in 667x375 844x390 1180x820 1920x1080; do
  w=${vp%x*}; h=${vp#*x}
  node tools/screenshot.mjs http://127.0.0.1:5173/ screenshots/review-$vp.png $w $h
done
```
- `screenshots/` ist gitignored – dort ablegen.
- Jeden Screenshot **mit dem Read-Tool öffnen und ansehen**. Ein erzeugtes, aber nicht angesehenes Bild zählt nicht als geprüft.
- Für Zustände hinter Interaktionen (Dialog offen, Fehlermeldung, Charaktereditor) Playwright-MCP-Browser oder einen Playwright-Test nutzen.

## 3. Prüfkriterien Gestaltung
- [ ] Palette über Tokens (`client/src/styles/tokens.css`): Nacht `#0B1020`, Violett `#33245E`/`#8056CC`, Gold `#DDB66B`, Kerzenlicht `#FFF1CF`; Cyan = Mana, Crimson = Schaden, Emerald = Heilung
- [ ] Typografie: Cinzel Decorative/Cinzel nur für Display, Alegreya Sans für Text, tabellarische Ziffern bei Zahlen
- [ ] Rahmen/Filigran konsistent, keine generischen abgerundeten Karten, kein Glassmorphism
- [ ] Klare Hierarchie: ein Primär-Call-to-Action pro Screen
- [ ] Ränge exakt wie in `shared/data/ranks.json` (Name, Farbe, Symbol), nur diese sechs: Game Master, Game Assistent, Helper, BETA TESTER, Premium, Spieler

## 4. Prüfkriterien Bedienbarkeit
- [ ] Touch-Ziele ≥ 44×44 px, Daumenzonen im Querformat sinnvoll
- [ ] Kein Text abgeschnitten/überlappend bei 667×375; Safe-Area-Insets berücksichtigt
- [ ] Kontrast WCAG AA (Text auf Pergament und auf Nacht prüfen)
- [ ] Tastaturbedienung: Tab-Reihenfolge, sichtbarer Fokus, Escape schließt Dialoge, Fokusfalle in `Modal`
- [ ] `prefers-reduced-motion` reduziert Animationen
- [ ] Lade-, Leer- und Fehlerzustände vorhanden und verständlich (Deutsch)
- [ ] Keine Konsolenfehler (Ausgabe des Screenshot-Tools)

## 5. Sicherheitsblick auf die UI
- [ ] Kein `dangerouslySetInnerHTML` mit Nutzerinhalten
- [ ] Ausgeblendete Staff-Schaltflächen sind kein Schutz – Serverprüfung vorhanden?
- [ ] Keine echten Daten/Secrets in Screenshots

## 6. Automatisierte Absicherung
```bash
npm run typecheck && npm run lint && npm test
npm run e2e   # nur wenn Journey/Interaktion betroffen; Projekt phone-landscape-sim = Emulation
```

## 7. Bericht
Format:
1. Gesamturteil (freigegeben / mit Auflagen / überarbeiten).
2. Tabelle: Viewport | Screenshot-Pfad | Befund | Schwere.
3. Konkrete Korrekturen mit Datei (z. B. `client/src/ui/ui.css`) und Vorschlag.
4. Hinweis: „Alle mobilen Ansichten sind Browser-Emulation; nicht auf echten iOS/Android-Geräten geprüft.“
