# ARCANTIS – Academy of Legends · Game Design Document

> Status: Entwurf (Konzept) – Stand M1. Nichts hiervon ist über M1 hinaus implementiert, sofern nicht ausdrücklich vermerkt.

Verwandte Dokumente: [STORY_BIBLE.md](STORY_BIBLE.md) · [WORLD_LORE.md](WORLD_LORE.md) ·
[COMBAT_SYSTEM.md](COMBAT_SYSTEM.md) · [BALANCING.md](BALANCING.md) · [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) ·
[ART_DIRECTION.md](ART_DIRECTION.md)

---

## 1 · Vision

**Fantasy-Versprechen:** Du bist Schüler einer lebendigen Magierakademie und wirst zur Legende.
Jeder Kampf ist ein kleines, taktisches Zauberkartenduell mit spektakulärer Inszenierung.

ARCANTIS ist ein eigenständiges, mobil-first Fantasy-MMORPG mit rundenbasiertem Kartenkampf. Es ist
im Genre von Magierschul-Kartenkampf-MMOs angesiedelt, übernimmt aber **keine** Namen, Figuren,
Zauber, Grafiken oder Texte bestehender Spiele. Schulen, Welt, Figuren und Kampfmechaniken
(Arkane Energie, Resonanz, Konstellationen, Siegel/Bannkreise) sind eigene Entwürfe.

**Leitwerte**

| Wert | Bedeutung im Design |
|---|---|
| Staunen | Die Akademie fühlt sich bewohnt und magisch an; jede neue Zone zeigt etwas Neues. |
| Klarheit | Spieler wissen jederzeit, was als Nächstes zu tun ist und warum. |
| Respekt vor Zeit | Kurze Sessions bringen echten Fortschritt; kein Zwang zum Grind. |
| Fairness | Kein Pay-to-win; der Server ist die einzige Regelinstanz. |
| Gemeinschaft | Koop wird belohnt (Resonanz über Gruppenmitglieder), nicht erzwungen. |

**Zielgruppe:** ab 12 Jahren, Gelegenheits- bis Kernspieler, primär Smartphone im Querformat,
gleichwertig Tablet und Desktop-Browser (PWA; native Builds später in M11).

## 2 · Core Loop

```
Erkunden → Quest annehmen → Kampf (2–4 Min.) → Beute / XP
    ↑                                              ↓
neues Gebiet  ←  Deck & Ausrüstung verbessern  ←──┘
```

- **Kurzschleife (Minuten):** ein Kampf – Karte wählen, Ressourcen abwägen, Runde auflösen.
- **Mittlere Schleife (eine Session):** eine Questkette oder ein Dungeonabschnitt, ein Level- oder
  Ausrüstungsschritt.
- **Lange Schleife (Wochen):** Kapitel abschließen, Schulmeisterschaft, neue Welten (ab Kapitel 2).

## 3 · Session-Design

- **Ziel mobil:** 10–20 Minuten mit sinnvollem Fortschritt (mindestens ein abgeschlossenes Questziel).
- **Orientierung jederzeit** (geplant, HUD ab M2):
  - Quest-Tracker mit aktuellem Ziel und Pfeil/Pfad,
  - Leiste „Nächster Meilenstein“ (z. B. „Level 6: neuer Zauber, Verbotener Garten“),
  - Zähler „Freunde online“, Event-Banner.
- **Unterbrechbarkeit:** Kämpfe sind serverseitig gespeichert; nach Verbindungsabbruch wird der
  vollständige Zustand wiederhergestellt (siehe COMBAT_SYSTEM.md §8). Rundentimer laufen weiter,
  verpasste Runden werden als „Passen“ gewertet – nie als Niederlage.
- **Kein Login-Zwang:** keine täglichen Pflicht-Belohnungen, die bei Verpassen verfallen.

## 4 · Progression 1–20 (Alpha)

Grundregel: **Jedes Level schaltet mindestens eine Sache frei** (Zauber, Kartenslot, Gebiet,
Ausrüstungsstufe, Beruf oder Kosmetik). Die XP-Kurve liegt serverseitig als Tabelle in
`system_settings` – keine Formel-Multiplikatoren, damit Balancing ohne Code-Änderung möglich ist.

