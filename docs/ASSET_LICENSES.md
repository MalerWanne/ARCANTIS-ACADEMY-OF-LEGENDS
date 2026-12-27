# Asset-Lizenzen und Herkunft

> Status: gepflegt – Stand Paketabschluss M3-C (27.12.2026; Kampf-Gate-Assets Task 14, Serienassets Teil D Tasks 18–24, eingebundene ForgeGUI-Klänge Task 11, prozedurale Klänge und Effekte; sonst Stand M2 Quality Task 10). Jedes Asset im Repository steht hier mit Herkunft und Lizenz. Neue Assets ohne Eintrag dürfen nicht gemergt werden.
>
> **Übersicht M3-C (Kampf):** 55 Figma-`generate_image`-Aufrufe, alle vom Controller der Paketausführung: Gate-Set 11 (Task 14), Arenen 6 (Task 18), Kartenillustrationen 22 (Task 19, davon „Auge des Sturms“ zweimal), Gegner und Arkaner Kristall 8 (Task 20), Beschwörungen und Effekte 7 (Tasks 21/22), Boss 1 (Task 24). Ausgeliefert unter `client/public/battle/` (Arenen `<arena>/`, `cards/`, `enemies/<schlüssel>/`, `summons/<schlüssel>/`, `fx/`, `manifest.json`); die Rohbilder liegen gitignored unter `.superpowers/`. Klang: 23 ForgeGUI-Klänge aus bereits erzeugten Aufträgen (keine neue Generierung in M3-C, Ruling 14: ForgeGUI Teil 2 nicht freigegeben), alle übrigen Kampfklänge prozedural über WebAudio (`client/src/audio/cues.ts`). Boss-Musik = vorhandener Entwurf `music/boss-draft` mit prozeduralem Rückfall (Ruling 19). **Im Repository stehen keine Figma- oder ForgeGUI-Speicher-URLs** (geprüft 27.12.2026 mit `git grep` nach Figma-, ForgeGUI- und Speicher-Domains; einziger Treffer ist der Verweis auf die öffentliche ForgeGUI-Tarif- und AGB-Seite im Spec `2026-12-16-m3-first-duel-design.md`, keine Datei-URL).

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
- **Nachbearbeitung:** keine Retusche; nur Skalierung und WebP-Konvertierung über `tools/assets/build-art.php` (GD, Qualität 80)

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

## Lehrer-Porträts (Figma, `generate_image`) – M2 Quality, Task 10

Porträts der acht Lehrkräfte für das Gesprächsfenster (Feld `portrait` in `content/npcs.json`).

- **Werkzeug:** Figma MCP `generate_image`, Modell gpt-image-2.5-flare, 1024×1024, Datei „ARCANTIS – Lehrer-Porträts“ (privat, im Figma-Account des Projektinhabers)
- **Datum:** 14.12.2026
- **Rohbilder:** `tools/assets/raw/portraits/portrait-<schlüssel>.png` (gitignored, nicht im Repository)
- **Stilvorlage:** wörtlich der Aufbau des Prompts von `portrait-vaelorian` (Büste, Dreiviertelansicht, Kerzenlicht von links, dunkel violett-blauer Hintergrund mit Runen, „Painterly hand-painted storybook illumination style …“); je Lehrkraft Schulfarben und Persönlichkeit. Bei Porträts mit sichtbaren Händen zusätzlich „natural hands with five fingers“.
- **Prüfung:** jedes Bild in voller Auflösung angesehen (Hände, Gesicht, Schrift-/Logoartefakte); alle acht im ersten Durchgang verwendbar, keines neu erzeugt. Hintergrundsymbole (Runen, Blitzsymbol bei Voltrix, Sternzeichen) sind Ornamente ohne lesbare Schrift.
- **Nachbearbeitung:** keine Retusche; nur Skalierung (bikubisch) und WebP-Konvertierung (GD, Qualität 80) mit `php tools/assets/build-art.php tools/assets/raw/portraits` → `client/public/art/portrait-<schlüssel>-{512,256}.webp`

| Ausgabe (`client/public/art/`) | Lehrkraft |
|---|---|
| `portrait-emberlyn-512.webp`, `portrait-emberlyn-256.webp` | Magistra Emberlyn (Inferno) |
| `portrait-cryon-512.webp`, `portrait-cryon-256.webp` | Meister Cryon (Frost) |
| `portrait-voltrix-512.webp`, `portrait-voltrix-256.webp` | Professor Voltrix (Tempest) |
| `portrait-sylvara-512.webp`, `portrait-sylvara-256.webp` | Hüterin Sylvara (Nature) |
| `portrait-nocthar-512.webp`, `portrait-nocthar-256.webp` | Magister Nocthar (Umbra) |
| `portrait-aurelia-512.webp`, `portrait-aurelia-256.webp` | Priesterin Aurelia (Celestial) |
| `portrait-astrion-512.webp`, `portrait-astrion-256.webp` | Seher Astrion (Astral) |
| `portrait-aevar-512.webp`, `portrait-aevar-256.webp` | Chronist Aevar (Chronos) |

### Prompts (wörtlich)

**portrait-emberlyn** (1024×1024)

```text
Original fantasy character portrait, bust shot, three-quarter view: Magistra Emberlyn, a fire magic teacher of a magic academy, a woman in her forties with warm light skin and a few freckles, thick copper-red hair in a loose braid over her shoulder with tiny glowing embers caught in it, bright amber eyes, one eyebrow raised impatiently but a warm half-smile, crimson and burnt-orange high-collared robe embroidered with gold flame patterns, a small living flame dancing above her raised open palm casting orange light on her face, warm candlelight from the left, dark violet-blue background with subtle glowing runes. Painterly hand-painted storybook illumination style, gouache textures, rich gold accents, soft rim light, high detail, centered composition with headroom, natural hands with five fingers, no text, no logo.
```

**portrait-cryon** (1024×1024)

```text
Original fantasy character portrait, bust shot, three-quarter view: Meister Cryon, a frost magic teacher of a magic academy, a tall lean man in his late fifties with pale skin, short neatly combed silver hair and a long silver beard, calm pale ice-blue eyes, a dry, patient, slightly unimpressed expression with the faintest hint of a smile, high-collared ice-blue and silver-grey robe embroidered with fine frost-crystal patterns and antique gold trim, a few small snowflakes and a floating hexagonal ice crystal near his shoulder casting cool blue light on his face, warm candlelight from the left, dark violet-blue background with subtle glowing runes. Painterly hand-painted storybook illumination style, gouache textures, rich gold accents, soft rim light, high detail, centered composition with headroom, no text, no logo.
```

**portrait-voltrix** (1024×1024)

```text
Original fantasy character portrait, bust shot, three-quarter view: Professor Voltrix, a storm magic teacher of a magic academy, a wiry energetic man in his thirties with light olive skin, wild tousled dark hair standing up as if charged with static, a streak of violet in it, wide excited bright blue eyes and a big enthusiastic open grin, mid-gesture, violet and electric-blue robe with gold lightning-bolt embroidery and a slightly crooked collar, small crackling blue-white lightning arcs dancing around one raised finger lighting his face, warm candlelight from the left, dark violet-blue background with subtle glowing runes. Painterly hand-painted storybook illumination style, gouache textures, rich gold accents, soft rim light, high detail, centered composition with headroom, natural hands with five fingers, no text, no logo.
```

**portrait-sylvara** (1024×1024)

```text
Original fantasy character portrait, bust shot, three-quarter view: Hüterin Sylvara, a nature magic teacher and guardian of a magic academy, a woman in her fifties with warm deep brown skin, long wavy chestnut hair woven with small green leaves and tiny white flowers, gentle green eyes, a calm, motherly, reassuring smile, emerald and moss-green layered robe embroidered with gold vine and leaf patterns, holding a small glowing green seedling sprouting in her cupped hands, soft green light on her face, warm candlelight from the left, dark violet-blue background with subtle glowing runes. Painterly hand-painted storybook illumination style, gouache textures, rich gold accents, soft rim light, high detail, centered composition with headroom, natural hands with five fingers, no text, no logo.
```

**portrait-nocthar** (1024×1024)

```text
Original fantasy character portrait, bust shot, three-quarter view: Magister Nocthar, a shadow magic teacher of a magic academy, a slender man in his forties with pale skin and sharp cheekbones, black hair swept back to the shoulders, narrow violet eyes, a thin quiet mocking smirk with one eyebrow slightly raised, deep aubergine and slate-black high-collared robe with silver-violet embroidery of crescent moons, soft curling wisps of violet shadow smoke drifting around his shoulder, cool violet light on one side of his face, warm candlelight from the left, dark violet-blue background with subtle glowing runes. Painterly hand-painted storybook illumination style, gouache textures, rich gold accents, soft rim light, high detail, centered composition with headroom, no text, no logo.
```

**portrait-aurelia** (1024×1024)

```text
Original fantasy character portrait, bust shot, three-quarter view: Priesterin Aurelia, a light magic teacher and priestess of a magic academy, a dignified woman in her late forties with light warm skin, golden-blonde hair in an elegant braided bun with a thin gold circlet, warm golden eyes, a formal upright posture and a kind, gracious gentle smile, ivory-white and pale gold high-collared ceremonial robe embroidered with gold sun-ray patterns, a soft radiant golden glow behind her head like morning light, warm candlelight from the left, dark violet-blue background with subtle glowing runes. Painterly hand-painted storybook illumination style, gouache textures, rich gold accents, soft rim light, high detail, centered composition with headroom, no text, no logo.
```

**portrait-astrion** (1024×1024)

```text
Original fantasy character portrait, bust shot, three-quarter view: Seher Astrion, a cosmic magic teacher and seer of a magic academy, an ageless slender man with light cool skin, long straight silver hair, luminous pale cyan eyes gazing dreamily past the viewer as if seeing something far away, an enigmatic absent-minded faint smile, deep blue and magenta robe with a hood down, embroidered with gold constellations and tiny star points, three small glowing starlights orbiting near his temple casting pink and blue light on his face, warm candlelight from the left, dark violet-blue background with subtle glowing runes. Painterly hand-painted storybook illumination style, gouache textures, rich gold accents, soft rim light, high detail, centered composition with headroom, no text, no logo.
```

**portrait-aevar** (1024×1024)

```text
Original fantasy character portrait, bust shot, three-quarter view: Chronist Aevar, a time magic teacher and chronicler of a magic academy, a stocky man in his sixties with tan skin, short white curly hair, a neatly groomed white moustache, small round gold-rimmed spectacles, twinkling hazel eyes, a pedantic raised index finger and a dry humorous smile, teal and bronze-brown scholar's robe with gold clockwork and hourglass embroidery, a small brass hourglass with glowing teal sand floating beside him, warm candlelight from the left, dark violet-blue background with subtle glowing runes. Painterly hand-painted storybook illumination style, gouache textures, rich gold accents, soft rim light, high detail, centered composition with headroom, natural hands with five fingers, no text, no logo.
```

## Weltgrafiken (Figma, `generate_image`) – M2 Quality

Props und Bodentexturen der isometrischen Welt, ausgeliefert als `client/public/world/*.webp` mit `manifest.json`.

- **Werkzeug:** Figma MCP `generate_image`, Modell gpt-image-2.5-flare, 1024×1024, Datei „ARCANTIS – World Props“ (privat, im Figma-Account des Projektinhabers)
- **Datum:** 14.12.2026 (Probe-Bilder aus `docs/ART_PROBE_M2.md` ebenfalls 14.12.2026)
- **Rohbilder:** `tools/assets/raw/` (gitignored); Zuordnung, Motivtexte und Pipeline-Parameter in `tools/assets/sprites.config.json`
- **Nachbearbeitung (Props):** `tools/assets/build-world-sprites.mjs` (sharp): Toleranz-Key auf ≈(250, 2, 252) mit weichem Übergang, nur randverbundener Hintergrund (eingeschlossene Taschen nur bei fast reiner Schlüsselfarbe), Despill durch Entmischen an Kanten, 1-px-Kantenaufweichung, Entfernen kleiner Inseln (Partikel), Zuschnitt, Skalierung auf den Fußabdruck, WebP q82. Kristall: Aura-Ringe und Partikel entfernt (größere Toleranz, Inselschwelle 4000 px), die Aura zeichnet Phaser. Brunnen: 4 Bilder Wasserschimmer (Helligkeitswelle auf leuchtenden Violett-/Blautönen), kein neues Motiv.
- **Nachbearbeitung (Boden):** auf 384×384 verkleinert, Kanten per Überblendung mit halb verschobener Kopie nahtlos gemacht (nicht bei Teppich und Runenboden), Pfad in Helligkeit/Sättigung gedämpft, in 16 Rauten (4×4-Raster, 45° gedreht, Höhe halbiert) zerlegt, WebP q82.
- **Prompt je Prop (wörtlich):** Stilblock + `Object: ` + Motivtext. Prompt je Boden: Boden-Stilblock + `Subject: ` + Motivtext. Die sechs Probe-Bilder (Task 1) entstanden mit dem in `docs/ART_PROBE_M2.md` beschriebenen, gekürzten Stilblock aus `docs/ART_DIRECTION.md` §3; deren Wortlaut ist nicht erhalten, das Motiv steht hier sinngemäß. Alle neuen Props nutzen unverändert den Stilblock unten.

**Stilblock Props (wörtlich):**

```text
Painterly digital fantasy illustration, soft visible brushwork, warm storybook atmosphere, night scene. Palette: deep midnight blue (#0B1020), royal violet (#33245E), glowing arcane violet (#8056CC), burnished gold accents (#DDB66B), warm candlelight (#FFF1CF). Two-source lighting: cool violet-blue moonlight from above, warm golden window/candle light within the scene. Soft rim light. Detailed focal area. Original design. No text, no letters, no numbers, no writing, no logo, no watermark, no signature, no frame, no border, no UI. Not in the style of any existing game, film or artist. No gore, no blood. Game prop sprite, isometric 2:1 dimetric, 30° camera, viewed from south-east, single object, plain flat #FF00FF background, no shadow on ground.
```

**Stilblock Boden (wörtlich):**

```text
Painterly digital fantasy texture, soft visible brushwork, storybook style. Palette: deep midnight blue (#0B1020), royal violet (#33245E), glowing arcane violet (#8056CC), burnished gold accents (#DDB66B). Even soft lighting, no light sources, no shadows cast, no vignette. Original design. No text, no letters, no logo, no watermark, no frame, no border, no UI. Seamless tileable square texture, flat orthographic top-down view straight down, no perspective, uniform density across the whole image, edges wrap seamlessly.
```

