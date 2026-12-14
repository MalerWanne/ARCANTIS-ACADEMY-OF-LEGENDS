# ARCANTIS – Story-Bibel

> Status: Entwurf (Konzept) – Stand M1. Nichts hiervon ist über M1 hinaus implementiert, sofern nicht ausdrücklich vermerkt.

Implementiert sind bisher nur der **Brief des Erzmagisters** und die **erste Begegnung mit
Vaelorian** (Prolog nach der Charakterwahl, `client/src/app/screens/EnterScreen.tsx`) sowie die
Ladebildschirm-Tipps. Alles Weitere ist Planung für M2–M5.

---

## 1 · Tonalität

- **Warm und staunend:** Arcantis ist ein Ort, an dem man sein möchte. Gefahr kommt von außen
  und von innen, aber die Akademie bleibt ein Zuhause.
- **Humor mit Herz:** trockene Bemerkungen, Situationskomik, liebenswerte Macken – nie Spott auf
  Kosten der Spielerin oder des Spielers.
- **Geheimnis statt Grauen:** Bedrohung wird angedeutet (Nebel, Flüstern, verschwundene Bücher),
  nicht drastisch gezeigt. Keine expliziten Verletzungen, kein Gore.
- **Geeignet ab 12 Jahren:** keine sexualisierten Inhalte, keine realen Drogen, keine
  diskriminierenden Klischees. Schurken haben nachvollziehbare Motive.
- **Respekt vor der Hauptfigur:** Der Spieler ist kein „Auserwählter ohne Zutun“ – die Magie ruft,
  aber Entscheidungen und Freundschaften machen die Legende.

## 2 · Dialogregeln

1. **Kurz:** maximal ~220 Zeichen pro Dialogbox (passt ohne Scrollen auf 667×375). Längeres in
   mehrere Boxen teilen.
2. **Anrede:** NPCs duzen die Spielerfigur; Lehrer werden von Schülern mit Titel angesprochen
   („Magistra Emberlyn“), Vaelorian mit „Erzmagister“.
3. **Name und Schule einsetzen:** `{name}`, `{school}`, `{teacher}` als Platzhalter – siehe
   implementierter Vaelorian-Dialog.
4. **Genderneutral formulieren:** die Spielerfigur wird nicht mit „er/sie“ bezeichnet; wo nötig
   Umformulierung („Der Brief hat dich gefunden“).
5. **Antwortoptionen** (max. 3): eine neugierige, eine entschlossene, optional eine humorvolle.
   Sie verändern Ton und Nebeninfo, sprengen aber keine Hauptquest.
6. **Keine Floskeln aus anderen Spielen**, keine Anspielungen auf fremde Marken.
7. **Typografie:** deutsche Anführungszeichen „…“, Gedankenstrich –, Auslassung …
8. **Stimmen:** jede Hauptfigur hat ein Sprachmerkmal (siehe §4), damit Zeilen auch ohne
   Namensschild erkennbar sind.

## 3 · Kapitel 1 „Das Erwachen“ (Arcantis, Level 1–20)

| # | Beat | Ort | Level | Inhalt |
|---|---|---|---|---|
| 1 | **Der Brief** | – | 1 | Ein versiegelter Brief von Erzmagister Vaelorian erreicht die Spielerfigur. *(implementiert)* |
| 2 | **Ankunft** | Akademieplatz | 1 | Ein Portal öffnet sich vor der Akademie, die Figur tritt heraus; Vaelorian empfängt sie vor der Eingangshalle, übergibt den Siegelbrief für Wenna und schickt sie zu ihrer Lehrkraft. *(implementiert als überspringbare Ankunftssequenz, M2)* |
| 3 | **Schulwahl / Aufnahme** | Halle der Orden | 1–3 | Aufnahme in den Orden, Begegnung mit der Lehrkraft. |
| 4 | **Begleiterin** | Akademieplatz | 3 | Liora Feywick stolpert buchstäblich in die Spielerfigur und bleibt. |
| 5 | **Rivale** | Trainingsarena | 5 | Cassian Drey fordert zum ersten Duell. |
| 6 | **Diebstahl** | Bibliothek | 6–7 | Ein versiegeltes Buch verschwindet; Dungeon „Die vergessene Bibliothek“. |
| 7 | **Spur nach unten** | Verbotener Garten → Alte Katakomben | 8–13 | Violetter Nebel, Glühpflanzen, ein Durchgang unter der Erde. |
| 8 | **Agenten des Namenlosen** | Alte Katakomben | 13–14 | Erste Begegnung mit Maskierten; Dungeon „Katakomben von Arcantis“. |
| 9 | **Wendung** | Halle der Orden | 15 | Ein Lehrer ist kompromittiert. |
| 10 | **Gefängnis** | unter den Katakomben | 17 | Dungeon „Das Gefängnis der Schatten“. |
| 11 | **Finale** | Verbotener Garten | 20 | Kapitelfinale; der Portalring regt sich – eine zweite Welt erwacht. |

