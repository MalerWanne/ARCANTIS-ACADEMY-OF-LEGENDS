# ARCANTIS – Weltenlore

> Status: Entwurf (Konzept). Nichts hiervon ist implementiert, sofern nicht ausdrücklich vermerkt (Gebiete: §2.1.1).

Implementiert ist von der Welt bisher nur, was im Titelbildschirm (Nachtansicht der Akademie),
in den Ladebildschirm-Illustrationen (Bibliothek, Verbotener Garten), in den Ladebildschirm-Tipps
und in den begehbaren Karten (§2.1.1) sichtbar ist.

---

## 1 · Kosmologie in einem Absatz

Einst verband der **Nexus**, ein Gewebe aus reiner Magie, acht Welten wie Speichen eines Rades.
Durch ihn floss Magie gleichmäßig, und die acht Grundströme – Feuer, Eis, Sturm, Natur, Schatten,
Licht, Kosmos und Zeit – hielten einander im Gleichgewicht. Vor langer Zeit zerbrach der Nexus.
Seine Bruchstücke, die **Nexus-Splitter**, verstreuten sich über die Welten und tragen seitdem
Erinnerungen in sich. Die Welten verloren den Kontakt zueinander und „schliefen ein“. Nur eine
blieb wach: **Arcantis**, wo die Gründer eine Akademie um den letzten intakten Portalring bauten.

> Ladebildschirm-Tipp (implementiert): „Der Ring über der Portalhalle verbindet acht Welten.
> Sieben davon schlafen noch.“

Warum der Nexus zerbrach, ist das zentrale Geheimnis der Reihe und wird über die Nexus-Splitter
schrittweise erzählt (STORY_BIBLE.md §3.2). Der **Namenlose** steht damit in Verbindung.

## 2 · Arcantis – die erste Welt

Eine Inselstadt auf Klippen über einem nächtlichen Meer, gekrönt von der **Akademie der Legenden**:
Türme aus hellem Stein mit Goldkuppeln, ein Kristall auf dem höchsten Turm, Fenster voller
Kerzenlicht, schwebende Laternen, und über allem ein großer, fast stets sichtbarer Mond.
Die Stadt ist um die Akademie gewachsen – Händler, Handwerker und Familien der Schüler wohnen hier.

**Grundgefühl:** abendliche Wärme, Staunen, das leise Summen von Magie in allem. Bei Nacht leuchten
die Fenster; im Verbotenen Garten glimmen Pflanzen; unter der Stadt liegen ältere, dunklere Gänge.

### 2.1 Gebiete (Kapitel 1, Level 1–20)

| Gebiet | Funktion | Highlights |
|---|---|---|
| Portalhalle | Weltportale (gesperrt → Teaser) | animierte Portalringe |
| Akademieplatz | Hub, Brunnen, Questgeber, Event-Bühne | öffentliche Instanz (Spieler sichtbar) |
| Halle der Orden | 8 Schulräume mit Lehrern | Schulquests, Zauberlehrer |
| Bibliothek | Story, Rätselquests, Dungeon „Die vergessene Bibliothek“ | schwebende Bücher |
| Marktplatz | Händler, Bank, Auktionshaus (M9), Reisender Händler | |
| Trainingsarena | Tutorialkampf, Trainingspuppen, PvP-Duelle | |
| Wohnviertel | Housing-Eingang (M9), Nebenquests | |
| Verbotener Garten | Lvl 8–14, Gegner, Kapitelfinale, geheimer Bereich | Nebel, Glühpflanzen |
| Alte Katakomben | Lvl 12–20, Dungeon „Katakomben von Arcantis“ | dynamisches Licht |

Alpha-Zusatz: Dungeon 3 **„Das Gefängnis der Schatten“** unter den Katakomben (Kapitelende).
Technisch ist jede Karte eine Tiled-JSON-Datei mit Metadaten (Portale, Spawns, Licht, Props, Fahnen),
erzeugt von `tools/content/build-maps.mjs`; NPC-Platzierungen stehen in `content/npcs.json`.

### 2.1.1 Umgesetzter Stand (M2 Quality): zehn Gebiete