| Ausgabe | Rohbild | Fußabdruck | Motiv (Teil nach `Object:`/`Subject:`) |
|---|---|---|---|
| `bookshelf.webp` | `probe/bookshelf.png` (Probe Task 1) | 1×1 | tall wooden bookshelf with books and scrolls, gold trim, some books glowing |
| `pillar.webp` | `props/pillar.png` | 1×1 | a tall slender pale violet-grey marble column on a square stepped base, fluted shaft, ornate burnished gold capital with small arcane rune band, standing alone. |
| `tree.webp` | `probe/tree.png` (Probe Task 1) | 1×1 | gnarled single tree, dark teal crown, violet blossoms |
| `lamp.webp` | `probe/lantern.png` (Probe Task 1) | 1×1 | slender wrought iron lamp post with gold ornament, candle light in glass |
| `statue.webp` | `props/statue.png` | 1×1 | a stone statue of a robed hooded mage scholar holding a staff topped with a softly glowing pale blue orb, standing on a square grey-violet stone pedestal with a gold trim band. |
| `desk.webp` | `props/desk.png` | 1×1 | a small dark wooden writing desk with carved legs and gold corner fittings, an open parchment book, an inkwell with quill and a lit candle on top casting warm light. |
| `crates.webp` | `props/crates.png` | 1×1 | a small stack of three wooden supply crates with iron bands, one smaller crate on top, a rolled parchment and a small glowing violet vial on the crates. |
| `flowerbed.webp` | `props/flowerbed.png` | 1×1 | a low square raised flowerbed with a grey-violet stone border and gold corner caps, dark soil filled with small pink, yellow, white and violet flowers and green leaves, low and compact. |
| `crystal.webp` | `probe/crystal.png` (Probe Task 1) | 1×1 | large violet crystal floating above a small stone pedestal, light particles (aura removed, Phaser draws it) |
| `fountain.webp` | `probe/fountain.png` (Probe Task 1) | 5×5 · 4 Bilder | round stone fountain, stepped basin, glowing arcane violet water |
| `orrery.webp` | `props/orrery.png` | 2×2 | a brass astronomical orrery on a round dark wooden plinth with gold inlay, several nested golden rings, a glowing warm golden sun sphere in the center, small blue and red planet spheres on thin arms. |
| `dais.webp` | `props/dais_domino.png` | 4×2 | a low raised stone stage platform shaped like a domino, exactly two square slabs joined side by side, its length is exactly twice its depth, long edge running from upper left to lower right, short edge running from lower right to upper right, a single low step, dark violet stone with gold edge trim, two glowing arcane violet rune circles inlaid on the flat top, one on each square half. |
| `gate.webp` | `props/gate.png` | 3×1 | a freestanding gothic stone gateway, a short thick wall segment with a tall pointed archway opening in the middle, the wall runs diagonally from upper left to lower right so its front face looks toward the lower left, open archway with dark passage, gold trim on the arch, two small warm lanterns beside the opening, violet banner. |
| `facade_hall.webp` | `probe/facade.png` (Probe Task 1) | 2×4 | entrance hall of the academy, tall stone front, pointed arch portal, two flanking towers, warm windows, slate roof |
| `facade_library.webp` | `props/library_facade.png` | 3×3 | the front of a grand magic academy library building, tall stone facade with a large rose window glowing warm gold, a wide arched double door of dark wood with gold fittings, stone steps, carved book and quill reliefs, a slate roof with a small bell turret. |
| `arena_arch.webp` | `props/arena_arch.png` | 4×1 | a massive round-topped arena entrance arch of heavy sandstone and dark stone blocks, wide open passage, two squat buttress towers with bronze braziers burning warm fire, crossed bronze spear ornaments and a round shield emblem above the keystone, the arch wall runs diagonally from upper left to lower right so its front face looks toward the lower left. |
| `stall_potions.webp` | `props/stall_potions.png` | 2×2 | a small wooden market stall with a striped deep violet and gold fabric awning, a counter displaying glowing potion bottles, herb bundles and crystals in baskets, a hanging warm lantern. |
| `stall_books.webp` | `props/stall_books.png` | 2×2 | a small wooden market stall with a teal-green and cream fabric canopy on four carved posts, a counter with stacked old books, rolled scrolls, quills and small brass instruments, a hanging warm lantern. |
| `barrier_arch.webp` | `props/barrier_arch.png` | 2×1 | a stone archway sealed by a solid translucent pale blue-white magical barrier with an opaque glowing geometric rune lattice, two stone pillars with gold rune bands on each side, the arch runs diagonally from upper left to lower right so its face looks toward the lower left. |
| `locked_door.webp` | `props/locked_door.png` | 2×1 | a heavy closed wooden door with iron studs, a large iron lock plate and a sealed chain across it, set in a thick stone door frame with a pointed arch and gold keystone, a small wall segment on each side, the frame runs diagonally from upper left to lower right so the door faces toward the lower left. |
| `ground_marble.webp` | `ground/marble.png` | 1×1 · 16 Bilder | polished dusky violet-grey marble floor slab with soft pale veins, no tile grout lines. |
| `ground_stone.webp` | `ground/stone.png` | 1×1 · 16 Bilder | old cobblestone pavement of rounded grey-violet stones of similar size with dark mortar gaps, cool muted tones. |
| `ground_grass.webp` | `ground/grass.png` | 1×1 · 16 Bilder | short lush lawn grass at night, deep teal-green blades with subtle lighter tips and a few tiny clover leaves, no flowers, no stones. |
| `ground_path.webp` | `ground/path.png` | 1×1 · 16 Bilder | packed warm brown earth garden path with small scattered pebbles and fine gravel, muted ochre and umber tones. |
| `ground_carpet.webp` | `ground/carpet.png` | 1×1 · 16 Bilder | dark wine-red woven wool carpet with a small repeating diamond lattice pattern in muted gold thread, soft fabric texture, no border. |
| `ground_wood.webp` | `ground/wood.png` | 1×1 · 16 Bilder | dark warm brown wooden floorboards, long parallel planks running horizontally with staggered joints, subtle wood grain, soft sheen. |
| `ground_water.webp` | `ground/water.png` | 1×1 · 16 Bilder | deep night water surface of a fountain pool, dark blue-teal with soft rippling highlights in pale cyan, gentle small waves. |
| `ground_rune.webp` | `ground/rune.png` | 1×1 · 16 Bilder | dark violet-grey marble floor with faint softly glowing arcane violet rune lines and small geometric glyph circles engraved evenly across the surface. |

Verworfen (nicht ausgeliefert): `props/dais.png` (quadratisches Podest, passt nicht auf den 4×2-Fußabdruck), `props/dais_long.png` (Verhältnis ≈ 5:1 statt 2:1). Ersetzt durch `props/dais_domino.png`.

## Kampf-Gate-Assets (Figma, `generate_image`) – M3-C Task 14

Qualitäts-Gate-Set des Kampfes: Trainingsarena (Hinter- und Vordergrund), Feuergeist (Gegner, zerlegt), Feuerwyrm (Beschwörung aus „Ruf des Feuerwyrms“, zerlegt), drei Kartenillustrationen, drei Effekttexturen. Ausgeliefert unter `client/public/battle/` mit `manifest.json`; Teilegeometrie und Kartenliste in `client/src/battle/battleArt.json`.

- **Werkzeug:** Figma MCP `generate_image`, Modell gpt-image-2.5-flare, Datei „ARCANTIS – Kampf-Gate-Assets“ (privat, im Figma-Account des Projektinhabers). Erzeugt vom Controller der Paketausführung (Ruling 3), 11 Aufrufe (Figma-AI-Credits, keine ForgeGUI-Credits).
- **Datum:** 26.12.2026
- **Rohbilder:** `.superpowers/gate-assets/raw/` (gitignored); Versuchsprotokoll und Prompt-Bausteine daneben (`attempts.md`, `prompts.json`).
- **Nachbearbeitung:** `node tools/assets/battle/build-battle-assets.mjs` (sharp; Parameter in `tools/assets/battle/battle.config.json`): Freistellen mit den Werkzeugen der Welt-Pipeline (`tools/assets/lib/keying.mjs`: Toleranz-Key auf ≈(250, 2, 252) mit weichem Übergang 60–120, nur randverbundener Hintergrund, Despill durch Entmischen an Kanten, 1-px-Kantenaufweichung, Entfernen kleiner Inseln); zusätzlich „Rosa-Entmischung“ für vom Generator durch halbtransparente Flammen-/Glaspartien gemaltes Magenta (helle Pixel mit min(R, B) − G ≥ 25: Anteil t = (min(R, B) − G)/250, Alpha × (1 − t), Farbe entmischt; Feuerwyrm, Vordergrund). Zerlegen per Polygon je Teil mit Unterlappung der tieferen Teile (24/28 px, ab 40 % weich auslaufend) und weicher Kante der höheren (6/8 px); frei schwebende Teile ohne beides. Effekte: schwarzer Grund in Alpha umgerechnet (a = max(R, G, B), Farbe entmultipliert; mit ADD-Mischung identisch zum Original auf Schwarz). Keine Retusche, kein Übermalen.
- **Prompt-Aufbau:** Bausteine wörtlich unten, zusammengesetzt in der Reihenfolge der Spalte „Prompt“ (durch Leerzeichen getrennt).

| Ausgabe (`client/public/battle/`) | Rohbild | Figma-Knoten | Versuche | Prompt | Verarbeitung |
|---|---|---|---|---|---|
| `training/backdrop.webp` | arena_back.png | 1:2 | 1 | Stilblock + Motiv | 1536×864, deckend, WebP q86 |
| `training/foreground.webp` | arena_front.png | 1:5 | 1 | Stilblock + Motiv | 1536×864, Magenta freigestellt (Toleranz-Key, Despill, Rosa-Entmischung), WebP q82/α90 |
| `enemies/runaway_fire_spirit/{head,body,armL,armR,tail}.webp` | fire_spirit.png | 1:3 | 1 | Stilblock + Sprite-Block + Motiv | freigestellt, in 5 Teile zerlegt, 4 px je Rig-Einheit |
| `summons/feuerwyrm/{head,neck,body,wingNear,wingFar,tail}.webp` | fire_wyrm.png | 1:4 | 1 | Stilblock + Sprite-Block + Motiv | freigestellt, Rosa-Entmischung, in 6 Teile zerlegt, 6 px je Rig-Einheit |
| `cards/inferno.glutfunke.webp` | card_glutfunke.png | 1:6 | 1 | Stilblock + Motiv | 1024² → 512², WebP q80 |
| `cards/frost.kristallschild.webp` | card_kristallschild.png | 1:7 | 1 | Stilblock + Motiv | 1024² → 512², WebP q80 |
| `cards/inferno.ruf_des_feuerwyrms.webp` | card_ruf_des_feuerwyrms.png (v2) | 1:12 (v1: 1:8, verworfen) | 2 | Stilblock + Motiv | 1024² → 512², WebP q80 |
| `fx/flame_tongue.webp` | fx_flame_tongue.png | 1:9 | 1 | FX-Stilblock (Feuer) + FX-Block + Motiv | Schwarz → Alpha, zugeschnitten, ≤ 512 px |
| `fx/ember.webp` | fx_ember.png | 1:10 | 1 | FX-Stilblock (Feuer) + FX-Block + Motiv | Schwarz → Alpha, zugeschnitten, ≤ 256 px |
| `fx/ice_shard.webp` | fx_ice_shard.png | 1:11 | 1 | FX-Stilblock (Eis) + FX-Block + Motiv | Schwarz → Alpha, zugeschnitten, ≤ 512 px |

**Stilblock (wörtlich):**

```text
Painterly digital fantasy illustration, soft visible brushwork, warm storybook atmosphere, night scene. Palette: deep midnight blue (#0B1020), royal violet (#33245E), glowing arcane violet (#8056CC), burnished gold accents (#DDB66B), warm candlelight (#FFF1CF). Light from the upper left, soft rim light, painted outlines (not hard vector lines). Original design. No text, no letters, no numbers, no writing, no runes that look like script, no logo, no watermark, no signature, no frame, no border, no UI. Not in the style of any existing game, film or artist. No gore, no blood.
```

**Sprite-Block (wörtlich):**

```text
Single isolated character, full body, side view, centered with generous margin, plain flat #FF00FF magenta background, no ground shadow, no other objects.
```

**FX-Block (wörtlich):**

```text
Single isolated magic effect element, centered, on pure flat black #000000 background, glowing, no other objects.
```

**FX-Stilblock Feuer (Flammenzunge, Glut; wörtlich):**

```text
Painterly digital fantasy illustration, soft visible brushwork. Palette accents: orange, burnished gold (#DDB66B), warm candlelight (#FFF1CF). Original design. No text, no letters, no logo, no watermark, no frame, no border, no UI. Not in the style of any existing game, film or artist.
```

**FX-Stilblock Eis (Eissplitter; wörtlich):**

```text
Painterly digital fantasy illustration, soft visible brushwork. Palette accents: ice blue, pale cyan, white highlights. Original design. No text, no letters, no logo, no watermark, no frame, no border, no UI. Not in the style of any existing game, film or artist.
```

**FX-Stilblock Himmlisch (Lichtfeder, M3-C Task 22; wörtlich):**

```text
Painterly digital fantasy illustration, soft visible brushwork. Palette accents: burnished gold (#DDB66B), warm candlelight (#FFF1CF), white highlights. Original design. No text, no letters, no logo, no watermark, no frame, no border, no UI. Not in the style of any existing game, film or artist.
```

**FX-Stilblock Astral (Sternenfragment, M3-C Task 22; wörtlich):**

```text
Painterly digital fantasy illustration, soft visible brushwork. Palette accents: pale silver, soft lavender, white highlights. Original design. No text, no letters, no logo, no watermark, no frame, no border, no UI. Not in the style of any existing game, film or artist.
```

**Motive (wörtlich):**

*arena_back* – Arena-Hintergrund

```text
Background for a battle screen, 16:9 wide. An empty circular open-air magic training arena of a fantasy academy at night, seen from a slightly elevated front view. Back half: curved colonnade of slender violet-grey stone arches with gold trim, tall academy towers with warm lit windows behind, starry sky with a large pale moon upper left, light mist. Front half: wide, smooth, plain worn stone floor, flat and evenly lit, empty, no circle markings, calm so game figures can stand on it. Bottom 30% calm and dark.
```

*arena_front* – Arena-Vordergrund

```text
Foreground framing elements for a battle screen, 16:9 wide: on the far left edge a tall dark stone pillar with a hanging violet banner and a softly glowing gold lantern, on the far right edge a similar pillar with a brazier with warm flame; everything between them is plain flat #FF00FF magenta background, no ground, no shadow.
```

*fire_spirit* – Feuergeist

```text
A small mischievous runaway fire spirit creature, facing left: a teardrop-shaped body of living orange and gold flame with a darker ember core, two big friendly but sly glowing eyes and a small grin, two separate small flame arms on the sides, a flickering flame tail curling behind, clearly separated parts, readable silhouette, slightly eerie but not scary, age 12 friendly.
```

