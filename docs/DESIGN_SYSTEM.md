# ARCANTIS – Designsystem „Arkane Buchmalerei“

> Status: Entwurf (Konzept) – Stand M1. Nichts hiervon ist über M1 hinaus implementiert, sofern nicht ausdrücklich vermerkt.

Dieses Dokument beschreibt das **tatsächlich implementierte** Designsystem (Tokens, Komponenten,
Barrierefreiheit) und kennzeichnet geplante Bausteine gesondert.
Quellen: `client/src/styles/tokens.css`, `client/src/styles/base.css`, `client/src/ui/components.tsx`,
`client/src/ui/ui.css`, `client/src/ui/Modal.tsx`, `client/src/ui/glyphs.tsx`,
`client/src/ui/Paperdoll.tsx`, `shared/data/*.json`, `shared/src/data.ts`.

---

## 1 · Leitbild

Illuminierte Grimoire-Seiten bei Nacht: tiefblaue Nacht, violette Magie, gepunzte Goldränder,
warmes Kerzenlicht. Tiefe entsteht über Lichtkanten, Vignetten und Leuchten – **nicht** über
weiche, abgerundete Karten oder Glassmorphism. Rahmen sind „gefasst“ (Radius 2 px), Ecken tragen
Goldfiligran.

**Vermeiden:** generische abgerundete Material-/Bootstrap-Karten, Glas-Unschärfe als Stilmittel,
Neonverläufe ohne Bezug zur Palette, Emojis als Icons, Fremdmarken-Anmutung.

## 2 · Farb-Tokens (`tokens.css`)

### 2.1 Kernpalette (verbindlich)

| Token | Hex | Verwendung |
|---|---|---|
| `--c-abyss` | `#0B1020` | Seitengrund, tiefste Nacht |
| `--c-royal` | `#33245E` | königliches Violett, Plaketten |
| `--c-violet` | `#8056CC` | Magie, Energie-Edelsteine, Auswahl |
| `--c-gold` | `#DDB66B` | Rahmen, Ornamente, Primärakzent |
| `--c-light` | `#FFF1CF` | Kerzenlicht, Überschriften, Text auf Akzentflächen |
| `--c-cyan` | `#59CBE8` | Mana, Fokusring |
| `--c-crimson` | `#B63754` | Schaden, Lebenspunkte, Fehler |
| `--c-emerald` | `#3BAA82` | Heilung, Erfolg |

### 2.2 Abgeleitete Flächen und Text

| Token | Wert | Verwendung |
|---|---|---|
| `--c-night-1` | `#0E1428` | Panelgrund |
| `--c-night-2` | `#151D38` | erhöhte Fläche |
| `--c-night-3` | `#1D2647` | Eingabefeld |
| `--c-ink` | `#E9E2D0` | Fließtext auf Nacht |
| `--c-ink-dim` | `#A9A4B8` | sekundärer Text |
| `--c-ink-faint` | `#6F6C85` | Hinweise, deaktiviert |
| `--c-gold-deep` | `#A9823F` | innere Rahmenlinie, XP-Schatten |
| `--c-gold-bright` | `#F3D891` | Glanzpunkte, Sprechername |
| `--c-line` | `rgba(221,182,107,.55)` | Rahmenlinie |
| `--c-line-faint` | `rgba(221,182,107,.22)` | dezente Rahmenlinie |

Pergament-Variante (`.frame--parchment`): Verlauf `#F6E7C5 → #E4CD9C → #C9AB73`, Text `#3A2A17`.

### 2.3 Schulfarben (`schools.json`)

| Schule | Farbe A | Farbe B |
|---|---|---|
| Inferno | `#F2762E` | `#B8282B` |
| Frost | `#9FDDF5` | `#C9D3DE` |
| Tempest | `#8A5CF5` | `#3FA8FF` |
| Nature | `#3BAA82` | `#9BD66A` |
| Umbra | `#A57BDB` | `#2A1840` |
| Celestial | `#F3D27A` | `#FFF8E6` |
| Astral | `#D44FC8` | `#3D5BD9` |
| Chronos | `#3CC7B8` | `#B07A3E` |