Implementiert sind sieben begehbare Karten und drei **sichtbar versperrte** Bereiche. Die „Halle der
Orden“ heißt im Spiel **Halle der Schulen**.

| Karte (Schlüssel) | Verbindungen | Versperrt (Barriere-Portal) | Inhalt heute |
|---|---|---|---|
| Portalhalle (`arcantis.portal_hall`) | vorne → Eingangshalle | zwei schlafende Weltportale (Runenbögen): „Andere Welten folgen nach Kapitel 1.“ | Portalring |
| Eingangshalle (`arcantis.entrance_hall`) | hinten links → Halle der Schulen, hinten rechts → Bibliothek, rechts vorne → Akademieplatz, vorne → Portalhalle | – | Gründerstatue, Kristalle, Säulen, Liora (gleich hinter dem Tor vom Platz) |
| Halle der Schulen (`arcantis.school_hall`) | vorne → Eingangshalle | – | acht Stationen an der Rückwand (Fahne in Schulfarbe, Pult, farbiges Runenfeld), auf jedem Runenfeld die Lehrkraft der Schule |
| Akademieplatz (`arcantis.plaza`) | Fassade im Westen → Eingangshalle, Arenabogen → Trainingsarena, Markttor → Marktplatz | Runenwand → **Verbotener Garten** | Startpunkt `arrival` (Ankunftssequenz), davor Vaelorian; Brunnen, Cassian, Mirela |
| Bibliothek (`arcantis.library`) | vorne → Eingangshalle | verschlossene Tür → **Katakomben-Eingang** | Regale, Orrery, Wenna |
| Marktplatz (`arcantis.market`) | vorne → Akademieplatz | verschlossenes Tor → **Wohnviertel** | vier Stände (Tränke, Bücher), Laternen, Pflanzinsel – Händlerfunktionen folgen später |
| Trainingsarena (`arcantis.arena`) | Arenabogen → Akademieplatz | – | Kampffläche im Geländerring, Sternbild-Runen, Fahnen aller acht Schulen – Kämpfe folgen mit M3 |

**Versteckter Raum (Task 12):** Das **Stille Archiv** (`arcantis.quiet_archive`) liegt hinter einer Regalnische in der
Rückwand der Bibliothek. Der Durchgang führt in eine echte Karte, bleibt aber serverseitig zu („Die Rückwand dieser Nische
klingt hohl, doch sie gibt nicht nach …“), bis die Entdeckung „Das Buch, das nicht nachgibt“ gefunden ist; vorher zeigt
der Client dort weder Wegweiser noch Knopf noch Minimap-Zeichen. Im Archiv: Lesepult mit einem Tagebuch ohne Namen,
ein kalter Kristall, ein kleineres Orrery.

**Entdeckungen (Task 12):** `content/discoveries.json` verteilt 13 Bücher, Inschriften, Kristalle, Aussichtspunkte und
Geheimnisse über alle begehbaren Karten (Funkeln am Ort, Knopf „Lesen“ bzw. „Untersuchen“, Lesefenster im Buchstil).
Die Texte erzählen in Andeutungen weiter: getilgte Gründernamen, acht Quellen, die zu einer wurden, ein Tagebuch aus der
Nacht, in der der Nexus zerbrach („Einer von uns hat seinen [Namen] schon verloren“ – Bezug zum Namenlosen), Wennas
fehlendes „versiegeltes Register der Gründer“ (Vorbereitung für Beat 6). Funde geben keine Belohnung; der Zähler ist
Grundlage für spätere Erfolge.

Versperrte Bereiche zeigen ein Schild „versperrt“; wer hineinlaufen will, erhält vom Server den Text
„Dieser Bereich öffnet sich mit Kapitel 1 (Meilenstein M5).“ Sie verlangen die Flags
`chapter1.garden`, `chapter1.residential`, `chapter1.catacombs` (Weltportale: `chapter1.complete`),
die heute kein Code setzt; da hinter ihnen noch keine Karte liegt, bleiben sie serverseitig auch mit
Flag geschlossen.

### 2.2 Ortsbeschreibungen