*fire_wyrm* – Feuerwyrm

```text
A majestic summoned fire wyrm made of living flame and glowing embers, facing right, rearing up in profile: long serpentine neck, horned head with bright golden eyes, slender body, two large bat-like wings spread wide made of translucent orange flame, clearly separated head, neck, body and wings, heroic not frightening.
```

*card_glutfunke* – Karte Glutfunke

```text
Card illustration, square. A single bright ember spark of fire magic leaping from a mage's open hand, trailing small glowing embers in a curved arc, warm orange accents on a deep violet night background, motif centered.
```

*card_kristallschild* – Karte Kristallschild

```text
Card illustration, square. A protective hexagonal ward of translucent ice-blue crystal shards forming a glowing shield in front of a silhouetted young mage, frost particles in the air, ice-blue accents on deep midnight blue background, motif centered.
```

*card_ruf_des_feuerwyrms* – Karte Ruf des Feuerwyrms – Versuch 1 (verworfen: wirkt wie Vogel/Phönix)

```text
Card illustration, square. A great fire wyrm made of living flame rising from a glowing summoning circle of plain gold light rings (no symbols), wings spread, embers swirling upward, orange and gold accents on deep violet night sky, motif centered.
```

*fx_flame_tongue* – Flammenzunge

```text
A single curling tongue of orange-gold fire, elongated horizontally like a flame jet, soft painterly edges.
```

*fx_ember* – Glut

```text
A small cluster of glowing orange embers and sparks, round, soft glow.
```

*fx_ice_shard* – Eissplitter

```text
A single sharp translucent ice-blue crystal shard, elongated horizontally, frosty glow, soft painterly edges.
```

*card_ruf_des_feuerwyrms* – Versuch 2 (ausgeliefert, Knoten 1:12; Prompt = Stilblock + Motiv, wörtlich laut Versuchsprotokoll)

```text
Card illustration, square. A serpentine fire wyrm (a wingless-looking long reptile body with small flame wings, horned reptile head with golden eyes, clearly a dragon-like serpent, NOT a bird, NOT a phoenix, no feathers) coiling upward out of a glowing summoning circle of plain gold light rings (no symbols) on a stone floor, embers swirling, orange and gold accents on deep violet night sky, head in the upper center.
```

Bekannte Schwächen (Prüfung 26.12.2026): Laterne im Vordergrund mit rosa Glas und leichtem Lichthof-Saum (Magenta im Glühen, nur teilweise entmischt); Flügel des Wyrms an den Spitzen mit lachsrosa Ton (gemalter Farbton, Magenta-Taschen entmischt); Unterlappungs-Zonen der Teile sind in Ruhe verdeckt, werden aber bei großen Drehwinkeln (> ≈ 15°) sichtbar.

## Kampf-Serienassets Teil D – Arenen (Figma, `generate_image`) – M3-C Task 18

Gemalte Ebenen der übrigen drei Kampfarenen, Stil „Arkane Buchmalerei“ wie das freigegebene Gate-Set. Ausgeliefert unter `client/public/battle/<arena>/` mit `manifest.json`.

