# Asset-Lizenzen und Herkunft

> Status: gepflegt – Stand M1. Jedes Asset im Repository steht hier mit Herkunft und Lizenz. Neue Assets ohne Eintrag dürfen nicht gemergt werden.

## Grundsätze

- Es werden keine Charaktere, Illustrationen, Texte, Sounds, Zaubersprüche oder Modelle aus bestehenden Spielen übernommen.
- KI-generierte Bilder werden mit Werkzeug, Modell, Datum, Prompt und Nachbearbeitung dokumentiert.
- **Rechtlicher Hinweis:** Ob KI-generierte Bilder urheberrechtlich geschützt sind, ist in vielen Rechtsordnungen ungeklärt. Für einen kommerziellen Release ist eine rechtliche Prüfung nötig. Bis dahin gelten die Bilder als vorläufig.
- **Lizenz des Repositorys:** Der Code steht derzeit unter GPLv3 (siehe `LICENSE`). Für Assets ist eine eigene Lizenz vorgesehen; bis zur Festlegung gilt: alle Rechte beim Projektinhaber, soweit überhaupt Rechte bestehen. GPLv3 ist mit dem Apple App Store schwer vereinbar – die Lizenzfrage muss vor M11 entschieden werden.

## KI-generierte Bilder (Figma, `generate_image`)

| Quelle (`assets-src/ai/`) | Verwendung | Ausgabe (`client/public/art/`, Breiten in px) |
|---|---|---|
| `title-academy-night.png` | Titelbildschirm-Hintergrund | `title-academy-night-*.webp` (1600 / 960) |
| `portrait-vaelorian.png` | Porträt Erzmagister Vaelorian | `portrait-vaelorian-*.webp` (512 / 256) |
| `card-inferno-hoellenwyrm.png` | Kartenillustration „Höllenwyrm“ (Inferno) | `card-inferno-hoellenwyrm-*.webp` (512 / 256) |
| `loading-library.png` | Ladebild Bibliothek, Hintergrund Charakterauswahl/-editor | `loading-library-*.webp` (1600 / 960) |
| `loading-forbidden-garden.png` | Ladebild Verbotener Garten | `loading-forbidden-garden-*.webp` (1600 / 960) |

- **Werkzeug:** Figma MCP `generate_image`, Modell gpt-image-2.5-flare, Datei „ARCANTIS – Asset Test Batch“ (privat, im Figma-Account des Projektinhabers)
- **Datum:** 13.12.2026
- **Nachbearbeitung:** keine Retusche; nur Skalierung und WebP-Konvertierung über `tools/assets/build-art.php` (GD, Qualität 82)

### Prompts (wörtlich)

**title-academy-night** (2048×1152)

```text
Wide cinematic painted fantasy landscape at night, original design: a vast academy of magic built on a cliff above a misty valley, many slender towers with conical slate roofs, warm amber lit windows, a great central tower crowned by a floating violet crystal emitting soft light, arched stone bridges, a glowing circular portal ring in a courtyard, distant mountains, deep midnight blue sky (#0B1020) with violet nebula clouds (#33245E), stars, a large pale moon behind thin clouds, drifting fog in the valley, tiny lanterns. Painterly hand-painted storybook illumination style, rich gouache textures, gold accents, soft rim light, high detail, no text, no characters, no logos, lower third darker and calmer for UI overlay.
```

**portrait-vaelorian** (1024×1024)

```text
Original fantasy character portrait, bust shot, three-quarter view: Archmagister Vaelorian, an elderly wise headmaster of a magic academy, long silver-white beard braided with small gold rings, kind but secretive pale grey eyes, deep midnight-blue high-collared robe embroidered with antique gold runes and constellation patterns, a small floating violet crystal shard orbiting near his shoulder casting violet light on his face, warm candlelight from the left, dark violet-blue background with subtle glowing runes. Painterly hand-painted storybook illumination style, gouache textures, rich gold accents, soft rim light, high detail, centered composition with headroom, no text, no logo.
```

**card-inferno-hoellenwyrm** (1024×1024)

```text
Original fantasy spell illustration for a card game, square: a colossal serpentine fire wyrm made of molten lava and flame rising out of a glowing circular lava portal inscribed with burning geometric runes, wings of flame spread wide, breathing a torrent of fire toward the viewer, embers and sparks everywhere, dark volcanic background, palette orange #F2762E and crimson #B8282B with deep shadows. Painterly hand-painted storybook illumination style, gouache textures, dramatic lighting, dynamic composition, subject centered with margin around edges, no text, no frame, no logo.
```

**loading-library** (2048×1152)

```text
Wide painted fantasy interior, original design: an enormous ancient library inside a magic academy at night, towering curved bookshelves spiraling upward, floating open books drifting through the air with faintly glowing pages, warm amber candle chandeliers, tall gothic windows showing a midnight blue starry sky, violet magical motes, a reading platform with a brass orrery, deep shadows and warm pools of light. Palette midnight blue, royal violet, antique gold, warm candlelight. Painterly hand-painted storybook illumination style, gouache textures, high detail, no people, no text, no logos, lower third darker for UI overlay.
```

**loading-forbidden-garden** (2048×1152)

```text
Wide painted fantasy landscape, original design: a forbidden overgrown garden behind a magic academy at night, crumbling marble archways wrapped in vines, bioluminescent cyan and emerald flowers and mushrooms glowing softly, thick drifting mist, a cracked stone fountain with faintly glowing water, a sealed iron gate with violet rune seals, fireflies, ancient twisted trees, moonlight from above. Palette midnight blue, emerald #3BAA82, arcane cyan #59CBE8, hints of violet and gold. Painterly hand-painted storybook illumination style, gouache textures, mysterious mood, high detail, no people, no text, no logos, lower third darker for UI overlay.
```

## Eigene Grafiken (im Code erstellt)

| Asset | Datei | Lizenz |
|---|---|---|
| Paperdoll-Spielfigur (SVG, alle Ebenen) | `client/src/ui/Paperdoll.tsx` | wie Code |
| Rangsymbole, Schulsiegel (SVG) | `client/src/ui/glyphs.tsx` | wie Code |
| Rahmen, Ecken, Buttons (SVG/CSS) | `client/src/ui/components.tsx`, `ui.css` | wie Code |
| Titel-Kreaturen, Wolken, Partikel | `client/src/app/screens/TitleBackdrop.tsx` | wie Code |
| App-Icon | `client/public/icons/icon.svg` (+ gerenderte PNGs) | wie Code |

## Audio

Musik und Klicklaute werden zur Laufzeit per WebAudio synthetisiert (`client/src/audio/engine.ts`). Es gibt keine Audiodateien im Repository.

## Schriften

| Schrift | Paket | Version | Lizenz |
|---|---|---|---|
| Cinzel | @fontsource/cinzel | 5.3.1 | SIL Open Font License 1.1 |
| Cinzel Decorative | @fontsource/cinzel-decorative | 5.3.1 | SIL Open Font License 1.1 |
| Alegreya Sans | @fontsource/alegreya-sans | 5.3.1 | SIL Open Font License 1.1 |

## Software-Abhängigkeiten (Auszug)

React 19.3 (MIT), Phaser 4.3 (MIT), Zustand 5.1 (MIT), Vite 8.4 (MIT). Entwicklungswerkzeuge (PHPUnit, PHPStan, Playwright, Vitest, ESLint) werden nicht ausgeliefert.