- **Portalhalle:** runde Kuppelhalle; im Zentrum der große Ring mit acht Toren. Ein Tor (Arcantis)
  leuchtet, sieben sind mit Raureif-artigem Schlaf überzogen und zeigen bei Annäherung ein
  schemenhaftes Bild ihrer Welt.
- **Akademieplatz:** Brunnen mit einer Statue der Gründer, deren Gesichter verwittert sind (Absicht –
  Story-Hook). Questbrett, Event-Bühne, Tauben, die gelegentlich aufleuchten.
- **Halle der Orden:** langer Säulengang, acht Türen in Schulfarben, jedes Zimmer eingerichtet nach
  der Lehrkraft (Uhrenwände bei Chronist Aevar, Gewächshaus bei Hüterin Sylvara …).
- **Bibliothek:** mehrstöckig, Bücher schweben selbstständig zurück in die Regale; eine verbotene
  Abteilung hinter einer Tür, die Fragen stellt. Hüterin: Wenna Quill.
- **Marktplatz:** Laternengirlanden, Stände mit Tränken, Stoffen und Zauberstabrohlingen; der
  Reisende Händler erscheint zu wechselnden Zeiten.
- **Trainingsarena:** offenes Halbrund mit Konstellationskuppel; die Sternbilder über der Arena
  bestimmen den Feldeffekt im Kampf (COMBAT_SYSTEM.md §5).
- **Wohnviertel:** schiefe Fachwerk-Turmhäuschen, Gärten, Katzen mit zu vielen Meinungen.
- **Verbotener Garten:** von hohen Mauern umgeben, Nebel, biolumineszente Pflanzen, steinerne
  Bögen. Wird der Nebel violett, ist etwas nicht in Ordnung.
- **Alte Katakomben:** Gänge aus der Gründerzeit, Fackeln, die nur bei Bewegung zünden, versiegelte
  Grabkammern früherer Erzmagister.

## 3 · Die acht Welten

Arcantis ist ausgearbeitet. Die übrigen sieben sind **vorläufige Platzhalter** – Namen und
Kurzkonzepte sind eigene Erfindungen und können sich bis zur Umsetzung (frühestens Kapitel 2,
nach der Alpha) ändern. Jede Welt ist einem der acht Magieströme besonders nah, ohne dass dort
nur eine Schule vorkommt.

| # | Welt | Status | Nähe zu | Kurzkonzept |
|---|---|---|---|---|
| 1 | **Arcantis** | ausgearbeitet (Kapitel 1) | alle acht im Gleichgewicht | Inselstadt mit der Akademie um den letzten wachen Portalring. |
| 2 | **Emberhal** | vorläufig | Feuer | Vulkanische Schmiedestädte auf erkalteten Lavaterrassen; Feuerglas statt Fenster. |
| 3 | **Glazmark** | vorläufig | Eis | Gletscherklöster, in deren Eis Erinnerungen eingefroren sind. |
| 4 | **Sturmkrone** | vorläufig | Sturm | Schwebende Felsinseln, verbunden durch Blitzbrücken; Luftschiffhäfen. |
| 5 | **Verdantis** | vorläufig | Natur | Ein Wald, so groß wie ein Kontinent; Städte in Baumkronen, wandernde Haine. |
| 6 | **Nachtmoor** | vorläufig | Schatten | Ein Land ohne Sonnenaufgang, erleuchtet von Laternenpilzen; Händler der Geheimnisse. |
| 7 | **Sonnenzinne** | vorläufig | Licht | Weiße Terrassenstadt um einen Leuchtturm, der einst den Nexus erhellte. |
| 8 | **Horologia** | vorläufig | Zeit / Kosmos | Eine Uhrwerkstadt am Rand des Sternenmeeres, in der Zeit an manchen Orten rückwärts läuft. |

Hinweis: Astral und Chronos teilen sich vorläufig eine Welt (Horologia), weil Arcantis selbst
keinem einzelnen Strom zugeordnet ist. Sollte eine neunte Welt nötig werden, erhält Astral eine
eigene; alternativ wird Arcantis offiziell der Astral-Strom zugeschrieben (Entscheidung offen).
Alle Weltnamen sind vor Verwendung auf Marken- und Namenskonflikte mit bestehenden Spielen zu prüfen.