Schulfarben werden als CSS-Variablen `--school-a`/`--school-b` gesetzt (Zauberkarte, Editor).

## 3 · Typografie

Selbst gehostet über **@fontsource** (in `base.css` importiert), alle unter SIL Open Font License:

| Token | Familie | Schnitte | Verwendung |
|---|---|---|---|
| `--f-logo` | Cinzel Decorative | 700 | Logo, Kapiteltitel |
| `--f-display` | Cinzel | 500, 700 | Überschriften h1–h3, Buttons, Plaketten, Rangnamen |
| `--f-body` | Alegreya Sans | 400, 500, 700 | Fließtext, Formulare, Dialoge |

Fallbacks: Georgia/serif bzw. Segoe UI/system-ui. Zahlen in Balken nutzen
`font-variant-numeric: tabular-nums`; Zahlenformat `de-DE`.

**Größenskala:** `--t-xs` 0.78rem · `--t-sm` 0.88rem · `--t-md` 1rem · `--t-lg` 1.2rem ·
`--t-xl` 1.5rem · `--t-2xl` 2rem · `--t-3xl` 2.8rem. Eingabefelder sind fest 1rem (verhindert
iOS-Zoom). Überschriften: Laufweite 0.04em, Buttons 0.06em.

## 4 · Raster, Form, Licht, Bewegung

| Gruppe | Tokens |
|---|---|
| Abstände | `--s-1` 4px · `--s-2` 8px · `--s-3` 12px · `--s-4` 16px · `--s-5` 24px · `--s-6` 32px · `--s-7` 48px |
| Radius | `--r-tight` 2px („Rahmen sind gefasst, nicht weich“) |
| Tippfläche | `--touch` 44px |
| Licht | `--glow-gold`, `--glow-violet` (24px, violett 45 %), `--shadow-deep` (0 18px 40px) |
| Bewegung | `--m-fast` 140ms · `--m-med` 260ms · `--m-slow` 600ms · `--ease-out` cubic-bezier(0.2, 0.8, 0.2, 1) |
| Safe Area | `--safe-t/-r/-b/-l` = `env(safe-area-inset-*)` |

Bei reduzierter Bewegung werden `--m-*` auf 0ms gesetzt (siehe §8).

## 5 · Komponenten (implementiert)

Alle in `client/src/ui/`. Props in TypeScript-Notation.