- **Werkzeug:** Figma MCP `generate_image`, Modell gpt-image-2.5-flare, Datei „ARCANTIS – Kampf-Gate-Assets“ (privat, im Figma-Account des Projektinhabers). Erzeugt vom Controller der Paketausführung (Ruling 3) nach der Gate-Freigabe, ein Versuch je Bild (Figma-AI-Credits, keine ForgeGUI-Credits). Angefragt 2048×1152, geliefert 1536×864.
- **Datum:** 26.12.2026
- **Rohbilder:** `.superpowers/series-assets/raw/` (gitignored); Versuchsprotokoll und Prompts daneben (`attempts.md`, `prompts.json`).
- **Nachbearbeitung:** `node tools/assets/battle/build-battle-assets.mjs` (Einträge mit `"raw": "series"` in `tools/assets/battle/battle.config.json`). Hintergründe: nur WebP q86 (1536×864, deckend). Vordergründe: Freistellen wie im Gate-Set (Toleranz-Key 60–120, randverbundener Hintergrund, Despill, Kantenaufweichung, Inseln < 200 px entfernt, beim Innenhof < 800 px – erstarrte, frei schwebende Blütenblätter fallen weg, die Szene lässt Blätter als Partikel fallen), dazu je nach Bild: **Schutzfläche** (`protect`, Polygon: magentanahe Motivteile, die über einen Lichthof mit dem Rand verbunden sind, werden nur bei fast reiner Schlüsselfarbe ausgestanzt – violetter Kristall der Leselampe), **Lichthof-Entmischung** (`warmHalo`, Polygon: warmer Kerzen- bzw. Laternenschein auf Magenta über den Grünkanal entmischt, a = (G − 2)/203 – statt eines rosa Saums ein warmer, auslaufender Schein) und **Farbausdehnung** (`bleed`: Farbe sichtbarer Nachbarn in die transparente Fläche, schwache Kantenpixel unter 35 % Alpha sowie Kantenpixel mit Grünstich in der Farbe ihres deckendsten Nachbarn – gegen Säume aus der halb aufgelösten WebP-Farbe) **Kerzenton** (`haloTint`: ein weißlicher Kerzenschein, der entmischt grau wirken würde, bekommt in seiner Helligkeit die Kerzenfarbe und läuft mit 60 % Deckkraft aus – Wandkerze des Archivs) und **offene Taschen** (`openKey`, Polygon: eingeschlossene Magentataschen hinter Efeu und zwischen Blüten werden mit der weichen Toleranz ausgestanzt, dazu stark magentastichige Pixel mit min(R, B) − G über 60 – blasse Blütenrosa bleibt, da ihr Grünanteil hoch ist). Keine Retusche, kein Übermalen.
- **Prompt-Aufbau:** Stilblock (wörtlich wie im Abschnitt „Kampf-Gate-Assets“; beim Innenhof nach „warm candlelight (#FFF1CF)“ um „, with pale frost blue and soft blossom pink accents“ ergänzt) + Motiv; vollständige Prompts unten wörtlich.

| Ausgabe (`client/public/battle/`) | Rohbild | Figma-Knoten | Versuche | Verarbeitung |
|---|---|---|---|---|
| `library/backdrop.webp` | arena_library_back.png | 2:2 | 1 | 1536×864, deckend, WebP q86 |
| `library/foreground.webp` | arena_library_front.png | 2:3 | 1 | 1536×864, Magenta freigestellt (Toleranz-Key, Despill, Schutzfläche Lampenkristall, Lichthof-Entmischung Kerze, Farbausdehnung), WebP q82/α90 |
| `courtyard/backdrop.webp` | arena_courtyard_back.png | 2:4 | 1 | 1536×864, deckend, WebP q86 |
| `courtyard/foreground.webp` | arena_courtyard_front.png | 2:6 | 1 | 1536×864, Magenta freigestellt (Toleranz-Key, Despill, Inseln < 800 px, offene Taschen linker Rand/Laternenbügel/Blütenzweig, Lichthof-Entmischung Laterne, Farbausdehnung), WebP q82/α90 |
| `archive/backdrop.webp` | arena_archive_back.png | 2:5 | 1 | 1536×864, deckend, WebP q86 |
| `archive/foreground.webp` | arena_archive_front.png | 2:7 | 1 | 1536×864, Magenta freigestellt (Toleranz-Key, Despill, offene Taschen in der Kette, Lichthof-Entmischung Wandkerze mit Kerzenton, Farbausdehnung), WebP q82/α90 |

**Prompts (wörtlich, vollständig):**

*arena_library_back* – Bibliothek, Hintergrund

```text
Painterly digital fantasy illustration, soft visible brushwork, warm storybook atmosphere, night scene. Palette: deep midnight blue (#0B1020), royal violet (#33245E), glowing arcane violet (#8056CC), burnished gold accents (#DDB66B), warm candlelight (#FFF1CF). Light from the upper left, soft rim light, painted outlines (not hard vector lines). Original design. No text, no letters, no numbers, no writing, no runes that look like script, no logo, no watermark, no signature, no frame, no border, no UI. Not in the style of any existing game, film or artist. No gore, no blood. Background for a battle screen, 16:9 wide. The empty central reading hall of an ancient magical library at night, seen from a slightly elevated front view. Back half: tall curved walls of dark wooden bookshelves packed with old leather books, rolling ladders, a high gallery with gold railing, tall arched window with moonlight, a few books floating in the air, warm candle chandeliers. Front half: wide, smooth, plain polished wooden and stone floor, flat and evenly lit, empty, no circle markings, no rugs with patterns, calm so game figures can stand on it. Bottom 30% calm and dark.
```

*arena_library_front* – Bibliothek, Vordergrund

```text
Painterly digital fantasy illustration, soft visible brushwork, warm storybook atmosphere, night scene. Palette: deep midnight blue (#0B1020), royal violet (#33245E), glowing arcane violet (#8056CC), burnished gold accents (#DDB66B), warm candlelight (#FFF1CF). Light from the upper left, soft rim light, painted outlines (not hard vector lines). Original design. No text, no letters, no numbers, no writing, no runes that look like script, no logo, no watermark, no signature, no frame, no border, no UI. Not in the style of any existing game, film or artist. No gore, no blood. Foreground framing elements for a battle screen, 16:9 wide: on the far left edge a tall dark wooden bookshelf end with a stack of old leather books and a brass candle holder with a lit candle, on the far right edge a carved wooden reading lectern with an open blank book and a small glowing violet crystal lamp; everything between them is plain flat #FF00FF magenta background, no ground, no shadow.
```

Prüfung Bibliothek (26.12.2026): aufgeschlagenes Buch am Lesepult leer (keine Schrift, keine schriftähnlichen Zeichen); Banner im Hintergrund nur mit Sternornament. Kanten des freigestellten Vordergrunds ohne sichtbare Magenta- oder Grünsäume (verbleibende Pixel mit Magentastich liegen im violetten Lampenkristall selbst).

*arena_courtyard_back* – Innenhof, Hintergrund

```text
Painterly digital fantasy illustration, soft visible brushwork, warm storybook atmosphere, night scene. Palette: deep midnight blue (#0B1020), royal violet (#33245E), glowing arcane violet (#8056CC), burnished gold accents (#DDB66B), warm candlelight (#FFF1CF), with pale frost blue and soft blossom pink accents. Light from the upper left, soft rim light, painted outlines (not hard vector lines). Original design. No text, no letters, no numbers, no writing, no runes that look like script, no logo, no watermark, no signature, no frame, no border, no UI. Not in the style of any existing game, film or artist. No gore, no blood. Background for a battle screen, 16:9 wide. An empty enchanted inner courtyard of a fantasy academy at night, seen from a slightly elevated front view. Back half: low stone cloister arches with gold trim covered in climbing ivy, a frosted stone fountain in the far back center with glittering ice, two blossoming magical trees with pale pink petals and faint frost on the branches, lantern light, starry sky, thin cold mist. Front half: wide, smooth, plain flagstone floor with a light dusting of frost, flat and evenly lit, empty, no circle markings, calm so game figures can stand on it. Bottom 30% calm and dark.
```

*arena_courtyard_front* – Innenhof, Vordergrund

```text
Painterly digital fantasy illustration, soft visible brushwork, warm storybook atmosphere, night scene. Palette: deep midnight blue (#0B1020), royal violet (#33245E), glowing arcane violet (#8056CC), burnished gold accents (#DDB66B), warm candlelight (#FFF1CF), with pale frost blue and soft blossom pink accents. Light from the upper left, soft rim light, painted outlines (not hard vector lines). Original design. No text, no letters, no numbers, no writing, no runes that look like script, no logo, no watermark, no signature, no frame, no border, no UI. Not in the style of any existing game, film or artist. No gore, no blood. Foreground framing elements for a battle screen, 16:9 wide: on the far left edge a frosted stone cloister column wrapped in ivy with a hanging gold lantern, on the far right edge a blossoming branch with pale pink petals and frost hanging in from the top plus a low stone planter with frosted flowers; everything between them is plain flat #FF00FF magenta background, no ground, no shadow.
```

Prüfung Innenhof (26.12.2026): blassrosa Blüten und Eiszapfen des Vordergrundzweigs bleiben beim Freistellen vollständig erhalten (Sichtprüfung auf dunklem und hellem Grund, 3-fach vergrößert); Laternenglas mit warmem, durchscheinendem Schein statt rosa Fläche. Kanten ohne sichtbare Magenta- oder Grünsäume (Zählung: 25 Kantenpixel mit Magentastich, alle in hellen Blütenblatträndern am oberen Bildrand, 98 halbtransparente mit Grünstich, davon 86 unter 30 % Alpha – nur als Hauch sichtbar, in 3-facher Vergrößerung kein Saum erkennbar).

*arena_archive_back* – Archiv, Hintergrund

```text
Painterly digital fantasy illustration, soft visible brushwork, warm storybook atmosphere, night scene. Palette: deep midnight blue (#0B1020), royal violet (#33245E), glowing arcane violet (#8056CC), burnished gold accents (#DDB66B), warm candlelight (#FFF1CF). Light from the upper left, soft rim light, painted outlines (not hard vector lines). Original design. No text, no letters, no numbers, no writing, no runes that look like script, no logo, no watermark, no signature, no frame, no border, no UI. Not in the style of any existing game, film or artist. No gore, no blood. Background for a battle screen, 16:9 wide. An empty silent underground archive vault of a magic academy, seen from a slightly elevated front view. Back half: massive dark stone vault arches, rows of tall iron-bound archive cabinets and sealed scroll racks, heavy chains, a single shaft of pale moonlight falling diagonally from a high grate with floating dust motes, a few faintly glowing violet wax seals on the cabinets (plain round seals without symbols), cold and still. Front half: wide, smooth, plain worn stone floor, flat and evenly lit, empty, no circle markings, calm so game figures can stand on it. Bottom 30% calm and dark.
```

*arena_archive_front* – Archiv, Vordergrund

```text
Painterly digital fantasy illustration, soft visible brushwork, warm storybook atmosphere, night scene. Palette: deep midnight blue (#0B1020), royal violet (#33245E), glowing arcane violet (#8056CC), burnished gold accents (#DDB66B), warm candlelight (#FFF1CF). Light from the upper left, soft rim light, painted outlines (not hard vector lines). Original design. No text, no letters, no numbers, no writing, no runes that look like script, no logo, no watermark, no signature, no frame, no border, no UI. Not in the style of any existing game, film or artist. No gore, no blood. Foreground framing elements for a battle screen, 16:9 wide: on the far left edge a massive dark stone vault pillar with a heavy iron chain and a wall-mounted iron candle sconce with a small flame, on the far right edge a tall iron-bound archive cabinet with stacked sealed scroll cases and a glowing violet plain round wax seal; everything between them is plain flat #FF00FF magenta background, no ground, no shadow.
```

Prüfung Archiv (26.12.2026): Siegel an den Schriftrollen zeigen nur Punkte und Bögen (keine Schrift); Kettenglieder innen sauber freigestellt; Kanten ohne sichtbare Magenta- oder Grünsäume (Zählung: 1 Kantenpixel mit Magentastich, 0 mit Grünstich).

## Kampf-Serienassets Teil D – Kartenillustrationen (Figma, `generate_image`) – M3-C Task 19

Die übrigen 21 Kartenillustrationen (zusammen mit den drei Gate-Karten aus Task 14 alle 24 Zauber aus `content/spells`), Stil „Arkane Buchmalerei“ wie das freigegebene Gate-Set. Ausgeliefert unter `client/public/battle/cards/<Zauberschlüssel>.webp`; die Liste der gelieferten Karten schreibt die Pipeline in `client/src/battle/battleArt.json` (gelesen von `client/src/battle/ui/cardArt.ts`). Ohne Bild oder wenn es nicht lädt, zeigt die Karte weiter das Schulsymbol (Code).

- **Werkzeug:** Figma MCP `generate_image`, Modell gpt-image-2.5-flare, Datei „ARCANTIS – Kampf-Gate-Assets“ (privat, im Figma-Account des Projektinhabers). Erzeugt vom Controller der Paketausführung (Ruling 3) nach der Gate-Freigabe, ein Versuch je Bild, bei „Auge des Sturms“ zwei, zusammen 22 Aufrufe (Figma-AI-Credits, keine ForgeGUI-Credits, kein anderer Generator). Geliefert 1024×1024.
- **Datum:** 26.12.2026
- **Rohbilder:** `.superpowers/series-assets/raw/cards/<Zauberschlüssel>.png` (gitignored); Versuchsprotokoll und Prompts daneben (`attempts.md`, `prompts.json`, Schlüssel `card_<Zauberschlüssel>`).
- **Nachbearbeitung:** `node tools/assets/battle/build-battle-assets.mjs` (Einträge in `cards` mit `"raw": "series"` in `tools/assets/battle/battle.config.json`): wie die Gate-Karten nur auf 512×512 verkleinert (Lanczos3), deckend, WebP q80. Keine Retusche, kein Übermalen, kein Beschnitt (den Ausschnitt ≈ 1,44 : 1 macht die Karte per CSS).
- **Prompt-Aufbau:** Stilblock (wörtlich wie im Abschnitt „Kampf-Gate-Assets“) + Leerzeichen + Motiv; je Karte geprüft, dass der gespeicherte Prompt genau `Stilblock + " " + Motiv` ist.
- **Prüfung (26.12.2026):** alle 21 Bilder als Kontaktbogen (256 px), die vier mit den feinsten Details (Zeitimpuls, Zeitgefängnis, Zerbrochene Ewigkeit, Fluch der Finsternis) in 512 px, dazu alle in der Kartenübersicht (`client/cards.html`, nur Dev) gesichtet: keine Schrift, keine Ziffern, keine schriftähnlichen Zeichen (Uhrzifferblatt in „Zerbrochene Ewigkeit“ nur mit Strichen, Bodenkreis in „Fluch der Finsternis“ nur mit Sternornamenten), kein Rahmen. „Auge des Sturms“ war in Versuch 1 eine violette Spirale wie „Kosmische Verzerrung“ (Astral) und wurde deshalb neu erzeugt (Versuch 2: Magierin auf einer Klippe in einer Windsäule, umgeben von Blitzen; in 512 px geprüft, keine Schrift, klar unterscheidbar).

| Ausgabe (`client/public/battle/`) | Rohbild (`.superpowers/series-assets/raw/`) | Figma-Knoten | Versuche | Prompt | Verarbeitung |
|---|---|---|---|---|---|
| `cards/inferno.flammensturm.webp` | cards/inferno.flammensturm.png | 3:13 | 1 | Stilblock + Motiv | 1024² → 512², WebP q80 |
| `cards/frost.eissplitter.webp` | cards/frost.eissplitter.png | 3:11 | 1 | Stilblock + Motiv | 1024² → 512², WebP q80 |
| `cards/frost.zorn_des_frosttitans.webp` | cards/frost.zorn_des_frosttitans.png | 3:12 | 1 | Stilblock + Motiv | 1024² → 512², WebP q80 |
| `cards/tempest.blitzschlag.webp` | cards/tempest.blitzschlag.png | 3:17 | 1 | Stilblock + Motiv | 1024² → 512², WebP q80 |
| `cards/tempest.donnerkette.webp` | cards/tempest.donnerkette.png | 3:18 | 1 | Stilblock + Motiv | 1024² → 512², WebP q80 |
| `cards/tempest.auge_des_sturms.webp` | cards/tempest.auge_des_sturms.png (v2) | 4:2 (v1: 3:19, verworfen) | 2 | Stilblock + Motiv | 1024² → 512², WebP q80 |
| `cards/nature.lebensfunke.webp` | cards/nature.lebensfunke.png | 3:14 | 1 | Stilblock + Motiv | 1024² → 512², WebP q80 |
| `cards/nature.heilende_wurzeln.webp` | cards/nature.heilende_wurzeln.png | 3:15 | 1 | Stilblock + Motiv | 1024² → 512², WebP q80 |
| `cards/nature.waechter_des_weltenbaums.webp` | cards/nature.waechter_des_weltenbaums.png | 3:16 | 1 | Stilblock + Motiv | 1024² → 512², WebP q80 |
| `cards/umbra.schattenklinge.webp` | cards/umbra.schattenklinge.png | 3:20 | 1 | Stilblock + Motiv | 1024² → 512², WebP q80 |
| `cards/umbra.seelenraub.webp` | cards/umbra.seelenraub.png | 3:21 | 1 | Stilblock + Motiv | 1024² → 512², WebP q80 |
| `cards/umbra.fluch_der_finsternis.webp` | cards/umbra.fluch_der_finsternis.png | 3:22 | 1 | Stilblock + Motiv | 1024² → 512², WebP q80 |
| `cards/celestial.lichtstrahl.webp` | cards/celestial.lichtstrahl.png | 3:5 | 1 | Stilblock + Motiv | 1024² → 512², WebP q80 |
| `cards/celestial.himmlischer_segen.webp` | cards/celestial.himmlischer_segen.png | 3:6 | 1 | Stilblock + Motiv | 1024² → 512², WebP q80 |
| `cards/celestial.ruf_des_sonnenphoenix.webp` | cards/celestial.ruf_des_sonnenphoenix.png | 3:7 | 1 | Stilblock + Motiv | 1024² → 512², WebP q80 |
| `cards/astral.sternenfunke.webp` | cards/astral.sternenfunke.png | 3:2 | 1 | Stilblock + Motiv | 1024² → 512², WebP q80 |
| `cards/astral.kosmische_verzerrung.webp` | cards/astral.kosmische_verzerrung.png | 3:3 | 1 | Stilblock + Motiv | 1024² → 512², WebP q80 |
| `cards/astral.sternenkatastrophe.webp` | cards/astral.sternenkatastrophe.png | 3:4 | 1 | Stilblock + Motiv | 1024² → 512², WebP q80 |
| `cards/chronos.zeitimpuls.webp` | cards/chronos.zeitimpuls.png | 3:8 | 1 | Stilblock + Motiv | 1024² → 512², WebP q80 |
| `cards/chronos.zeitgefaengnis.webp` | cards/chronos.zeitgefaengnis.png | 3:9 | 1 | Stilblock + Motiv | 1024² → 512², WebP q80 |
| `cards/chronos.zerbrochene_ewigkeit.webp` | cards/chronos.zerbrochene_ewigkeit.png | 3:10 | 1 | Stilblock + Motiv | 1024² → 512², WebP q80 |

**Motive (wörtlich, nach dem Stilblock):**

*card_inferno.flammensturm* – Karte Flammensturm

```text
Card illustration, square. A wide swirling ring of orange fire sweeping across a stone courtyard floor like a whirlwind, sparks and embers rising into the night, orange and gold accents on deep violet night background, motif centered.
```

*card_frost.eissplitter* – Karte Eissplitter

```text
Card illustration, square. A burst of three sharp translucent ice shards flying diagonally through the air from a young mage's hand, frost mist and tiny snowflakes trailing behind, ice-blue and white accents on deep midnight blue background, motif centered.
```

*card_frost.zorn_des_frosttitans* – Karte Zorn des Frosttitans

```text
Card illustration, square. A towering frost titan made of rough glacial ice blocks with glowing pale blue eyes and a long frosty beard, raising one huge icy fist, snow swirling around it, majestic not frightening, ice-blue and white accents on deep midnight blue night sky, head in the upper center.
```

*card_tempest.blitzschlag* – Karte Blitzschlag

```text
Card illustration, square. A single bright jagged bolt of electric blue lightning striking down from a stormy cloud onto a rocky outcrop, crackling sparks at the impact point, electric blue and white accents on deep violet night background, motif centered.
```

*card_tempest.donnerkette* – Karte Donnerkette

```text
Card illustration, square. A forked chain of electric blue lightning arcing between three floating storm crystals in a dark sky, crackling sparks along each arc, electric blue and pale yellow accents on deep midnight blue background, motif centered.
```

*card_tempest.auge_des_sturms* – Karte Auge des Sturms – Versuch 1 (Knoten 3:19, verworfen: violette Spirale, zu ähnlich zu „Kosmische Verzerrung“)

```text
Card illustration, square. A huge spiralling storm cloud seen from slightly below with a calm bright circular eye at its center, lightning flickering along the spiral arms, wind-swept rain streaks, electric blue and silver accents on deep violet night sky, motif centered.
```

*card_tempest.auge_des_sturms* – Versuch 2 (ausgeliefert, Knoten 4:2; Prompt = Stilblock + Motiv, wörtlich laut `prompts.json`)

```text
Card illustration, square. Side view of a young mage standing calm on a windswept cliff top inside a tall vertical column of whirling wind, with several bright electric blue lightning bolts striking the ground all around the column, robes and hair blown upward, storm clouds above, electric blue and white accents on deep midnight blue night sky, no spiral galaxy, figure in the lower center.
```

*card_nature.lebensfunke* – Karte Lebensfunke

```text
Card illustration, square. A small glowing green seed of light hovering above cupped hands, tiny sprouting leaves unfurling from it, a gentle shower of green sparkles drifting down, emerald and soft gold accents on deep midnight blue background, motif centered.
```

*card_nature.heilende_wurzeln* – Karte Heilende Wurzeln

```text
Card illustration, square. Gentle glowing roots and fresh green vines spiralling up from mossy ground, small white flowers blooming along them, soft emerald light pulsing through the roots, emerald and soft gold accents on deep violet night background, motif centered.
```

*card_nature.waechter_des_weltenbaums* – Karte Wächter des Weltenbaums

```text
Card illustration, square. A gentle giant guardian made of living wood and moss, with a crown of leafy branches and kind glowing green eyes, standing protectively with roots spreading from its feet, fireflies around it, emerald and gold accents on deep midnight blue night sky, head in the upper center.
```

*card_umbra.schattenklinge* – Karte Schattenklinge

```text
Card illustration, square. A slender curved blade made of swirling violet-black shadow smoke, its edge glowing with a thin line of pale violet light, wisps of dark mist trailing behind, violet and silver accents on deep midnight blue background, motif centered.
```

*card_umbra.seelenraub* – Karte Seelenraub

```text
Card illustration, square. A ghostly ribbon of pale violet light being drawn from a dim floating orb toward an open shadowy hand, wisps of mist curling around, mysterious not scary, violet and pale cyan accents on deep midnight blue background, motif centered.
```

*card_umbra.fluch_der_finsternis* – Karte Fluch der Finsternis

```text
Card illustration, square. A dark violet sigil-free circle of creeping shadow tendrils spreading on a stone floor, a small cracked crystal at its center dimming, faint purple mist rising, eerie but age 12 friendly, violet and silver accents on deep midnight blue background, motif centered.
```

*card_celestial.lichtstrahl* – Karte Lichtstrahl

```text
Card illustration, square. A single clean beam of warm golden sunlight piercing down through dark clouds onto an open palm raised upward, sparkling motes of light around the beam, golden and pale cream accents on deep violet night background, motif centered.
```

*card_celestial.himmlischer_segen* – Karte Himmlischer Segen

```text
Card illustration, square. A young mage seen from behind with arms slightly raised, surrounded by a soft halo of warm golden light and gently descending glowing feathers of light, a faint protective glow around the figure, gold and pale cream accents on deep midnight blue background, motif centered.
```

*card_celestial.ruf_des_sonnenphoenix* – Karte Ruf des Sonnenphönix

```text
Card illustration, square. A radiant sun phoenix with wide outstretched wings of white-gold flame and long trailing tail feathers rising from a ring of soft golden light, gentle rays spreading behind it, golden and warm white accents on deep violet night sky, head in the upper center.
```

*card_astral.sternenfunke* – Karte Sternenfunke

```text
Card illustration, square. A single tiny silver-white star spark shooting from a young mage's fingertip toward the viewer, leaving a thin trail of stardust and faint concentric ripples in the air, pale silver and soft lavender accents on deep midnight blue background, motif centered.
```

*card_astral.kosmische_verzerrung* – Karte Kosmische Verzerrung

```text
Card illustration, square. A swirling lens of bent starlight and violet nebula clouds twisting space in a spiral, reflections of stars stretched into curved streaks, a small floating crystal at its center, lavender and silver accents on deep midnight blue background, motif centered.
```

*card_astral.sternenkatastrophe* – Karte Sternenkatastrophe

```text
Card illustration, square. A cascade of glowing falling stars streaking down from a cracked night sky toward a distant rocky plain, a bright silver impact flash on the horizon, dramatic but not violent, silver, lavender and gold accents on deep midnight blue background, motif centered.
```

*card_chronos.zeitimpuls* – Karte Zeitimpuls

```text
Card illustration, square. A floating brass hourglass with glowing teal sand, small rings of pale teal light pulsing outward around it like ripples in water, a few frozen sand grains hovering in the air, teal and gold accents on deep midnight blue background, motif centered.
```

*card_chronos.zeitgefaengnis* – Karte Zeitgefängnis

```text
Card illustration, square. A small crystal cage formed by interlocking translucent teal clockwork rings and gears, with a frozen mote of light suspended inside, delicate cogs orbiting slowly, teal and gold accents on deep midnight blue background, motif centered.
```

*card_chronos.zerbrochene_ewigkeit* – Karte Zerbrochene Ewigkeit

```text
Card illustration, square. A giant ornate clock face without numbers shattering into floating glowing teal fragments, gears and shards drifting apart in slow motion, bright light pouring through the cracks, teal and gold accents on deep violet night background, motif centered.
```

## Kampf-Serienassets Teil D – Gegner (Figma, `generate_image`) – M3-C Task 20

Die sieben regulären Gegner außer dem Feuergeist (Gate-Set) und der Arkane Kristall (Beschwörung des Bosses) als gemalte, zerlegte Figuren. Ausgeliefert unter `client/public/battle/enemies/<Gegnerschlüssel>/<Teil>.webp` mit Einträgen in `manifest.json`; Gelenke, Lage und Größe der Teile schreibt die Pipeline in `client/src/battle/battleArt.json` (gelesen von `client/src/battle/enemyManifest.ts`). Fehlt ein Bild oder lädt es nicht, malt `client/src/battle/enemyPaint.ts` das Teil prozedural (Form und Farbe im Manifest). Lichtscheine hinter Schattengeist und Arkanem Kristall bleiben prozedural (Code, nur Hoch/Ultra). Der Boss folgt im Abschnitt „Boss“ (Task 24).

- **Werkzeug:** Figma MCP `generate_image`, Modell gpt-image-2.5-flare, Datei „ARCANTIS – Kampf-Gate-Assets“ (privat, im Figma-Account des Projektinhabers). Erzeugt vom Controller der Paketausführung (Ruling 3) nach der Gate-Freigabe, ein Versuch je Bild, zusammen 8 Aufrufe (Figma-AI-Credits, keine ForgeGUI-Credits, kein anderer Generator). Geliefert 1024×1024 auf flachem Magenta.
- **Datum:** 26.12.2026
- **Rohbilder:** `.superpowers/series-assets/raw/enemies/<Gegnerschlüssel>.png` (gitignored); Versuchsprotokoll und Prompts daneben (`attempts.md`, `prompts.json`, Schlüssel `enemy_<Gegnerschlüssel>`).
- **Nachbearbeitung:** `node tools/assets/battle/build-battle-assets.mjs` (Einträge in `rigs` mit `"raw": "series"` in `tools/assets/battle/battle.config.json`): wie Feuergeist und Feuerwyrm freigestellt (Toleranz-Key 60–120, Despill, Inseln, Kantenaufweichung), per Polygon in 4–6 Teile zerlegt mit Unterlappung 24 px und weicher Kante 6 px (frei schwebende Teile – Besenkordel, Wächtersplitter, Kristallsplitter, Bodensiegel – ohne beides), je Teil auf 4 Ausgabepixel je Rig-Einheit verkleinert (Lanczos3), WebP q82/α90. Farbsäume nur über die kostenfreie Farbkorrektur der Pipeline (Ruling 13), keine Neuerzeugung, keine Retusche, kein Übermalen. Alle Figuren auf ≈ 100 Rig-Einheiten Höhe normiert; die Größe im Kampf setzt `scale` im Manifest.
- **Prompt-Aufbau:** Stilblock + Leerzeichen + Sprite-Block (beide wörtlich wie im Abschnitt „Kampf-Gate-Assets“) + Leerzeichen + Motiv; je Gegner geprüft, dass der gespeicherte Prompt genau `Stilblock + " " + Sprite-Block + " " + Motiv` ist.
- **Prüfung (26.12.2026):** alle acht Bilder in voller Größe und als Kontaktbogen der Pipeline (zusammengesetzt, mit gedrehten Gelenken, Teile einzeln auf hellem und dunklem Grund) gesichtet: keine Schrift, keine Ziffern, keine schriftähnlichen Runen (Golem: nur Kreise und Punkte), kein Rahmen, alle Gegner blicken nach links. Der Besen hat entgegen der ersten Notiz zwei kleine, glühende Astaugen im Stiel. Bekannte Restfarbe: Das Heillicht der Wächterhand bleibt rosa-warm (gewollter Schein, auf hellem Grund rosa), der Rauchschweif des Schattengeists leuchtet kräftig violett.

| Ausgabe (`client/public/battle/`) | Rohbild (`.superpowers/series-assets/raw/`) | Figma-Knoten | Versuche | Prompt | Verarbeitung |
|---|---|---|---|---|---|
| `enemies/training_dummy/{head,torso,armL,armR,base}.webp` | enemies/training_dummy.png | 5:2 | 1 | Stilblock + Sprite-Block + Motiv | freigestellt, in 5 Teile zerlegt, 4 px je Rig-Einheit |
| `enemies/enchanted_broom/{handle,shaft,bristles,tassel}.webp` | enemies/enchanted_broom.png | 5:3 | 1 | Stilblock + Sprite-Block + Motiv | freigestellt, in 4 Teile zerlegt, 4 px je Rig-Einheit |
| `enemies/book_wyrm/{head,neck,body,rear,tail}.webp` | enemies/book_wyrm.png | 5:4 | 1 | Stilblock + Sprite-Block + Motiv | freigestellt, in 5 Teile zerlegt, 4 px je Rig-Einheit |
| `enemies/shadow_spirit/{hood,cloak,armL,armR,wisps}.webp` | enemies/shadow_spirit.png | 5:5 | 1 | Stilblock + Sprite-Block + Motiv | freigestellt, in 5 Teile zerlegt, 4 px je Rig-Einheit |
| `enemies/frostling/{head,body,armL,armR,footL,footR}.webp` | enemies/frostling.png | 5:6 | 1 | Stilblock + Sprite-Block + Motiv | freigestellt, Schneeflocken als kleine Inseln entfernt (minIsland 2500), in 6 Teile zerlegt, 4 px je Rig-Einheit |
| `enemies/crystal_warden/{head,shards,armL,shield,body}.webp` | enemies/crystal_warden.png | 5:7 | 1 | Stilblock + Sprite-Block + Motiv | freigestellt, Rosa-Entmischung nur an Heillicht-Hand und Beinen (Polygone), in 5 Teile zerlegt, 4 px je Rig-Einheit |
| `enemies/rune_golem/{head,torso,armL,armR,legs}.webp` | enemies/rune_golem.png | 5:8 | 1 | Stilblock + Sprite-Block + Motiv | freigestellt, in 5 Teile zerlegt, 4 px je Rig-Einheit |
| `enemies/arcane_crystal/{crystal,shardA,shardB,sigil}.webp` | enemies/arcane_crystal.png | 5:9 | 1 | Stilblock + Sprite-Block + Motiv | freigestellt, Rosa-Entmischung nur an Lichtring und Bodensiegel (Polygone), in 4 Teile zerlegt, 4 px je Rig-Einheit |

**Motive (wörtlich, nach Stilblock und Sprite-Block):**

*enemy_training_dummy* – Arkane Trainingspuppe

```text
An arcane academy training dummy, facing left: a stuffed linen body on a sturdy wooden post with a round wooden base, a simple padded round head with two stitched button eyes, two short padded arms sticking out sideways, a violet sash with small embroidered gold dots, clearly separated head, body, arms and base, readable silhouette, friendly and a bit comical, no pink, no magenta on the character.
```

*enemy_enchanted_broom* – Verzauberter Besen

```text
An enchanted living broom, facing left, hopping upright: a slender wooden handle with a slight bend, a thick bundle of golden straw bristles tied with a violet cord, two small round glowing eyes carved into the wood above the cord, a few floating dust sparkles, clearly separated handle and bristle bundle, mischievous and playful, no pink, no magenta on the character.
```

*enemy_book_wyrm* – Magischer Bücherwurm

```text
A magical book wyrm, facing left: a plump segmented worm-like creature with a body made of stacked old leather book covers and loose parchment pages as plates, a round head with big curious amber eyes and a small mouth with a dab of pale glue, a little tail of fluttering pages, soft glowing violet light between the segments, clearly separated head, body segments and tail, cute but cheeky, no pink, no magenta on the character.
```

*enemy_shadow_spirit* – Schattengeist

```text
A hovering shadow spirit, facing left: a hooded wisp of dark violet-black smoke with no legs, a tattered cloak edge fading into mist below, two glowing pale violet eyes inside the hood, two thin smoky arms with long soft fingers, clearly separated hood, cloak body and arms, eerie but age 12 friendly, no pink, no magenta on the character.
```

*enemy_frostling* – Frostling

```text
A small frost imp from a frozen fountain, facing left: a round chubby body of pale blue ice with a frosty white belly, a crown of short icicle spikes on its head, big bright cyan eyes and a cheeky grin, small stubby ice arms and feet, tiny snowflakes around it, clearly separated head, body, arms and feet, cute and cheeky, no pink, no magenta on the character.
```

*enemy_crystal_warden* – Kristallwächter

```text
A crystal warden guardian, facing left: a tall slim humanoid figure built from faceted glowing pale gold and white crystal, a helm-like crystal head with a soft warm light for a face, one arm holding a crystal shield, the other raised with a gentle healing glow, floating crystal shards around the shoulders, clearly separated head, body, arms, shield and legs, noble and protective, no pink, no magenta on the character.
```

*enemy_rune_golem* – Runengolem

```text
A heavy rune golem from an ancient archive, facing left: a broad stone colossus with massive blocky shoulders, a small square head with two glowing teal eyes, thick stone arms ending in big fists, short sturdy legs, glowing teal circles and dots carved into the stone (no letters, no script), moss in the cracks, clearly separated head, torso, arms and legs, imposing but not frightening, no pink, no magenta on the character.
```

*enemy_arcane_crystal* – Arkaner Kristall

```text
A floating arcane crystal, a tall faceted violet and pale blue gemstone hovering upright, glowing softly from within, two small orbiting shards circling it, a faint ring of light below it, clearly separated main crystal and orbiting shards, magical object, no pink, no magenta on the object.
```

## Kampf-Serienassets Teil D – Boss „The Forgotten Guardian“ (Figma, `generate_image`) – M3-C Task 24

Der Boss als gemalte, zerlegte Figur. Ausgeliefert unter `client/public/battle/enemies/forgotten_guardian/<Teil>.webp` mit Einträgen in `manifest.json`; Gelenke, Lage und Größe der Teile schreibt die Pipeline in `client/src/battle/battleArt.json` (gelesen von `client/src/battle/enemyManifest.ts`). Fehlt ein Bild oder lädt es nicht, malt `client/src/battle/enemyPaint.ts` das Teil prozedural. Alle Boss-Effekte (Erwachen aus dem Bücherregal, Runenschild-Symbol, Kristallstrahl, Urteils-Zeichen, Phasen-Zwischenspiele, Zerfall in Buchseiten) sind prozedural gezeichnet (Code in `client/src/battle/bossFx.ts`), ohne weitere Bilddateien. Bossmusik: unverändert `music/boss-draft` (Abschnitt Audio, `music.boss`) mit prozeduralem Rückfall; keine neue Erzeugung (Ruling 14/19).

- **Werkzeug:** Figma MCP `generate_image`, Modell gpt-image-2.5-flare, Datei „ARCANTIS – Kampf-Gate-Assets“ (privat, im Figma-Account des Projektinhabers), Knoten 6:2. Erzeugt vom Controller der Paketausführung, ein Aufruf, ein Versuch (Figma-AI-Credits, keine ForgeGUI-Credits). Geliefert 1024×1536 RGB auf flachem Magenta.
- **Datum:** 27.12.2026 (Erzeugung und Verarbeitung)
- **Rohbild:** `.superpowers/series-assets/raw/boss/forgotten_guardian.png` (gitignored); Versuchsprotokoll und Prompt daneben (`attempts.md`, `prompts.json`, Schlüssel `boss_forgotten_guardian`).
- **Nachbearbeitung:** `node tools/assets/battle/build-battle-assets.mjs` (Eintrag `forgotten_guardian` in `rigs`, `"raw": "series"`): freigestellt (Toleranz-Key 60–120, Despill, Kantenaufweichung 7 px), lose Buchseiten und Splitter unter 30 000 px als Inseln entfernt (die Seite vor dem Stab bleibt als eigenes, frei schwebendes Teil), Rosa-Entmischung nur an drei Polygonen (Schein des Folianten über dem Stab, arkanes Herz der Brust, Kapuzensaum) – der rosaviolette Stabschein lag nahe am Magenta und wurde ausschließlich mit dieser kostenfreien Farbkorrektur der Pipeline gesäumt (Ruling 13), keine Neuerzeugung, keine Retusche, kein Übermalen. Nicht gespiegelt: die Figur blickt bereits nach links (Stab links, Kopf nach links gewandt). Per Polygon in 8 Teile zerlegt (Kopf, Rumpf, Vorderarm, Hinterarm, Stab, schwebender Foliant, Buchseite, Beine) mit Unterlappung 26 px; der von der Seite verdeckte Stababschnitt ist im Stab-Teil per Füllpolygon aus dem Stab selbst geschlossen. Je Teil auf 6 Ausgabepixel je Rig-Einheit verkleinert (Lanczos3), WebP q82/α90, zusammen ≈ 79 KB. Höhe auf ≈ 100 Rig-Einheiten normiert; im Kampf `scale` 1,8 (größer als jeder reguläre Gegner).
- **Prompt-Aufbau:** Stilblock + Leerzeichen + Sprite-Block (beide wörtlich wie im Abschnitt „Kampf-Gate-Assets“) + Leerzeichen + Motiv; der vollständige Prompt steht unten wörtlich.
- **Prüfung (27.12.2026):** Bild in voller Größe und als Kontaktbogen der Pipeline (zusammengesetzt, mit gedrehten Gelenken, Teile einzeln auf hellem und dunklem Grund) gesichtet: keine Schrift, keine Ziffern, keine schriftähnlichen Runen auf Büchern und Seiten, kein Rahmen. Bekannte Eigenheit: die Figur steht eher frontal in Dreiviertelansicht als im reinen Profil; der Foliantenring bleibt leicht rosaviolett (gewollter Schein).

| Ausgabe (`client/public/battle/`) | Rohbild (`.superpowers/series-assets/raw/`) | Figma-Knoten | Versuche | Prompt | Verarbeitung |
|---|---|---|---|---|---|
| `enemies/forgotten_guardian/{head,torso,armL,armR,staff,tome,page,legs}.webp` | boss/forgotten_guardian.png | 6:2 | 1 | Stilblock + Sprite-Block + Motiv (vollständig unten) | freigestellt, Rosa-Entmischung an 3 Polygonen, Inseln < 30 000 px entfernt, in 8 Teile zerlegt, 6 px je Rig-Einheit |

**Prompt (wörtlich, vollständig):**

```text
Painterly digital fantasy illustration, soft visible brushwork, warm storybook atmosphere, night scene. Palette: deep midnight blue (#0B1020), royal violet (#33245E), glowing arcane violet (#8056CC), burnished gold accents (#DDB66B), warm candlelight (#FFF1CF). Light from the upper left, soft rim light, painted outlines (not hard vector lines). Original design. No text, no letters, no numbers, no writing, no runes that look like script, no logo, no watermark, no signature, no frame, no border, no UI. Not in the style of any existing game, film or artist. No gore, no blood. Single isolated character, full body, side view, centered with generous margin, plain flat #FF00FF magenta background, no ground shadow, no other objects. The Forgotten Guardian, an ancient towering sentinel of a forgotten magical archive, facing left: a tall knightly figure built from dark carved oak bookshelf panels and weathered grey stone, its broad chest is an open bookcase cavity with a softly glowing violet-gold arcane heart orb inside, shoulders formed like ornate shelf crowns with old leather-bound books wedged in them, a hooded stone head with a calm, ancient face mask and two glowing gold eyes, long arms with stone gauntlets, one hand holding a tall slim bronze staff topped by a floating closed tome, loose yellowed parchment pages drifting around its legs, gold filigree trim, dust and cobwebs, clearly separated head, torso, arms, staff and legs, majestic and solemn, boss presence, no letters or script on the books or pages, no pink, no magenta on the character.
```

## Kampf-Serienassets Teil D – Beschwörungen der Signaturzauber (Figma, `generate_image`) – M3-C Task 21

Die Beschwörungen von „Zorn des Frosttitans“ (Frosttitan), „Wächter des Weltenbaums“ (Wächter) und „Fluch der Finsternis“ (Schattenhand) als gemalte, zerlegte Figuren. „Auge des Sturms“ hat keine Beschwörung: Wolken, Blitze und Sturmwirbel zeichnet der Code (`client/src/battle/signatureFx.ts`). Ausgeliefert unter `client/public/battle/summons/<Schlüssel>/<Teil>.webp` mit Einträgen in `manifest.json`; Gelenke, Lage und Größe schreibt die Pipeline in `client/src/battle/battleArt.json` (gelesen von `client/src/battle/summonManifest.ts`). Geladen werden die Teile nur in Kämpfen einer Figur der passenden Schule (Ruling 16). Fehlt ein Bild, malt `enemyPaint.ts` das Teil prozedural.

- **Werkzeug:** Figma MCP `generate_image`, Modell gpt-image-2.5-flare, Datei „ARCANTIS – Kampf-Gate-Assets“ (privat, im Figma-Account des Projektinhabers). Erzeugt vom Controller der Paketausführung (Ruling 3), ein Versuch je Bild, 3 Aufrufe für diese Aufgabe (Figma-AI-Credits, keine ForgeGUI-Credits, kein anderer Generator). In Task 21 selbst wurde kein Generator aufgerufen. Geliefert 1024×1024 auf flachem Magenta.
- **Datum:** 26.12.2026 (Erzeugung), 27.12.2026 (Verarbeitung)
- **Rohbilder:** `.superpowers/series-assets/raw/summons/<Schlüssel>.png` (gitignored); Versuchsprotokoll und Prompts daneben (`attempts.md`, `prompts.json`, Schlüssel `summon_<Schlüssel>`).
- **Nachbearbeitung:** `node tools/assets/battle/build-battle-assets.mjs` (Einträge `frost_titan`, `world_tree_guardian`, `shadow_hand` in `rigs`, `"raw": "series"`): freigestellt (Toleranz-Key 60–120, Despill, Inseln ab 60 px, Kantenaufweichung), per Polygon in 4–5 Teile zerlegt (Unterlappung 28 px, weiche Kante 8 px), je Teil auf 5 Ausgabepixel je Rig-Einheit verkleinert (Lanczos3), WebP q82/α90. Farbsäume nur über die kostenfreie Farbkorrektur der Pipeline (Ruling 13, neue Option `demagenta`): Wächter – Magentastich in Zweigen und Blattkränzen der Krone und Schultern (Polygon) nach Braun gezogen, Stich als durchscheinender Schlüssel; Schattenhand – Magenta im Rauch auf das Violett der Palette gesenkt (Rot ≤ 0,6 × Blau), entfernter Rotanteil als Transparenz. Keine Neuerzeugung, keine Retusche, kein Übermalen. Die übrigen Ausgaben der Pipeline sind dabei byte-gleich geblieben.
- **Prompt-Aufbau:** Stilblock + Leerzeichen + Sprite-Block (beide wörtlich wie im Abschnitt „Kampf-Gate-Assets“) + Leerzeichen + Motiv; je Beschwörung per Teilstring-Vergleich geprüft, dass der gespeicherte Prompt genau `Stilblock + " " + Sprite-Block + " " + Motiv` ist.
- **Prüfung (27.12.2026):** alle drei Bilder in voller Größe und als Kontaktbogen der Pipeline (zusammengesetzt, mit gedrehten Gelenken, Teile einzeln auf hellem und dunklem Grund) gesichtet: keine Schrift, keine Ziffern, kein Rahmen. Bekannte Restfarbe: Der untere Rauch der Schattenhand bleibt kräftig violett (gewollt), die Krone des Wächters hat vereinzelt rotbraune Zweige; ein winziger violetter Punkt am Kristallhügel des Titanen (Ausschnitt-Kante).

| Ausgabe (`client/public/battle/`) | Rohbild (`.superpowers/series-assets/raw/`) | Figma-Knoten | Versuche | Prompt | Verarbeitung |
|---|---|---|---|---|---|
| `summons/frost_titan/{base,torso,head,armL,armR}.webp` | summons/frost_titan.png | 5:10 | 1 | Stilblock + Sprite-Block + Motiv | freigestellt, in 5 Teile zerlegt, 5 px je Rig-Einheit |
| `summons/world_tree_guardian/{trunk,torso,head,armL,armR}.webp` | summons/world_tree_guardian.png | 5:11 | 1 | Stilblock + Sprite-Block + Motiv | freigestellt, `demagenta` neutral (Krone, Schultern), in 5 Teile zerlegt, 5 px je Rig-Einheit |
| `summons/shadow_hand/{smoke,palm,thumb,fingers}.webp` | summons/shadow_hand.png | 5:12 | 1 | Stilblock + Sprite-Block + Motiv | freigestellt, `demagenta` violett (ganzes Bild), in 4 Teile zerlegt, 5 px je Rig-Einheit |

**Motive (wörtlich, nach Stilblock und Sprite-Block):**

*summon_frost_titan* – Frosttitan (Zorn des Frosttitans)

```text
A colossal summoned frost titan made of rough glacial ice and frozen rock, facing right, upper body rising as if from the ground, broad shoulders with jagged ice crystal spikes, a stern bearded head of frost with glowing pale blue eyes, one huge ice fist raised high, the other arm forward, clearly separated head, torso, left arm and right arm, majestic and heroic not frightening, ice blue and white, no pink, no magenta on the character.
```

*summon_world_tree_guardian* – Wächter des Weltenbaums

```text
An ancient summoned nature guardian of living wood, facing right, tall and broad, bark skin covered with moss and small glowing green flowers, a crown of leafy branches on its head, kind glowing green eyes, long arms ending in root-like fingers, legs merging into spreading roots, clearly separated head, torso, arms and legs, gentle and protective, emerald and warm brown, no pink, no magenta on the character.
```

*summon_shadow_hand* – Schattenhand (Fluch der Finsternis)

```text
A gigantic open hand made of swirling violet-black shadow smoke reaching upward, seen from the side, long elegant fingers slightly curled, glowing pale violet lines along the knuckles, the wrist dissolving into dark mist at the bottom, clearly separated palm, fingers and misty wrist, eerie but age 12 friendly, no pink, no magenta on the character.
```

## Kampf-Serienassets Teil D – Signaturzauber Himmlisch, Astral, Chronos (Figma, `generate_image`) – M3-C Task 22

Die Beschwörungen von „Ruf des Sonnenphönix“ (Sonnenphönix) und „Zerbrochene Ewigkeit“ (riesige magische Uhr) als gemalte, zerlegte Figuren, dazu zwei gemalte Effekte: Lichtfeder (Federwirbel und Sturzflug des Phönix) und Sternenfragment (Sternenfall der „Sternenkatastrophe“). „Sternenkatastrophe“ hat keine Beschwörung: Riss, Sternbild und Druckwellen zeichnet der Code (`client/src/battle/signatureAstral.ts`). Ausgeliefert unter `client/public/battle/summons/<Schlüssel>/<Teil>.webp` bzw. `client/public/battle/fx/<Name>.webp` mit Einträgen in `manifest.json`; Gelenke, Lage und Größe der Beschwörungen schreibt die Pipeline in `client/src/battle/battleArt.json`. Geladen wird alles nur in Kämpfen einer Figur der passenden Schule (Ruling 16: Beschwörungen über `SCHOOL_SUMMONS`, Effekte über `SCHOOL_FX` in `client/src/battle/assets.ts`). Fehlt ein Bild, malt `enemyPaint.ts` die Beschwörungsteile prozedural; ohne Effektbild zeichnen die Effekte einfache Formen (Ellipse bzw. Stern).

- **Werkzeug:** Figma MCP `generate_image`, Modell gpt-image-2.5-flare, Datei „ARCANTIS – Kampf-Gate-Assets“ (privat, im Figma-Account des Projektinhabers). Erzeugt vom Controller der Paketausführung (Ruling 3), ein Versuch je Bild, 4 Aufrufe für diese Aufgabe (Figma-AI-Credits, keine ForgeGUI-Credits, kein anderer Generator). In Task 22 selbst wurde kein Generator aufgerufen. Geliefert 1024×1024, Beschwörungen auf flachem Magenta, Effekte auf Schwarz.
- **Datum:** 26.12.2026 (Erzeugung), 27.12.2026 (Verarbeitung)
- **Rohbilder:** `.superpowers/series-assets/raw/summons/<Schlüssel>.png` und `raw/fx/<Name>.png` (gitignored); Versuchsprotokoll und Prompts daneben (`attempts.md`, `prompts.json`, Schlüssel `summon_sun_phoenix`, `summon_giant_clock`, `fx_star_fragment`, `fx_light_feather`).
- **Nachbearbeitung:** `node tools/assets/battle/build-battle-assets.mjs` (Einträge `sun_phoenix`, `giant_clock` in `rigs`, `fx:star_fragment`, `fx:light_feather` in `fx`, alle `"raw": "series"`). Beschwörungen: freigestellt (Toleranz-Key 60–120, Despill, Inseln, Kantenaufweichung), per Polygon in je 5 Teile zerlegt (Unterlappung 28 px, weiche Kante 8 px), auf 5 Ausgabepixel je Rig-Einheit verkleinert (Lanczos3), WebP q82/α90. Sonnenphönix zusätzlich mit „Rosa-Entmischung“ (`unmixPink`, wie beim Feuerwyrm: vom Generator in die halbtransparenten Flammenfedern gemaltes Magenta wird zu Transparenz). Uhr: `openKey` über das ganze Bild (Hintergrund auch in den von Zahnrädern umschlossenen Lücken, die nicht mit dem Rand verbunden sind, 8721 px) und `demagenta` neutral über das ganze Bild (dunkle Magentareste in den Zahnradlücken nach Grau gezogen, 2869 px; Ruling 13: kostenfreie Farbkorrektur der Pipeline); die beiden Zeiger sind freie Teile (ohne Naht, drehen sich um die Zifferblattmitte), und die neue Teiloption `fill` übermalt die Fläche unter Zeigern und Zeigerschatten im Zifferblatt per Diffusion aus den eigenen Nachbarpixeln des Zifferblatts (sonst stünden die Zeiger beim Drehen doppelt da). Das ist eine automatische Füllung aus dem Bild selbst, kein Malen und keine Neuerzeugung. Effekte: schwarzer Grund in Alpha umgerechnet (a = max(R, G, B), Farbe entmultipliert), zugeschnitten, Sternenfragment ≤ 384 px, Lichtfeder ≤ 256 px. Keine Retusche. Die übrigen Ausgaben der Pipeline sind dabei byte-gleich geblieben.
- **Prompt-Aufbau:** Beschwörungen: Stilblock + Leerzeichen + Sprite-Block (beide wörtlich wie im Abschnitt „Kampf-Gate-Assets“) + Leerzeichen + Motiv. Effekte: FX-Stilblock Himmlisch bzw. Astral (wörtlich im Abschnitt „Kampf-Gate-Assets“ neben Feuer und Eis) + Leerzeichen + FX-Block + Leerzeichen + Motiv. Je Bild per Teilstring-Vergleich gegen `prompts.json` geprüft (27.12.2026).
- **Prüfung (27.12.2026):** alle vier Bilder in voller Größe und als Kontaktbogen der Pipeline (zusammengesetzt, mit gedrehten Gelenken, Teile einzeln auf hellem und dunklem Grund) gesichtet: keine Schrift, keine Ziffern (die Uhr hat nur Zierrauten), kein Rahmen. Bekannte Restfarbe: in den Zahnradlücken der Uhr vereinzelt rötliche Schattentöne (Teil des Messings, nicht als Saum erkennbar); in der Zifferblattmitte bleibt ein schwacher Fleck der übermalten Zeigernabe.

| Ausgabe (`client/public/battle/`) | Rohbild (`.superpowers/series-assets/raw/`) | Figma-Knoten | Versuche | Prompt | Verarbeitung |
|---|---|---|---|---|---|
| `summons/sun_phoenix/{head,wingFar,tail,wingNear,body}.webp` | summons/sun_phoenix.png | 5:13 | 1 | Stilblock + Sprite-Block + Motiv | freigestellt, `unmixPink`, in 5 Teile zerlegt, 5 px je Rig-Einheit |
| `summons/giant_clock/{handMinute,handHour,pendant,dial,ring}.webp` | summons/giant_clock.png | 5:14 | 1 | Stilblock + Sprite-Block + Motiv | freigestellt, `openKey`, `demagenta` neutral, in 5 Teile zerlegt (Zeiger frei), `fill` im Zifferblatt, 5 px je Rig-Einheit |
| `fx/star_fragment.webp` | fx/star_fragment.png | 5:15 | 1 | FX-Stilblock (Astral) + FX-Block + Motiv | Schwarz → Alpha, zugeschnitten, ≤ 384 px |
| `fx/light_feather.webp` | fx/light_feather.png | 5:16 | 1 | FX-Stilblock (Himmlisch) + FX-Block + Motiv | Schwarz → Alpha, zugeschnitten, ≤ 256 px |

**Motive (wörtlich; Beschwörungen nach Stilblock und Sprite-Block, Effekte nach FX-Stilblock und FX-Block):**

*summon_sun_phoenix* – Sonnenphönix (Ruf des Sonnenphönix)

```text
A majestic golden sun phoenix, facing right, in profile with wings spread wide, body and long tail feathers of radiant white-gold flame, a slender graceful head with a small crest and bright golden eyes, clearly separated head, body, near wing, far wing and tail, heroic and warm, gold and white, no pink, no magenta on the character.
```

*summon_giant_clock* – Riesige magische Uhr (Zerbrochene Ewigkeit)

```text
A gigantic ornate floating magic clock face seen straight from the front, round dial of deep teal glass with gold filigree and no numbers and no symbols, two long golden clock hands, a ring of visible brass gears around the rim, clearly separated dial, clock hands and gear ring, magical not mechanical, teal and gold, no pink, no magenta on the object.
```

*fx_star_fragment* – Sternenfragment (Sternenkatastrophe)

```text
A falling star fragment: a small bright jagged crystal shard of starlight with a long tapering glowing trail of stardust behind it, diagonal from upper left.
```

*fx_light_feather* – Lichtfeder (Ruf des Sonnenphönix)

```text
A single glowing feather made of warm golden light, softly curved, with tiny sparkles along its edge.
```

**Klänge:** Schrei und Sturzflug des Phönix, Ticken und Glockenschlag der Uhr, himmlischer Chor, kosmischer Riss, Einschlag, Zeitstillstand und Zerspringen sind prozedural (WebAudio, `client/src/audio/cues.ts`, Ruling 14: keine Dateien, kein Generator).

## Eigene Grafiken (im Code erstellt)

| Asset | Datei | Lizenz |
|---|---|---|
| Paperdoll-Spielfigur (SVG, alle Ebenen) | `client/src/ui/Paperdoll.tsx` | wie Code |
| Richtungs-Rig der Welt-Figuren (SVG je Ansicht und Teil, prozedural aus eigenem Code erzeugt, 2026-12-14) | `client/src/game/rig/rigSvg.ts` | wie Code |
| Rangsymbole, Schulsiegel (SVG) | `client/src/ui/glyphs.tsx` | wie Code |
| Rahmen, Ecken, Buttons (SVG/CSS) | `client/src/ui/components.tsx`, `ui.css` | wie Code |
| Titel-Kreaturen, Wolken, Partikel | `client/src/app/screens/TitleBackdrop.tsx` | wie Code |
| Weltkacheln prozedural (Mauer, Geländer, Hecke; Rückfall für alle Kacheln ohne Sprite) | `client/src/game/textures.ts` | wie Code |
| Fahnen (Bildstreifen), Kreaturen (Eule, Irrlicht, Motte), Glitzer, Tropfen, Schlagschatten, Kristall-Rückfall (prozedural, 2026-12-14) | `client/src/game/textures.ts` | wie Code |
| Übungspuppe der Trainingsarena (Blockkachel `dummy`: Holzsockel, Pfahl, Querholz mit Strohbüscheln, Strohsack mit Zielscheibe; prozedural im Canvas gezeichnet, eigener Code, kein KI-Werkzeug, 2026-12-14) | `client/src/game/textures.ts` | wie Code |
| App-Icon | `client/public/icons/icon.svg` (+ gerenderte PNGs) | wie Code |
| Statussymbole des Kampfes (20 SVG-Strichzeichnungen: ein Symbol je Status aus `content/statuses.json`, Runenschild, allgemeiner Effekt; von Hand als Pfade geschrieben, kein KI-Werkzeug, 26.12.2026); Fluchtsymbol (Torbogen mit Pfeil) | `client/src/battle/icons/*.svg`, `client/src/battle/ui/SpellCard.tsx` | wie Code |
| Ersatztexturen der Kampfgrafik (Arena-Hintergrund, Boden, Kampfkreis, Kristall, Flammenzunge; Gegner- und Beschwörungsteile als Silhouetten) – gezeichnet, wenn ein Bild fehlt oder nicht lädt | `client/src/battle/assets.ts`, `client/src/battle/enemyPaint.ts` | wie Code |
| Arenathemen Teil D (Kampfkreise je Arena mit eigenen Runen aus Bögen, Ringen und Punkten; schwebendes Buch der Bibliothek; Blütenblatt des Innenhofs; Siegelkreis des Archivs; Canvas, von Hand programmiert, kein KI-Werkzeug, 26.12.2026) | `client/src/battle/arenaThemes/*.ts` | wie Code |
| Kampfeffekte der Choreografie-Engine (Runenkreis, Geschoss, Strahl, Fläche, Portal, Beschwörungssäule, Bodeneffekt, Blitz; Phaser-Grafikprimitive) | `client/src/battle/arenaFx.ts` | wie Code |
| Effekte der Signaturzauber Teil D (Arenalicht und Randschatten, Kamerafahrten, Eisboden, Kristallspitzen, Eisprisma, Sturmwolken, Blitze, Sturmwirbel, Wurzeln, Lebensenergie, Schattenriss, Schattenranken; weiche Ballen- und Vignettentextur im Canvas; Phaser-Grafikprimitive, von Hand programmiert, kein KI-Werkzeug, 27.12.2026) | `client/src/battle/signatureFx.ts`, `client/src/battle/softTextures.ts` | wie Code |
| Klänge der Signaturzauber Teil D (Frosttitan, Wächter, Schattenhand, acht Effektklänge; prozedural über Web Audio, kein KI-Werkzeug, 27.12.2026) | `client/src/audio/cues.ts` | wie Code |
| Effekte der Grund- und Zweitzauber und der vier Elementarreaktionen (Blitz, Klinge, Seelenfäden, Himmelsstrahl, Siegel, Raumwelle, Zeitkäfig, Feuerwalze, Blätter/Ranken, Splittersalve, Lichtfunken, Feuerbögen, Kristallhülle, Betäubungssterne, schwarze Sonne, Lebensraubstrom, Raumzeitspalt, Dauerpfeile; Phaser-Grafikprimitive, eigener Code, keine neuen Bilder, 27.12.2026) | `client/src/battle/spellFx.ts` | wie Code |
| Klänge der Grund- und Zweitzauber (neun Effektklänge) und eigene Klangfarben der vier Reaktionen (prozedural über Web Audio, kein KI-Werkzeug, kein Generator, 27.12.2026; Wildfeuer behält zusätzlich seine Datei) | `client/src/audio/cues.ts` | wie Code |
| Boss-Inszenierung „The Forgotten Guardian“ (Erwachen aus dem Bücherregal, Runenschild als Schulsymbol, Kristallstrahlen, Druckwellen, Phasenband, Aura, Urteilszähler und gebrochenes Siegel, Zerfall in Buchseiten; Phaser-Grafikprimitive, von Hand programmiert, kein KI-Werkzeug, 27.12.2026 – Task 24) | `client/src/battle/bossFx.ts` | wie Code |
| Ergebnis-Bildschirme (Sieg-/Niederlagenbanner, EP-Leiste, Lichtstrahl beim Stufenaufstieg; CSS, kein Bild, 27.12.2026 – Task 25); Gegner in der Welt nutzen die gemalten Kampffiguren aus `client/public/battle/enemies/` (keine neuen Bilder) | `client/src/battle/ui/BattleResult.tsx`, `battle.css`, `client/src/game/worldEnemies.ts` | wie Code |

## Audio

Titel-, Welt- und UI-Klänge werden zur Laufzeit per WebAudio synthetisiert (`client/src/audio/engine.ts`, `ambient.ts`). Seit M3-C Task 11 (26.12.2026) liegen geprüfte und gewandelte ForgeGUI-Klänge für den Kampf in `client/public/audio/` (Abschnitt „KI-generierter Klang (ForgeGUI)“ unten); jeder Kampf-Cue hat zusätzlich einen prozeduralen Rückfall (`client/src/audio/cues.ts`).

| Klang | Quelle | Herkunft |
|---|---|---|
| Titelmusik, UI-Klicks | `client/src/audio/engine.ts` | prozedural, kein Fremdmaterial (eigener Code, Oszillatoren + synthetischer Hall) |
| Prozeduraler Rückfall aller Kampf-Cues (Zauber, Gegner, Oberfläche, Reaktionen, Kampf-/Boss-/Tutorialmusik, Sieg, Niederlage, Stufenaufstieg, Übergang), 26.12.2026 | `client/src/audio/cues.ts`, `client/src/audio/combatAudio.ts` | prozedural, kein Fremdmaterial (eigener Code: Oszillatoren, selbst erzeugtes Rauschen, Hüllkurven). Nicht mit dem Ohr geprüft. |
| Gebietsmusik je Karte (Akkordthemen `hall`, `library`, `plaza`, `market`, `arena`) und Umgebungsklang (Rezepte `indoor`, `plaza`, `library`, `market`, `arena`, `hall`: gefiltertes Rauschen, Tropfen/Wasser, Wind, Glocken, Feuerknistern, fernes Stimmen-Pad), 14.12.2026 | `client/src/audio/ambient.ts` | prozedural, kein Fremdmaterial – zur Laufzeit per WebAudio aus Oszillatoren und selbst erzeugtem Rauschen synthetisiert; kein KI-Werkzeug, keine Samples, keine Aufnahmen. Nicht mit dem Ohr geprüft. |

## KI-generierter Klang (ForgeGUI) – Nutzungsrechte und Probe-Generierungen, 17.12.2026

**Status (26.12.2026, M3-C Task 11): 23 Klänge eingebunden** – 18 Soundeffekte und 5 Musikstücke aus Probe und Serie Abschnitt 1, technisch geprüft, pegelangepasst und als Opus/AAC in `client/public/audio/` (Tabelle „Eingebunden“ unten, Messbericht `docs/AUDIO_AUDIT.md`). **Nicht nach Gehör geprüft.** Nicht eingebunden: Inferno-Wirkvarianten b und c sowie die Probe „Soundeffekt Feuerzauber“. Alle übrigen Kampfklänge bleiben prozedural. Dieser Abschnitt hält außerdem fest, was zur Nutzung von ForgeGUI-Ausgaben geklärt und was offen ist (Spec `2026-12-16-m3-first-duel-design.md` §13 und §14.9).

### Tarif und Nutzungsrechte (Stand 17.12.2026, vom Projektinhaber geprüft)

| Punkt | Befund |
|---|---|
| Tarif | Der Projektinhaber hat den ForgeGUI-**Creator**-Tarif (22 $/Monat, 150.000 Credits/Monat). |
| Kommerzielle Nutzung | Die Tarifseite führt für Creator eine „Commercial License“ auf. Der Free-Tarif hat **keine** kommerziellen Rechte. |
| Eigentum an Ausgaben | Die FAQ auf der Anmeldeseite sagt: „Assets created using ForgeGUI are fully yours.“ Die **Nutzungsbedingungen enthalten keine ausdrückliche Eigentumsklausel** für Ausgaben; sie nennen bezahlte Generierungen standardmäßig privat und stellen klar, dass Veröffentlichen das Eigentum nicht überträgt. Es gilt US-Recht, der Dienst wird „AS IS“ geliefert, Zahlungen sind nicht erstattungsfähig. |
| Speicherort | Erzeugte Dateien liegen bei ForgeGUI unter **nicht erratbaren, aber öffentlich abrufbaren** Speicher-URLs (wer die URL kennt, kann abrufen). Die URLs stehen deshalb nicht im Repository. |
| Urheberrecht | Ob KI-generierte Audioausgaben urheberrechtlich schutzfähig sind, ist ungeklärt; ein garantierter Urheberrechtsschutz besteht nicht (wie bei den KI-Bildern, `KNOWN_ISSUES.md` Nr. 5). Vor einem kommerziellen Release ist eine rechtliche Prüfung nötig. |

Folgerung: Die kommerzielle Lizenz stützt sich auf Tarifseite und FAQ, nicht auf eine Klausel der Nutzungsbedingungen. Das ist ein bewusst benanntes Restrisiko. Bei jeder späteren Einbindung werden Job-ID, Datum, Prompt und Tarifstand hier eingetragen.

### Probe-Generierungen vom 17.12.2026

Status (26.12.2026): Kampfmusik, Boss-Thema (als Entwurf), Frost „Eissplitter“ und Inferno-Wirkklang **Variante a** sind eingebunden (Tabelle „Eingebunden“); Soundeffekt Feuerzauber und Inferno-Varianten b/c sind **nicht** eingebunden. Keine dieser Dateien ist mit dem Ohr geprüft.

| Probe | Dauer | Job-ID |
|---|---|---|
| Soundeffekt Feuerzauber | 2 s | `14b5bfa5-8bdf-4651-af49-48a3932b81d2` |
| Kampfmusik | 60 s | `03373a95-363a-49b6-b0e1-f02581af4660` |
| Soundeffekt Frost „Eissplitter“ | 2 s | `5a73779b-2d11-4a9c-bde1-ae08e3e7c3b0` |
| Boss-Thema (Entwurf) | 60 s | `996aeeda-145a-4077-ac3d-cd2cea80f86b` |
| Messauftrag Inferno-Wirkklang, 3 Varianten | je 1,5 s | `c301ffb4-59cb-4ecd-97cc-c481fc8d4803` |

### Serie Abschnitt 1 (freigegeben, erzeugt 17.12.2026)

Status (26.12.2026): **alle Einträge eingebunden** (Tabelle „Eingebunden“), **nicht angehört.** Prompts stehen im Ledger der Generierung bei ForgeGUI (Job-ID); alle Prompts beschreiben eigenständige Klänge ohne Bezug auf fremde Werke.

| Klang | Dauer | Job-ID |
|---|---|---|
| Musik Tutorial-Thema (Schleife) | 60 s | `494df23a-851f-449e-902a-b9a64597db31` |
| Musik Sieg-Fanfare | 12 s | `2afc0bad-962f-4281-bf7d-276a1a196ec6` |
| Musik Niederlage-Stück | 15 s | `ed2aec24-9ce0-405e-86cc-57c3e2d0c91f` |
| Inferno Treffer | 1,5 s | `516ee9f9-04c9-44bc-b252-8324d4215a37` |
| Frost Wirken / Treffer | 1,5 s | `5552e24f-8c79-4f66-8f4b-25602e801de7` / `a2c25c25-d1f8-4205-b246-28866d1d4351` |
| Tempest Wirken / Treffer | 1,5 s | `3a7f6ed5-6a4d-4172-b7b8-4590fffb8f51` / `ba7175d6-698f-4578-ab15-042613d71d95` |
| Nature Wirken / Treffer | 1,5 s | `b4dae15d-d6be-4c7f-8119-a5b952805c95` / `39f25822-e56a-487e-8763-3d1cacef38d6` |
| Umbra Wirken / Treffer | 1,5 s | `3d9f2a00-3c64-473f-8f20-d54088898275` / `0540a949-1126-4cff-8988-3cdf1c3184bc` |
| Celestial Wirken / Treffer | 1,5 s | `4b08cda2-cc8f-432b-a714-30186aece584` / `388449c0-dcda-485c-9452-2408856fd486` |
| Astral Wirken / Treffer | 1,5 s | `a07ff073-01d1-4eaa-93ff-d3a8d994c04d` / `ced46eae-0415-46a4-8641-6de95b2ec6ec` |
| Chronos Wirken / Treffer | 1,5 s | `7c0b9854-7c77-4b44-8199-902bafa50425` / `0aadf690-2aba-4954-b35b-65ca0e535b12` |
| Reaktion Wildfeuer | 2,5 s | `76879120-797f-42c9-854a-52be231de97d` |

### Eingebunden (M3-C Task 11, 26.12.2026)

Abgerufen über die vorhandenen Aufträge (**keine neue Generierung, keine Credits**), technisch geprüft mit `tools/audio/audit.mjs`, gewandelt mit `tools/audio/convert.mjs` (Zwei-Pass-`loudnorm` linear, Ziel −16 LUFS SFX / −18 LUFS Musik, True Peak ≤ −1 dBTP; Opus 64/80 kbit/s, AAC 128/112 kbit/s). Werkzeug der Erzeugung: ForgeGUI (Creator-Tarif, Stand 17.12.2026), Erzeugungsdatum 17.12.2026, Prompts im Ledger der Generierung (Job-ID). **Nicht nach Gehör geprüft** – Urteile nur nach Messwerten (`docs/AUDIO_AUDIT.md`).

Prüfwerte: Quelle (MP3, wie geliefert) LUFS / dBTP → Ausgabe Opus LUFS / dBTP · AAC LUFS / dBTP.

| Datei (`client/public/audio/`) | Quelle | Job-ID | Quelle LUFS / dBTP | Opus · AAC | Nachbearbeitung | Cue |
|---|---|---|---|---|---|---|
| `sfx/inferno-cast.ogg/.m4a` | `inferno-cast-a.mp3` | `c301ffb4-59cb-4ecd-97cc-c481fc8d4803` | −16,52 / −1,93 | −16,53 / −1,86 · −16,54 / −1,31 | Pegel linear, Anfangsstille abgeschnitten | `spell.inferno.*.cast` (alle 3 Zauber) |
| `sfx/inferno-hit.ogg/.m4a` | `inferno-hit.mp3` | `516ee9f9-04c9-44bc-b252-8324d4215a37` | −13,99 / −1,43 | −16,04 / −3,07 · −16,09 / −3,4 | Pegel linear, Anfangsstille abgeschnitten | `spell.inferno.*.hit` (alle 3 Zauber) |
| `sfx/frost-cast.ogg/.m4a` | `frost-cast.mp3` | `5552e24f-8c79-4f66-8f4b-25602e801de7` | −15,17 / −0,72 | −16,07 / −1,46 · −16,25 / −1,68 | Pegel linear, Anfangsstille abgeschnitten | `spell.frost.*.cast` (Kristallschild, Zorn des Frosttitans) |
| `sfx/frost-hit.ogg/.m4a` | `frost-hit.mp3` | `a2c25c25-d1f8-4205-b246-28866d1d4351` | −15,64 / −0,79 | −15,99 / −2,03 · −16,14 / −1,88 | Pegel linear, Anfangsstille abgeschnitten; Limiter −3 dBFS | `spell.frost.*.hit` (alle 3 Zauber) |
| `sfx/frost-eissplitter-cast.ogg/.m4a` | `probe-frost-eissplitter.mp3` | `5a73779b-2d11-4a9c-bde1-ae08e3e7c3b0` | −18,15 / −0,98 | −16,37 / −1,07 · −16,78 / −1,17 | Pegel linear, Anfangsstille abgeschnitten; Limiter −5 dBFS; Kodierer-Korrektur 0,35/0,61 dB | `spell.frost.eissplitter.cast` |
| `sfx/tempest-cast.ogg/.m4a` | `tempest-cast.mp3` | `3a7f6ed5-6a4d-4172-b7b8-4590fffb8f51` | −8,55 / +0,57 | −15,97 / −6,24 · −16,24 / −6,66 | Pegel linear, Anfangsstille abgeschnitten | `spell.tempest.*.cast` (alle 3 Zauber) |
| `sfx/tempest-hit.ogg/.m4a` | `tempest-hit.mp3` | `ba7175d6-698f-4578-ab15-042613d71d95` | −11,09 / −0,06 | −15,99 / −3,3 · −16,25 / −3,01 | Pegel linear, Anfangsstille abgeschnitten | `spell.tempest.*.hit` (alle 3 Zauber) |
| `sfx/nature-cast.ogg/.m4a` | `nature-cast.mp3` | `b4dae15d-d6be-4c7f-8119-a5b952805c95` | −20,47 / −1,11 | −18,48 / −1,1 · −17,9 / −1,11 | Pegel linear, Anfangsstille abgeschnitten; Limiter −9 dBFS; Kodierer-Korrektur 1,61/0,75 dB | `spell.nature.*.cast` (alle 3 Zauber) |
| `sfx/nature-hit.ogg/.m4a` | `nature-hit.mp3` | `39f25822-e56a-487e-8763-3d1cacef38d6` | −25,56 / −1,32 | −21,36 / −1,13 · −21,65 / −1,04 | Pegel linear, Anfangsstille abgeschnitten; Limiter −9 dBFS; Kodierer-Korrektur 0,54/0,76 dB | `spell.nature.*.hit` (alle 3 Zauber) |
| `sfx/umbra-cast.ogg/.m4a` | `umbra-cast.mp3` | `3d9f2a00-3c64-473f-8f20-d54088898275` | −12,59 / −1,51 | −16,08 / −5,1 · −16 / −5,33 | Pegel linear, Anfangsstille abgeschnitten | `spell.umbra.*.cast` (alle 3 Zauber) |
| `sfx/umbra-hit.ogg/.m4a` | `umbra-hit.mp3` | `0540a949-1126-4cff-8988-3cdf1c3184bc` | −14,67 / −1,48 | −15,96 / −2,09 · −16,13 / −2,08 | Pegel linear, Anfangsstille abgeschnitten | `spell.umbra.*.hit` (alle 3 Zauber) |
| `sfx/celestial-cast.ogg/.m4a` | `celestial-cast.mp3` | `4b08cda2-cc8f-432b-a714-30186aece584` | −15,3 / −4,31 | −16,01 / −5,46 · −16,23 / −5,38 | Pegel linear, Anfangsstille abgeschnitten | `spell.celestial.*.cast` (alle 3 Zauber) |
| `sfx/celestial-hit.ogg/.m4a` | `celestial-hit.mp3` | `388449c0-dcda-485c-9452-2408856fd486` | −19,76 / −7,61 | −15,98 / −4,15 · −17,55 / −3,37 | Pegel linear, Anfangsstille abgeschnitten; Kodierer-Korrektur 0/0,66 dB | `spell.celestial.*.hit` (alle 3 Zauber) |
| `sfx/astral-cast.ogg/.m4a` | `astral-cast.mp3` | `a07ff073-01d1-4eaa-93ff-d3a8d994c04d` | −14,95 / −4,48 | −15,99 / −4,69 · −16,25 / −5,41 | Pegel linear, Anfangsstille abgeschnitten | `spell.astral.*.cast` (alle 3 Zauber) |
| `sfx/astral-hit.ogg/.m4a` | `astral-hit.mp3` | `ced46eae-0415-46a4-8641-6de95b2ec6ec` | −23,66 / −3,91 | −15,91 / −1,39 · −16,76 / −1,35 | Pegel linear, Anfangsstille abgeschnitten; Limiter −5 dBFS; Kodierer-Korrektur 0/0,6 dB | `spell.astral.*.hit` (alle 3 Zauber) |
| `sfx/chronos-cast.ogg/.m4a` | `chronos-cast.mp3` | `7c0b9854-7c77-4b44-8199-902bafa50425` | −10,5 / −1,37 | −15,99 / −6,15 · −16,2 / −6,18 | Pegel linear, Anfangsstille abgeschnitten | `spell.chronos.*.cast` (alle 3 Zauber) |
| `sfx/chronos-hit.ogg/.m4a` | `chronos-hit.mp3` | `0aadf690-2aba-4954-b35b-65ca0e535b12` | −8,68 / −0,01 | −15,97 / −6,54 · −16,06 / −6,93 | Pegel linear, Anfangsstille abgeschnitten | `spell.chronos.*.hit` (alle 3 Zauber) |
| `sfx/reaction-wildfire.ogg/.m4a` | `reaction-wildfire.mp3` | `76879120-797f-42c9-854a-52be231de97d` | −9,53 / −1,13 | −16,01 / −6,16 · −15,99 / −7,39 | Pegel linear, Anfangsstille abgeschnitten | `reaction.wildfire` |
| `music/battle.ogg/.m4a` | `music-battle.mp3` | `03373a95-363a-49b6-b0e1-f02581af4660` | −12,98 / −0,74 | −18 / −5,18 · −18,08 / −5,07 | Pegel linear, Stille Anfang/Ende abgeschnitten | `music.battle` |
| `music/boss-draft.ogg/.m4a` | `music-boss-draft.mp3` | `996aeeda-145a-4077-ac3d-cd2cea80f86b` | −13,93 / −0,5 | −17,99 / −3,97 · −18,09 / −3,98 | Pegel linear, Stille Anfang/Ende abgeschnitten | `music.boss` (Entwurf) |
| `music/tutorial.ogg/.m4a` | `music-tutorial.mp3` | `494df23a-851f-449e-902a-b9a64597db31` | −20 / −3,69 | −18 / −2,08 · −18,04 / −1,8 | Pegel linear, Stille Anfang/Ende abgeschnitten | `music.tutorial` |
| `music/victory.ogg/.m4a` | `music-victory.mp3` | `2afc0bad-962f-4281-bf7d-276a1a196ec6` | −12,53 / −0,28 | −17,98 / −5,51 · −18,14 / −5,67 | Pegel linear, Stille Anfang/Ende abgeschnitten | `music.victory` |
| `music/defeat.ogg/.m4a` | `music-defeat.mp3` | `ed2aec24-9ce0-405e-86cc-57c3e2d0c91f` | −24,13 / −7,38 | −18 / −2,82 · −18,01 / −2,84 | Pegel linear, Stille Anfang/Ende abgeschnitten; Limiter −3 dBFS | `music.defeat` |

Zuordnung „Datei → Job-ID“ über Klangname und Dauer der Tabellen oben. Annahme: die Probe „Frost Eissplitter“ ist der **Wirkklang** von Eissplitter (nicht gehört). Inferno-Wirkklang: Variante a wegen der kleinsten nötigen Pegeländerung gewählt (`AUDIO_AUDIT.md`). Gesamtgröße der ausgelieferten Dateien: 5.636.730 Bytes (46 Dateien; der Browser lädt je Klang nur ein Format, erst bei Kampfbeginn).

### Noch zu ersetzen bzw. zu ergänzen

Prozedurale Platzhalter sind bis zum 14.01.2027 zulässig (Direktive 09). ForgeGUI Teil 2 braucht eine **erneute Freigabe** des Nutzers; bis dahin bleiben alle Cues ohne Datei prozedural.

| Cue | Stand | Was fehlt |
|---|---|---|
| `enemy.<alle 10 Gegner>.attack/hit/defeat` | prozedural | eigene Gegnerklänge (30) |
| `ui.draw`, `ui.select`, `ui.confirm`, `ui.essence_gain`, `ui.essence_spend`, `ui.exchange` | prozedural | Oberflächenklänge |
| `reaction.crystal_discharge`, `reaction.arcane_eclipse`, `reaction.spacetime_rift` | prozedural | Reaktionsklänge |
| `result.levelup`, `transition.enter` | prozedural | Stufenaufstieg, Übergang Welt→Arena |
| `summon.feuerwyrm.roar`, `summon.feuerwyrm.breath` (M3-C Task 15) | prozedural | Brüllen und Flammenatem des Feuerwyrms (Ruf des Feuerwyrms) |
| `music.boss` | Datei ist der **Entwurf** (Probe) | endgültiges Boss-Thema |
| `spell.<Signaturzauber>.*` und alle übrigen Zauber | Schuldatei (ein Wirk- und ein Trefferklang je Schule) | eigene Klänge je Zauber, vor allem für die 8 Signaturzauber |
| `spell.nature.*.cast/hit` | Datei, aber 2,5 bzw. 5,4 LU unter dem Ziel | ersetzen oder von Hand nachbearbeiten (hoher Spitzenfaktor) |
| `music.battle`, `music.tutorial`, `music.boss` | Datei, keine nahtlose Schleife (Ausblendung am Ende) | Schleifenpunkte schneiden; bis dahin 3-s-Überblendung |
| alle eingebundenen Dateien | nicht gehört | Hörprüfung durch einen Menschen |

### Kosten

- Gemessen: **ein Soundeffekt von 2 s kostet 1,979 Credits.**
- Gemessen: **ein Musikstück von 60 s kostet 2.365 Credits** (Kontostand 64.184 → 61.819).
- Gemessen: **ein Auftrag mit 3 Varianten (je 1,5 s) kostet 7.111 Credits** (61.819 → 54.708), also etwa 2.370 je Variante – Varianten sparen nichts; es wird einzeln erzeugt.
- Kontingent erneuert sich laut Konto am **14.01.2027**.
- **Kalkulation freigegeben (17.12.2026, Variante B „Baustein-Klänge“):** etwa 64 Soundeffekt-Generierungen + 5–7 Musikstücke, zusammen etwa 138.000–143.000 Credits, verteilt auf zwei Abschnitte: bis 13.01.2027 etwa 55.000 Credits (Messauftrag, 4 Musikstücke, 20 Kern-Soundeffekte), ab 14.01.2027 etwa 87.100 Credits (Signaturzauber, Gegner, Oberfläche, Reserve). Varianten pro Klang entstehen zusätzlich prozedural per WebAudio (Tonhöhe, Filter, Schichtung).

### Vorgaben für M3

- Figma ist für Grafik freigegeben (Herkunft und Prompt jedes Bilds in den Abschnitten oben).
- Für Klang ist **zwingend ein lokaler, prozeduraler WebAudio-Rückfall** für alle Zauber-, Gegner- und UI-Klänge sowie Kampf- und Bossmusik vorzusehen (Spec §14.9). Er muss auch dauerhaft genügen, falls ForgeGUI-Klänge nicht eingebunden werden.

## Schriften

| Schrift | Paket | Version | Lizenz |
|---|---|---|---|
| Cinzel | @fontsource/cinzel | 5.3.1 | SIL Open Font License 1.1 |
| Cinzel Decorative | @fontsource/cinzel-decorative | 5.3.1 | SIL Open Font License 1.1 |
| Alegreya Sans | @fontsource/alegreya-sans | 5.3.1 | SIL Open Font License 1.1 |

## Software-Abhängigkeiten (Auszug)

React 19.3 (MIT), Phaser 4.3 (MIT), Zustand 5.1 (MIT), Vite 8.4 (MIT). Entwicklungswerkzeuge (PHPUnit, PHPStan, Playwright, Vitest, ESLint) werden nicht ausgeliefert.