## 4 · Magiesystem

### 4.1 Grundprinzip
Magie ist eine Strömung, die durch alles fließt. Zauberer **lenken** sie; sie erschaffen sie nicht.
Ein Zauber braucht zwei Dinge:
- **Arkane Energie** – die momentane Sammlung im Zauberer, wächst mit Konzentration (im Kampf: pro
  Runde). Spielmechanisch: Kosten pro Karte, +1 je Runde, max. 10.
- **Mana** – die eigene Ausdauer über einen ganzen Ausflug hinweg. Spielmechanisch: Pool für den
  gesamten Kampf/Run; begrenzt starke Zauber.

### 4.2 Die acht Ströme und ihre Orden

| Orden | Strom | Lore | Spielprofil |
|---|---|---|---|
| Inferno | Feuer | Feuer ist Leidenschaft, die Raum nimmt. Inferno-Magier lernen zuerst, ihre Flamme **nicht** zu entzünden. | Explosiver Schaden, Verbrennung, Flächenschaden |
| Frost | Eis | Eis bewahrt. Frost ist die Kunst des Wartens, des Schützens und des richtigen Moments. | Hohe Lebenspunkte, Schilde, Kontrolle |
| Tempest | Sturm | Sturm ist Freiheit und Gefahr zugleich – Energie, die sich in einem Augenblick entlädt. | Burst-Schaden, kritische Treffer, Kettenblitze |
| Nature | Natur | Alles Lebendige ist verbunden; Natur-Magier hören zu, bevor sie wirken. | Heilung, Regeneration, Gruppenunterstützung |
| Umbra | Schatten | Schatten ist nicht böse – er ist das, was übrig bleibt, wenn man genau hinsieht. | Lebensraub, Flüche, Schwächung |
| Celestial | Licht | Licht wärmt und zeigt den Weg; wer es trägt, trägt Verantwortung. | Gruppenverstärkung, Reinigung, Schutz |
| Astral | Kosmos | Die Sterne erzählen Muster. Astral-Magier formen Illusionen aus Möglichkeiten. | Illusionen, kosmische Angriffe, Kombinationen |
| Chronos | Zeit | Zeit ist kein Fluss, sondern ein Gewebe. Chronos-Magier ziehen an einzelnen Fäden. | Verzögerte Effekte, Zeitmanipulation, Kontrolle |

### 4.3 Gleichgewicht der Ströme
Seit dem Zerbrechen des Nexus stehen die Ströme in einem Kreis gegenseitiger Spannung: Jeder Strom
kann einen anderen überwinden und wird von einem dritten überwunden (Schulen-Kreis,
GAME_DESIGN.md §6.1 – Vorschlag). Die Akademie lehrt diesen Kreis nicht als Rangordnung, sondern als
Grund, warum Orden zusammenarbeiten müssen.

### 4.4 Siegel, Bannkreise, Resonanz, Konstellationen (Lore)
- **Siegel** sind eingeprägte Runen, die einen bevorstehenden Zauber „vorspannen“.
- **Bannkreise** sind Schutzkreise gegen genau einen Strom.
- **Resonanz** entsteht, wenn mehrere Zauber desselben Stroms aufeinanderfolgen – die Strömung
  „schwingt nach“. Deshalb trainieren Orden gemeinsam.
- **Konstellationen:** Über Arenen ist die Strömung dünn; die Sternbilder darüber färben sie.
  Ein Sternbild wie der „Glutmond“ begünstigt Feuer und dämpft Eis.

Mechanik: siehe COMBAT_SYSTEM.md (geplant M3).

## 5 · Gesellschaft der Akademie

- **Erzmagister** leitet die Akademie; acht **Lehrkräfte** führen die Orden.
- Schüler gehören einem Orden an, besuchen aber Kurse aller Orden (Erklärung für Nebenschulen).
- Ränge der Schülerschaft (Lore-Titel, nicht zu verwechseln mit den öffentlichen Kontorängen):
  Novize → Adept → Erwachter → (spätere Kapitel) Meister, Legende.
- Rivalität zwischen Orden ist erwünscht – Feindschaft nicht. Duelle sind sportlich geregelt.