**Hinweis zur Reihenfolge:** Im Plan steht die Schulwahl nach der Ankunft. In der Umsetzung von M1
wird die Schule bereits im Charakter-Editor gewählt. Beat 3 wird daher als **Aufnahmezeremonie**
erzählt (die Schule ist bekannt, der Orden heißt willkommen).

**Tutorial in M2 (Beats 2–3 und der Anfang von 6):** Ankunft und Begrüßung durch Vaelorian (`greet_vaelorian`) →
Liora erwartet die Figur in der Eingangshalle (`meet_liora`) → Meldung bei der eigenen Lehrkraft in der Halle der
Schulen (`meet_teacher`) → Siegelbrief zu Wenna Quill in die Bibliothek (`deliver_letter`) → Wennas Rätsel (`riddle`).
Liora tritt damit früher auf als in Beat 4 vorgesehen; das „Stolpern“ auf dem Akademieplatz bleibt für Kapitel 1 offen.

### 3.1 Wer ist der kompromittierte Lehrer?

Die Auflösung ist eine Autorenentscheidung für M5 und **wird hier bewusst offengelassen**. Regeln:
- Es darf nicht die Lehrkraft der eigenen Schule des Spielers sein (Zuneigung soll nicht bestraft
  werden) – die Quest wählt daher aus zwei vorbereiteten Kandidaten den passenden.
- Die Person ist **beeinflusst**, nicht von Grund auf böse; Erlösung bleibt möglich.
- Hinweise ab Beat 6 so streuen, dass ein zweites Durchspielen sie erkennbar macht.

### 3.2 Nexus-Splitter (Erinnerungsfragmente)

Freischaltbare Sammelstücke, die die Vorgeschichte erzählen (Kurztexte + Illustration).
Fundorte: Bossbeute, Rätselquests, geheime Bereiche. Geplant: 12 Splitter in Kapitel 1.
Inhalt in Bruchstücken: die Gründung der Akademie, das Zerbrechen des Nexus (siehe WORLD_LORE.md),
der Name, den der Namenlose verloren hat.

## 4 · Figuren

### Erzmagister Vaelorian
- **Rolle:** Leiter der Akademie, Absender des Briefes, Mentor.
- **Wesen:** alt, gütig, schwer zu durchschauen; weiß mehr, als er sagt, und sagt es mit
  Andeutungen. Trockener Humor.
- **Sprachmerkmal:** ruhige, vollständige Sätze, oft eine leise Pointe am Ende.
- **Porträt:** vorhanden (`assets-src/ai/portrait-vaelorian.png`).
- **Implementierter Erstdialog:**
  > „{name}. Der Brief hat dich also gefunden – das tun sie nicht bei jedem. Und du trägst die
  > Farben von {school}. {teacher} wird sich freuen … oder fürchten. Komm, die Portalhalle wartet
  > nicht gern.“
  >
  > Antworten: „Wer hat mir den Brief wirklich geschickt?“ · „Ich bin bereit.“

### Liora Feywick – Begleiterin
- **Rolle:** Mitschülerin, Begleiterin durch Kapitel 1, Tutorialstimme ohne Lehrerton.
- **Wesen:** neugierig, schnell, chaotisch-hilfsbereit, redet sich gern um Kopf und Kragen; mutiger,
  als sie selbst glaubt.
- **Schule:** wird so gewählt, dass sie die Schule des Spielers **ergänzt** (z. B. Heilung zu
  Schaden), damit Resonanz- und Koop-Ideen erklärbar sind.
- **Sprachmerkmal:** Ausrufe, Gedankensprünge, selbstironische Nachsätze („… das war jetzt nicht
  hilfreich, oder?“).

### Cassian Drey – Rivale
- **Rolle:** ehrgeiziger Mitschüler, Spiegel des Spielers.
- **Schule:** wählt sich **gegensätzlich** zur Spielerschule – konkret die Schule, die laut
  Schulen-Kreis gegen die Spielerschule stark ist (GAME_DESIGN.md §6.1).
- **Wesen:** stolz, brillant, einsam; kein Fiesling, sondern jemand mit Druck von zu Hause.
  Entwickelt im Kapitelverlauf widerwilligen Respekt.