| Komponente | Props | Beschreibung |
|---|---|---|
| `Frame` | `title?`, `children`, `variant?: 'window' \| 'panel' \| 'parchment'` (Standard window), `className?`, `as?: 'section' \| 'div' \| 'aside' \| 'form'`, `labelledBy?` | Ornamentrahmen mit vier SVG-Goldecken; `title` erscheint als sechseckige Plakette und benennt die Region per `aria-labelledby`. |
| `Button` | alle `<button>`-Attribute + `variant?: 'primary' \| 'secondary' \| 'danger' \| 'ghost'`, `size?: 'sm' \| 'md' \| 'lg'`, `busy?` | Spitz zulaufende Goldfassung (clip-path); `busy` setzt `aria-busy` und deaktiviert. Höhen: sm 36px, md 44px, lg 54px. |
| `Field` | alle `<input>`-Attribute + `label`, `error?`, `hint?` | Beschriftetes Eingabefeld; Fehler mit `role="alert"`, `aria-invalid`, `aria-describedby`. |
| `RankBadge` | `rank: string`, `showName?` (true), `size?: 'sm' \| 'md' \| 'lg'` | Rangabzeichen mit Glyphe und Rangfarben; ohne Namen bleibt er für Screenreader lesbar. |
| `SchoolSigil` | `school: SchoolKey`, `size?` (48), `active?` | Rundes Schulsiegel (SVG, Radialverlauf in Schulfarbe, Goldring, Glyphe); `role="img"` mit Label. |
| `ResourceBar` | `kind: 'health' \| 'mana' \| 'xp'`, `value`, `max`, `label` | Segmentierter Balken (`role="meter"`), Crimson/Cyan/Gold. |
| `EnergyGems` | `value`, `max?` (10) | Reihe rautenförmiger Edelsteine für Arkane Energie (`role="meter"`). |
| `InventorySlot` | `rarity?: Rarity`, `children?`, `label`, `count?` | 56×56-Platz mit Seltenheitsglühen; Transzendent mit Farbwechsel-Animation. |
| `SpellCard` | `name`, `school`, `art?`, `energy`, `mana`, `kind`, `text`, `rarity?` ('rare'), `accuracy` | Zauberkarte 188px, 5:7, Schulrahmen, Energie-Raute oben links, Mana-Kreis oben rechts, Seltenheitsraute unten. |
| `NpcDialog` | `speaker`, `title?`, `portrait`, `text`, `choices: {label, onSelect}[]`, `reducedMotion?` | Porträt + Panel mit Schreibmaschinentext (Tippen überspringt), Antworten nach Ende; `aria-live="polite"`. |
| `useTypewriter` | `(text, speedMs = 22, enabled = true)` → `[shown, done, skip]` | Hook für die Schreibanimation. |
| `Tooltip` | `label`, `children` | Tooltip per CSS bei Hover **und** `:focus-visible` (fokussierbar). |
| `Modal` | `title`, `onClose`, `children`, `wide?`, `className?` | Modales Fenster: Fokus auf erstes Element, Fokusfalle mit Tab, Escape schließt, Fokus kehrt zurück, `aria-modal`. |
| `Paperdoll` | `appearance`, `school` (u. a.) | Geschichtete Vektorfigur (200×300) für den Charakter-Editor, siehe ART_DIRECTION.md §6. |
| `rarityColor()` | `(r: Rarity) → string` | Hilfsfunktion für Seltenheitsfarben. |

### 5.1 Geplant (noch nicht implementiert)
Aus dem Plan §3, noch offen: ItemCompare, QuestTracker, RadialMenu/ContextMenu, ShopPanel,
ProfileCard, ChatPanel, RewardBurst, HP/Mana/Energie als **Orbs** im Kampf-HUD, echte
9-Slice-Rahmen in drei Gewichten (Fenster/Panel/Inline). Der heutige `Frame` erzeugt die Rahmen
per CSS + SVG-Ecken, nicht per 9-Slice; die dritte Variante ist „Pergament“ statt „Inline“.

## 6 · Ränge (`ranks.json`)

| ID | Rang | Primär | Sekundär | Glyphe | Staff |
|---|---|---|---|---|---|
| 1 | Game Master | `#E6BF63` | `#A96C23` | `crown` – arkane goldene Krone | ja |
| 2 | Game Assistent | `#C393F4` | `#6944B6` | `wand` – Sternenstab | ja |
| 3 | Helper | `#6BD6B1` | `#258D78` | `shield` – Schutzschild mit Stern | ja |
| 4 | BETA TESTER | `#F4A866` | `#BD5E32` | `crystal` – arkaner Kristall | nein |
| 5 | Premium | `#70C9FF` | `#3566C2` | `sapphire` – Saphir | nein |
| 6 | Spieler | `#D5D9E3` | `#737B93` | `hat` – Magierhut | nein |

Glyphen: eigene SVGs im 24er-Raster, gefüllte Formen mit Gravurlinien in der Sekundärfarbe
(`--glyph-accent`). Game Master erhält zusätzlich ein goldenes Leuchten. Schreibweise der Rangnamen
ist verbindlich (inkl. „Game Assistent“ und „BETA TESTER“).

## 7 · Seltenheitsstufen (`RARITIES` in `shared/src/data.ts`)

| Stufe | Schlüssel | Farbe |
|---|---|---|
| Gewöhnlich | `common` | `#9AA0AE` |
| Ungewöhnlich | `uncommon` | `#4FBF6A` |
| Selten | `rare` | `#4A8EE8` |
| Episch | `epic` | `#A260E8` |
| Legendär | `legendary` | `#E6BF63` |
| Mythisch | `mythic` | `#E0475E` |
| Arkan | `arcane` | `#3CD6CF` |
| Antik | `ancient` | `#B98546` |
| Transzendent | `transcendent` | iridisierend (animierter Wechsel Rosa `#FF8AD8` → Cyan `#7FE7FF` → Gelb `#FFF2A0`, 6 s) |