| Level | Freischaltung (Entwurf) | Gebiet / Story |
|---|---|---|
| 1 | Startdeck (6 Karten der eigenen Schule), Trainingsarena | Portalhalle, Ankunft |
| 2 | Kartenslot 7, Akademieplatz-Quests | Akademieplatz |
| 3 | 2. Schulzauber, Halle der Orden | Schulquests, Begleiterin Liora |
| 4 | Ausrüstungsstufe I (Zauberstab, Robe) | Marktplatz |
| 5 | Kartenslot 8, erstes Siegel | Rivale Cassian, erstes Duell |
| 6 | Bibliothek, Rätselquests | Diebstahl in der Bibliothek |
| 7 | Bannkreis-Karte, Kosmetik: Schulumhang | Dungeon „Die vergessene Bibliothek“ |
| 8 | Verbotener Garten (Lvl 8–14) | Spur verdichtet sich |
| 9 | Kartenslot 9, Nebenschule wählbar (1 Zauber) | |
| 10 | Ausrüstungsstufe II, Titel „Novize des Ordens“ | Zwischenboss |
| 11 | Beruf (Vorschau, Umsetzung M9) | |
| 12 | Alte Katakomben (Lvl 12–20) | Spur in die Katakomben |
| 13 | Kartenslot 10, 3. Schulzauber | Agenten des Namenlosen |
| 14 | Kosmetik: Siegelring | Dungeon „Katakomben von Arcantis“ |
| 15 | Ausrüstungsstufe III, zweites Siegel | Wendung: ein Lehrer ist kompromittiert |
| 16 | 2. Nebenschul-Zauber | |
| 17 | Kartenslot 11 | Dungeon „Das Gefängnis der Schatten“ |
| 18 | Schul-Meisterzauber (Teil 1) | |
| 19 | Kartenslot 12, Kosmetik: Aura | |
| 20 | Schul-Meisterzauber (Teil 2), Titel „Erwachter“ | Kapitelfinale im Verbotenen Garten |

Die genauen Freischaltungen werden in M4/M5 mit dem Content festgelegt; die Tabelle ist ein
Strukturvorschlag.

## 5 · Anti-Grind-Regeln

1. **Questketten liefern ~70 % der XP**, Kämpfe außerhalb von Quests den Rest.
2. **Gegnerdichte** so bemessen, dass kein Gebiet zum Farmen zwingt, um die nächste Story-Stufe
   zu erreichen.
3. **Respawn-Schutz:** kurze Schonfrist nach Niederlage und nach Gebietswechsel.
4. **Keine Wartezeit-Timer** für Kernfortschritt (Level, Story, Schulzauber).
5. **Kein Energiesystem**, das Spielzeit begrenzt.
6. **Beute mit Schutz vor Pech:** garantierte Questbelohnungen; Zufallsbeute mit Pity-Zähler (Konzept, M5).

## 6 · Die acht Magieschulen (Orden)

Die Daten sind verbindlich und kommen aus `shared/data/schools.json` (implementiert; im
Charakter-Editor wählbar).

| Schule | Element | Lehrer/in | Rollenprofil | Motto |
|---|---|---|---|---|
| **Inferno** | Feuer | Magistra Emberlyn | Explosiver Schaden, Verbrennung, Flächenschaden | „Was brennt, lebt doppelt.“ |
| **Frost** | Eis | Meister Cryon | Hohe Lebenspunkte, Schilde, Kontrolle | „Geduld ist die kälteste Klinge.“ |
| **Tempest** | Sturm | Professor Voltrix | Burst-Schaden, kritische Treffer, Kettenblitze | „Ein Herzschlag. Ein Donner.“ |
| **Nature** | Natur | Hüterin Sylvara | Heilung, Regeneration, Gruppenunterstützung | „Jede Wurzel kennt den Weg.“ |
| **Umbra** | Schatten | Magister Nocthar | Lebensraub, Flüche, Schwächung | „Im Dunkel sieht man klarer.“ |
| **Celestial** | Licht | Priesterin Aurelia | Gruppenverstärkung, Reinigung, Schutz | „Wer leuchtet, führt.“ |
| **Astral** | Kosmos | Seher Astrion | Illusionen, kosmische Angriffe, Kombinationen | „Die Sterne lügen nie – sie verschweigen nur.“ |
| **Chronos** | Zeit | Chronist Aevar | Verzögerte Effekte, Zeitmanipulation, Kontrolle | „Jeder Augenblick ist eine Entscheidung.“ |

### 6.1 Schulen-Kreis (Vorschlag, nicht implementiert)

Jede Schule ist gegen genau eine Schule stark und gegen genau eine andere verwundbar (8er-Zyklus).
`schools.json` enthält diesen Zyklus **noch nicht**; der folgende Ring ist ein Designvorschlag und
muss in M4 per Simulation bestätigt werden (siehe BALANCING.md §3).

```
Inferno → Frost → Tempest → Nature → Umbra → Astral → Chronos → Celestial → (Inferno)
  „A → B“ = A ist stark gegen B
```

| Schule | stark gegen | Begründung | verwundbar gegen |
|---|---|---|---|
| Inferno | Frost | Glut schmilzt Eis und Schilde | Celestial |
| Frost | Tempest | Kälte lässt den Sturm erstarren | Inferno |
| Tempest | Nature | Der Sturm entwurzelt, Blitze unterbrechen Heilung | Frost |
| Nature | Umbra | Wachstum heilt Verfall, Regeneration kontert Lebensraub | Tempest |
| Umbra | Astral | Im Dunkel zerfallen Illusionen | Nature |
| Astral | Chronos | Die Sterne sind älter als jede Zeitlinie | Umbra |
| Chronos | Celestial | Die Zeit lässt jedes Licht verblassen, Verstärkungen laufen ab | Astral |
| Celestial | Inferno | Reinigung löscht Verbrennungen | Chronos |