- **Sprachmerkmal:** knapp, förmlich, spricht die Spielerfigur anfangs nur mit Nachnamen-Ersatz
  („Neuling“) an.

### Die acht Lehrkräfte

Im Spiel stehen alle acht an ihren Stationen in der Halle der Schulen (`arcantis.school_hall`, Dialoge in
`content/dialogues/<schlüssel>.json`). Die eigene Lehrkraft erkennt die Spielerfigur als Schülerin bzw.
Schüler (Knoten `own_student`, Flag `met_teacher`); die Schule prüft der Server.

| Lehrkraft | Schule | Charakterskizze |
|---|---|---|
| Magistra Emberlyn | Inferno | Ungeduldig-warm: treibt an, unterbricht, lobt aber laut und ehrlich. „Was brennt, lebt doppelt.“ |
| Meister Cryon | Frost | Trocken-geduldig: wenige Worte, trockener Humor, wartet, bis man selbst draufkommt. „Geduld ist die kälteste Klinge.“ |
| Professor Voltrix | Tempest | Sprunghaft-begeistert: springt von Idee zu Idee, steckt mit seiner Freude an. „Ein Herzschlag. Ein Donner.“ |
| Hüterin Sylvara | Nature | Ruhig-mütterlich: spricht leise, nimmt sich Zeit, misstraut Eile. „Jede Wurzel kennt den Weg.“ |
| Magister Nocthar | Umbra | Spöttisch-leise: höflich, unheimlich genau, mit leisem Spott; oft verdächtigt, selten schuldig. „Im Dunkel sieht man klarer.“ |
| Priesterin Aurelia | Celestial | Förmlich-gütig: gemessene Worte, strenge Form, echte Wärme dahinter. „Wer leuchtet, führt.“ |
| Seher Astrion | Astral | Rätselhaft-abwesend: schaut durch einen hindurch, antwortet mit Bildern und Gegenfragen. „Die Sterne lügen nie – sie verschweigen nur.“ |
| Chronist Aevar | Chronos | Pedantisch-humorvoll: korrigiert Zeitangaben auf die Sekunde, lacht über die eigenen Witze. „Jeder Augenblick ist eine Entscheidung.“ |

### Weitere Figuren
- **Bibliothekarin Wenna Quill** – verleiht Bücher nur gegen ein Rätsel und verliert nicht gern
  (bereits in einem Ladebildschirm-Tipp erwähnt). Questgeberin der Bibliothek.

### Der Namenlose
- **Rolle:** Antagonist im Hintergrund von Kapitel 1; erscheint nie vollständig, nur durch Agenten,
  Botschaften und Nebel.
- **Konzept:** eine Macht, die ihren Namen – und damit ihren Platz in der Welt – verloren hat und
  ihn über die Splitter des Nexus zurückgewinnen will. Spiegelt das Thema „Wer bin ich?“ der
  Akademiejahre.
- **Agenten:** maskierte Gestalten in grauen Mänteln, sprechen im Chor, nennen einander nur „Echo“.
- Der Brief warnt bereits: „Nicht jede Macht, die dich ruft, ist dein Verbündeter.“

### Nexus-Splitter
Fragmente des zerbrochenen Weltennexus, die Erinnerungen speichern. Sammelobjekt (§3.2) und
Handlungsmotor: Der Namenlose sucht sie, Vaelorian hütet sie.

## 5 · Der Brief (implementierter Text)

Quelle: `client/src/app/content.ts` (`LETTER`). Er erscheint als Pergament nach dem Öffnen eines
versiegelten Umschlags mit der Aufschrift „An {name}, zu Händen“.

> Zukünftige Legende,
>
> die Magie hat dich erwählt. Die Tore von Arcantis stehen dir offen.
>
> Doch sei gewarnt: Nicht jede Macht, die dich ruft, ist dein Verbündeter.
>
> Das Schicksal unserer Welten liegt bald in deinen Händen.
>
> – Erzmagister Vaelorian

Anmerkung: Die Anrede war ursprünglich „Junger Magier,“ und wurde für Genderneutralität (Dialogregel 4) auf „Zukünftige Legende,“ geändert.

## 6 · Ladebildschirm-Tipps (implementiert)

Die acht Tipps aus `LOADING_TIPS` mischen Spielhinweise und Weltgefühl (Arkane Energie, Resonanz,
Konstellationen, Verbotener Garten, Wenna Quill, Schulen-Kreis, die acht Welten, Kontosicherheit).
Neue Tipps folgen derselben Regel: ein Satz Spielwissen **oder** ein Satz Atmosphäre, max. 2 Sätze.
Hinweis: Einige Tipps beschreiben Kampfmechaniken, die erst mit M3 existieren.
