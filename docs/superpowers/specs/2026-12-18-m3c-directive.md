# ARCANTIS – M3-C DEVELOPMENT DIRECTIVE · THE SPECTACLE OF MAGIC

> Wortlaut der Nutzer-Direktive vom 18.12.2026 (bindend für M3-C, ergänzt `2026-12-16-m3-first-duel-design.md`; bei Widerspruch gilt diese Direktive).

Ich akzeptiere den Abschluss von M3-B grundsätzlich.

Die serverseitige Kampf-Engine bildet jetzt das Fundament für das wichtigste visuelle Gameplay-Erlebnis von ARCANTIS.

Erstelle als Nächstes den vollständigen M3-C-Umsetzungsplan zur Freigabe.

Bewahre sämtliche bisherigen Funktionen aus M0 bis M3-B.

Arbeite auf dem bestehenden Branch claude/m3-the-first-duel auf Basis des Commits f2b5686.

Der Pull Request #1 bleibt weiterhin offen.

## 01 | TECHNISCHE RESTARBEITEN

Behebe vor der vollständigen Kampfintegration:

- Festhängende Charaktere bei beschädigten Kampfzuständen.
- Fehlende Kampfereignisse für Immunitäten.
- Fehlende Kampfereignisse für ausgefallene angekündigte Bossangriffe.
- Die dokumentierten offenen Test- und Dokumentationskorrekturen.

Entwickle eine sichere, nachvollziehbare Möglichkeit, beschädigte Kampfzustände aufzulösen, ohne regulären Charakterfortschritt zu verlieren.

Verwende dafür keine unkontrollierten administrativen Hintertüren.

Führe nach diesen Änderungen erneut die vollständige Regression aus, einschließlich Playwright.

## 02 | BALANCING-QUALITÄT

Die simulierten Siegquoten sind grundsätzlich akzeptabel.

Überprüfe jedoch, ob die sehr niedrige Trefferwahrscheinlichkeit der normalen Bossangriffe das Spielgefühl verschlechtert.

Der Boss soll aufgrund seiner Taktiken und Mechaniken herausfordernd sein, nicht aufgrund ständig verfehlender Angriffe.

Untersuche alternative Balancing-Möglichkeiten:

- Unterschiedliche Angriffsstärken.
- Schulabhängige Resistenzen.
- Anpassung von Lebenspunkten.
- Schildmechaniken.
- Begrenzte Schadensspitzen.
- Angepasste Boss-KI.

Bewahre dabei die vereinbarte maximale Differenz zwischen den Magieschulen.

Elementarresistenzen müssen einen tatsächlichen spielerischen Nutzen besitzen. Prüfe deshalb, ob ausgewählte Gegner bereits elementare statt ausschließlich neutrale Angriffe erhalten können, ohne das bisherige Balancing erheblich zu verschlechtern.

Unterscheide bei Combat Recovery weiterhin zwischen einem tatsächlich abgebrochenen Kampf und einer regulär gewonnenen Begegnung nach einer Netzwerkunterbrechung.

Belohnungen dürfen weder dupliziert werden noch aufgrund einer technisch bedingten Wiederverbindung unfair verloren gehen.

## 03 | CINEMATIC COMBAT EXPERIENCE

M3-C muss aus der serverseitigen Kampf-Engine ein hochwertiges, vollständig spielbares und visuell beeindruckendes Fantasy-Kampfsystem machen.

Der Spieler soll erleben:

1. Einen Gegner in der Welt entdecken.
2. Den Gegner herausfordern.
3. Einen magischen Kampfkreis erscheinen sehen.
4. Eine atmosphärische Kamerafahrt erleben.
5. Die Kampfarena betreten.
6. Zauberkarten ziehen.
7. Einen Zauberspruch auswählen.
8. Ein Ziel bestimmen.
9. Eine spektakuläre Beschwörung erleben.
10. Treffer, Heilung und Statuseffekte unmittelbar wahrnehmen.
11. Einen epischen Sieg feiern.
12. Nahtlos in die Spielwelt zurückkehren.

Das Kampfsystem darf nicht wie eine gewöhnliche Website mit Karten und Schadenszahlen aussehen.

## 04 | HIGH-END BATTLE ARENA

Entwickle die vier geplanten Kampfarenen:

- Akademie-Trainingsarena
- Bibliothek der Geheimnisse
- Verzauberter Innenhof
- Stilles Archiv

Jede Arena benötigt eine eigene visuelle Atmosphäre.

Implementiere:

- Animierte magische Kampfkreise.
- Leuchtende Runen.
- Individuelle Beleuchtung.
- Magische Umgebungsanimationen.
- Tiefenwirkung.
- Schwebende Kristalle.
- Dynamische Schatten entsprechend dem Grafikprofil.
- Individuelle Kampfpositionen.
- Lebendige Spieler- und Gegneranimationen.

Nutze das vorhandene Designsystem „Arkane Buchmalerei“.

Die Arena muss sich wie ein eigener magischer Ort anfühlen.

## 05 | SPELL CARD EXPERIENCE

Alle 24 Zauberkarten benötigen eine hochwertige Darstellung.

Jede Karte erhält:

- Individuelle Illustration.
- Eigenes Schulsymbol.
- Seltenheitsrahmen.
- Zaubernamen.
- Essenzkosten.
- Manakosten.
- Schadens- oder Heilungswert.
- Trefferwahrscheinlichkeit.
- Zieltyp.
- Effektsymbole.
- Verständliche Detailbeschreibung.

Implementiere:

- Animiertes Kartenziehen.
- Fächerförmige Kartenhand.
- Kartenvergrößerung.
- Flüssige Kartenauswahl.
- Leuchtende Auswahlrahmen.
- Zielmarkierungen.
- Deaktivierung nicht nutzbarer Karten mit verständlicher Begründung.
- Kontrolliertes Austauschen von Karten gemäß dem genehmigten Design.

Die Karten sollen wie hochwertige digitale Fantasy-Sammelkarten wirken.

Keine gewöhnlichen Standardbuttons als endgültiges Kartendesign.

## 06 | THE EIGHT SIGNATURE SPELLS

Die acht Signaturzauber haben höchste visuelle Priorität.

**Inferno – Ruf des Feuerwyrms:** Ein glühendes Portal öffnet sich. Ein mächtiger Feuerwyrm steigt empor, brüllt und entfesselt einen gewaltigen Flammenatem.

**Frost – Zorn des Frosttitans:** Der Boden gefriert. Ein gigantischer Frosttitan erhebt sich aus Eiskristallen und entfesselt einen gewaltigen Angriff.

**Tempest – Auge des Sturms:** Dunkle Wolken, elektrische Entladungen und ein mächtiger magischer Sturm erfüllen die Arena.

**Nature – Wächter des Weltenbaums:** Ein uralter Naturwächter wird aus magischen Wurzeln beschworen. Die Arena wird von grüner Lebensenergie erfüllt.

**Umbra – Fluch der Finsternis:** Die Arena verdunkelt sich. Eine gigantische Schattenhand erhebt sich aus einem Portal und entfesselt dunkle Magie.

**Celestial – Ruf des Sonnenphönix:** Ein majestätischer goldener Phönix erscheint zwischen Lichtstrahlen und magischen Federn.

**Astral – Sternenkatastrophe:** Ein kosmischer Riss öffnet sich. Sterne, Fragmente und magische Energie stürzen in die Arena.

**Chronos – Zerbrochene Ewigkeit:** Eine gigantische magische Uhr erscheint. Zahnräder und Zeitfragmente schweben durch die Arena, bevor das Zifferblatt zerbricht.

Jeder Signaturzauber muss eine eigenständige Choreografie besitzen.

Die Zaubersprüche müssen sich in ihrer Bewegung, Inszenierung, Kameraführung und Wirkung unterscheiden.

Einfache Partikelkreise oder unterschiedlich eingefärbte Standardanimationen sind als endgültige Signaturzauber nicht akzeptabel.

## 07 | LEBENDIGE GEGNER

Verwende das geplante Teile-Rigging für die Gegner.

Jeder Gegner benötigt:

- Leerlaufanimation.
- Atmung oder Schweben.
- Angriffsanimation.
- Zauberanimation.
- Sichtbare Trefferreaktion.
- Reaktion auf Heilung.
- Sichtbare Statuseffekte.
- Niederlagenanimation.

Der Forgotten Guardian benötigt darüber hinaus:

- Cinematische Vorstellung.
- Eigene Kampfmusik.
- Individuelle Phasenanimationen.
- Sichtbare Schildmechaniken.
- Animierte Kristallbeschwörung.
- Deutliche Ankündigung des Urteils der Ewigkeit.
- Spektakuläre Niederlagenanimation.

## 08 | COMBAT EVENT VISUALIZATION

Sämtliche serverseitigen Kampfereignisse müssen visuell nachvollziehbar sein.

Dazu gehören:

- Schaden.
- Heilung.
- Kritische Treffer.
- Verfehlte Angriffe.
- Immunitäten.
- Absorbierter Schaden.
- Schildzerstörung.
- Statuseffekte.
- Elementarreaktionen.
- Essenzgewinn.
- Essenzverbrauch.
- Bossphasen.
- Angekündigte Angriffe.
- Abgebrochene Angriffe.

Verwende individuelle Animationen, verständliche Symbole und hochwertige visuelle Rückmeldungen.

Der Client darf dabei niemals eigenständig Kampfwerte verändern oder zusätzliche Kampfereignisse erfinden.

## 09 | SOUND UND MUSIK

Verwende die bereits mit ForgeGUI generierten Audiodateien.

Prüfe:

- Dateiintegrität.
- Geeignetes Format.
- Lautstärkepegel.
- Störgeräusche.
- Schleifenübergänge.
- Kompatibilität mit mobilen Browsern.
- Tatsächliche Zuordnung zu den Zaubern.

Integriere bereits verfügbare Sounds vollständig.

Bis das nächste Credit-Kontingent am 14.01.2027 verfügbar ist, darfst du hochwertige prozedurale Übergangslösungen für fehlende Sounds verwenden.

Dokumentiere klar, welche Audiodateien noch ersetzt werden müssen.

Verbrauche keine zusätzlichen kostenpflichtigen Credits ohne Freigabe.

Die restliche Implementierung darf nicht aufgrund fehlender Audiodateien pausieren.

## 10 | MOBILE PERFORMANCE

Die Kämpfe müssen primär für mobile Geräte optimiert werden.

Berücksichtige:

- Kleine Displays.
- Touch-Steuerung.
- Safe Areas.
- Unterschiedliche Seitenverhältnisse.
- Speicherverbrauch.
- Grafikprofile.
- Reduzierte Bewegungen.
- Kurze Animationen.
- Animationsgeschwindigkeit.
- Unterbrechungen durch App-Wechsel.
- Netzwerkunterbrechungen.
- Wiederverbindung mitten im Kampf.

Alle Effekte müssen die vorhandenen Grafikprofile Niedrig, Hoch und Ultra respektieren.

Die reduzierte Effektqualität darf die Verständlichkeit der Kampfmechaniken nicht verschlechtern.

## 11 | DESIGN QUALITY GATE

Erstelle vor der vollständigen Asset-Produktion einen repräsentativen visuell spielbaren Ausschnitt mit:

- Einer vollständigen Kampfarena.
- Einer animierten Spielerfigur.
- Einem animierten Gegner.
- Einer hochwertigen Kartenhand.
- Einem gewöhnlichen Angriffszauber.
- Einem Schutzzauber.
- Einer spektakulären Signaturbeschwörung.
- Trefferfeedback.
- Soundeffekten.

Lege aussagekräftige Screenshots und möglichst eine kurze Bildschirmaufnahme dieses tatsächlichen Spielablaufs vor.

Der visuelle Stil muss konsistent sein, bevor alle übrigen Zauber und Gegner umgesetzt werden.

Nutze die vorhandenen UI/UX-, Game-Development- und Design-Skills sowie die spezialisierten Subagents.

## 12 | TESTING UND ABNAHME

Erstelle vollständige End-to-End-Tests für:

- Kampfstart aus der Spielwelt.
- Arenenübergang.
- Kartenauswahl.
- Zielauswahl.
- Zauberanimation.
- Visualisierung von Statuseffekten.
- Elementarreaktionen.
- Sieg.
- Niederlage.
- Flucht.
- Wiederverbindung.
- Gleichzeitige und wiederholte Requests.
- Fehlerhafte Assets.
- Reduzierte Grafikqualität.
- Mobile Bildschirmgrößen.

Bewahre sämtliche bisherigen Funktionen und Testergebnisse.

Die sechs offiziellen Spielränge bleiben unverändert: Game Master, Game Assistent, Helper, BETA TESTER, Premium, Spieler.

Erstelle nach Abschluss ein vollständiges Review mit tatsächlichen Screenshots, Testergebnissen, Performance-Messungen und dokumentierten offenen Punkten.

## Nächster Auftrag

Erstelle jetzt den vollständigen M3-C-Plan zur Freigabe. Arbeite anschließend in überprüfbaren Teilpaketen.

Unser Ziel ist nicht einfach ein funktionierendes Kartenspiel. Unser Ziel ist ein magisches Rollenspiel, bei dem jeder Zauberspruch ein Erlebnis ist.

*The engine is complete. Give magic a soul. – ARCANTIS – THE SPECTACLE OF MAGIC.*