### 6.2 Schulwahl

- **Implementiert (M1):** Wahl im Charakter-Editor, direkt oder über ein Schulquiz mit fünf Fragen
  (`client/src/app/content.ts`, `QUIZ`/`scoreQuiz`). Die erste genannte Schule einer Antwort zählt
  2 Punkte, weitere je 1; Gleichstände entscheidet die spätere Frage.
- **Geplant (M4):** Nebenschule ab Level 9 (begrenzte Zauberauswahl), Schulmeisterschaft.

## 7 · Soziales (geplant, M6/M9)

- Öffentliche Instanzen à max. 24 Spieler, Freunde-/Gruppenpriorität bei der Zuweisung.
- Freunde, Chat (Kanäle, Filterstufen, Standard „streng“), Gruppen 2–4 für Koop-Kämpfe.
- **Resonanz über Gruppenmitglieder** belohnt abgestimmte Schulen (COMBAT_SYSTEM.md §4).
- Gilden mit eigenem, vom Staff-Berechtigungssystem getrenntem Rechtesystem (M9).
- PvP-Duelle 1v1 in der Trainingsarena (M9).
- Minderjährigenschutz: Privatnachrichten standardmäßig nur unter Freunden, Meldefunktion überall.

## 8 · Monetarisierung – Haltung

- **Kein Pay-to-win.** Nichts, was Kampfwerte, Kartenstärke, XP-Tempo im Kampf oder Siegchancen
  verbessert, ist käuflich.
- Der öffentliche Rang **Premium** ist ausschließlich **Kosmetik und Komfort**. Heute implementiert
  ist genau ein Komfortvorteil: zusätzliche Charakterplätze
  (`character.slots` = 3, `character.slots.premium_bonus` = 2, serverseitig konfigurierbar).
- Denkbar (nicht entschieden): kosmetische Roben/Auren, zusätzliche Bankfächer, Housing-Dekoration.
- Kein Zufallskauf (Lootboxen) gegen Echtgeld – auch mit Blick auf die Zielgruppe ab 12.
- Ein Bezahlmodell ist **nicht implementiert**.

## 9 · Öffentliche Ränge

Genau sechs, fest (keine Ränge anlegbar): **Game Master, Game Assistent, Helper, BETA TESTER,
Premium, Spieler** – Daten in `shared/data/ranks.json`, Darstellung in DESIGN_SYSTEM.md §6.
Rang (Anzeige) und Berechtigungen sind getrennte Ebenen.

## 10 · Implementierungsstand

| Bereich | Stand |
|---|---|
| Titelbildschirm (animierte Nachtszene, Menü, Neuigkeiten/Mitwirkende/Einstellungen) | **implementiert (M1)** |
| Ladebildschirm mit echtem Ladefortschritt und Tipps | **implementiert (M1)** |
| Registrierung, Login, Logout (Session, CSRF, Rate-Limit) | **implementiert (M1)** |
| Charakter-Editor: Paperdoll-Vorschau, 9 Aussehensfelder, Schulwahl + Quiz, Name | **implementiert (M1)** |
| Charakterauswahl und Löschen mit Namensbestätigung, Slot-Limit | **implementiert (M1)** |
| Prolog: versiegelter Brief des Erzmagisters + Dialog mit Vaelorian | **implementiert (M1)** |
| Begehbare Akademie, Bewegung, NPCs, Tutorial | **implementiert (M2)** – Ankunftssequenz auf dem Akademieplatz, Tutorial Vaelorian → Liora → eigene Lehrkraft → Bibliothek → Rätsel |
| Kampfsystem, Karten, Gegner-KI | geplant (M3) |
| Alle acht Schulen spielbar, Inventar, Deckbuilder | geplant (M4) |
| Kapitel 1 vollständig (Quests, Dungeons, Bosse) | geplant (M5) |
| Multiplayer, Chat, Gruppen | geplant (M6) |
| Haustiere, Reittiere, Housing, Berufe, Handel, Gilden, PvP | geplant (M9) |

Nach dem Prolog („Zur Akademie reisen“) beginnt die Welt mit der **Ankunftssequenz** (Abblende, Funken, Portal,
Kamerafahrt über die Fassade zum Eingang, Erscheinen der Figur, Begrüßung durch Vaelorian). Sie ist jederzeit
überspringbar (Knopf „Überspringen“ oder Escape) – Vaelorians Begrüßung folgt trotzdem –, setzt danach das Flag
`arrival_seen` und wird nie wieder erzwungen. Bei reduzierter Bewegung entfallen Partikel und Kamerafahrten.
Der tagesaktuelle Status steht in `docs/PROGRESS.md`.