Farbe allein trägt keine Information: Seltenheit wird künftig zusätzlich im Tooltip als Text
genannt (SpellCard nutzt bereits `title` mit dem Namen der Stufe).

## 8 · Barrierefreiheit

- **Fokus:** globaler `:focus-visible`-Ring 2px Cyan mit 2px Abstand; Eingabefelder zusätzlich
  Cyan-Schein. Tooltips öffnen auch per Tastaturfokus.
- **Tippflächen:** mindestens 44px (`--touch`) für Buttons md/lg, Eingabefelder, Dialogantworten.
  Ausnahme: `Button size="sm"` hat 36px – nur für sekundäre Aktionen auf Desktop-Flächen verwenden.
- **Reduzierte Bewegung:** Die Einstellung übernimmt beim ersten Start `prefers-reduced-motion`
  und ist im Menü umschaltbar (`data-reduced-motion` am `<html>`). Wirkung: Bewegungstokens 0ms,
  Titelszene/Wolken/Kreaturen/Nebel/Logo/Umschlag/Paperdoll statisch, Schreibmaschinentext sofort
  vollständig, Partikelbudget 0. **Bekannte Lücken:** die Transzendent-Animation im
  `InventorySlot`, der Textcursor im Dialog und der Button-Puls sind noch nicht an die Einstellung
  gekoppelt.
- **Semantik:** Rahmen mit Titeln sind benannte Regionen; Balken sind `role="meter"`; Siegel
  `role="img"` mit Label; dekorative SVGs `aria-hidden`.
- **Kontrast:** Fließtext `#E9E2D0` auf `#0B1020`/`#0E1428` liegt deutlich über WCAG AA;
  `--c-ink-faint` nur für nicht essenzielle Hinweise.
- **Sprache:** `lang="de"`; Texte vollständig deutsch, i18n für Englisch vorbereitet (noch leer).

## 9 · Design-Showcase (nur Entwicklung)

`client/design.html` (Einstieg `client/src/design/main.tsx`, `DesignPage.tsx`) zeigt alle
Komponenten auf einer Seite: Farbpalette, Typografie, Schaltflächen, Eingaben, öffentliche Ränge,
die acht Orden, Charakter-Paperdoll, Zauberkarten, Werte & Inventar, Dialog. `noindex`; nicht Teil
des Produktions-Einstiegs. Die Zauberkarten dort sind **Beispieldaten**, keine Spielinhalte.

## 10 · Geprüfte Viewports

Screenshots per Playwright (Ordner `screenshots/`) auf:

| Viewport | Gerät (Emulation) |
|---|---|
| 667×375 | iPhone SE quer |
| 844×390 | modernes Smartphone quer |
| 1180×820 | iPad quer |
| 1920×1080 | Desktop |

Geprüft wurden Anmeldung, Charakter-Editor (Aussehen, Schule, Name, Abschluss), Auswahl, Löschen
und Prolog-Bildschirme – nicht jeder Bildschirm auf jedem Viewport (z. B. Brief/Dialog bisher nur
844×390). Es handelt sich um **Geräteemulation**, nicht um Tests auf echten iOS-/Android-Geräten.
Im Hochformat zeigt der Client einen Drehhinweis.

## 11 · Regeln für neue Komponenten

1. Nur Tokens verwenden – keine neuen Hex-Werte ohne Eintrag in `tokens.css`.
2. Radius maximal `--r-tight` (Ausnahme: Rangabzeichen-Pille, Kartenradius 6px).
3. Jede interaktive Fläche ≥ 44px, fokussierbar, mit sichtbarem Fokus.
4. Jede Animation respektiert `data-reduced-motion`.
5. In `DesignPage.tsx` aufnehmen und auf den vier Viewports prüfen.
