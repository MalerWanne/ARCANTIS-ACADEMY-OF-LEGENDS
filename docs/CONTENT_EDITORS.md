# Content-Editoren

> Status: Planungsdokument – Stand M1. **Nicht implementiert.** Umsetzung geplant für **M8 „Control Center“**. Der Ordner `content/` und `admin/` existieren, sind aber leer.

## Implementiert (M1)

Nur Vorstufen:

- Datengetriebene Definitionen in `shared/data/*.json` (Ränge, Berechtigungen, Schulen, Charakteroptionen), gemeinsam gelesen von TypeScript (`shared/src/data.ts`) und PHP (`Domain/Content/SharedData`). Änderungen erfolgen heute per Git und Deployment.
- Serverseitige Validierung gegen diese Daten (z. B. Schule und Erscheinung beim Charakteranlegen).
- Berechtigungen `content.edit` (Game Master) und `content.publish` (kritisch, nur über Betreiber) existieren bereits im Katalog.
- Tabelle `feature_flags` existiert, wird aber noch nicht genutzt.

Es gibt keine JSON-Schemas, keinen Validator, keine Editoren, keine Versionstabellen.

## Geplant (M8)

### Editoren (visuell, im Control Center)
| Editor | Inhalt |
|---|---|
| Zauberkarte | Schule, Kosten (Energie/Mana), Seltenheit, Effektbausteine, Illustration, Budget-Anzeige |
| Gegner / Boss | Werte je Level, Deck, KI-Profil, Bossphasen |
| NPC | Porträt, Platzierung, Dialogeinstieg |
| Quest / Dialog | Knotengraph (Bedingungen, Antworten, Belohnungen) |
| Loot-Tabelle | Gewichtungen, Garantien |
| Gegenstand | Slot, Werte, Seltenheit, Bindung |
| Dungeon | Räume, Begegnungen, Belohnungen |
| Welt/Placement | Platzierung auf einer Kartenvorschau (Tiled-JSON-Grundlage) |

### Keine frei ausführbaren Code-Felder
Inhalte bestehen ausschließlich aus **validierten Bausteinen** mit festem Schema – z. B. Kartenwirkungen aus `damage`, `heal`, `dot`, `hot`, `shield`, `ward`, `sigil`, `curse`, `drain`, `summon`, `cleanse`, `counter`, `modify_duration`, `energy`, `draw`, jeweils mit Ziel, Werten, Dauer und Bedingung. Es gibt keine Skript-, Formel- oder HTML-Felder, die auf dem Server oder im Client ausgeführt würden. Freitexte werden als Text behandelt (React-Escaping, serverseitige Längenprüfung).

### Workflow

```
Entwurf → Validierung → Vorschau → Review → Veröffentlichung → (Rollback)
```

1. **Entwurf** – speichern jederzeit möglich (`content.edit`); Eintrag in `content_versions` mit Status `draft`, Autor und `schema_version`.
2. **Validierung** – JSON-Schema (gemeinsam für Editor, Importer und CI) plus Fachregeln, z. B. Stat-Budget je Level, Referenzen existieren, keine Zyklen im Dialoggraph.
3. **Vorschau** – Kartenrender, Dialogdurchlauf, Testkampf in einer Sandbox mit derselben PHP-Kampf-Engine (`sim`), ohne Wirkung auf echte Spieler.
4. **Review** – optional zweite Person (per Feature-Flag aktivierbar); Kommentare am Entwurf.
5. **Veröffentlichung** – nur mit `content.publish`; die freigegebene Version wird in die Laufzeittabellen (`spells`, `items`, `npcs`, `quests`, …) materialisiert; Audit-Eintrag mit Begründung.
6. **Rollback** – vorherige Version erneut materialisieren; ebenfalls auditiert.

### Versionierung und laufende Sitzungen
- Tabellen `content_entities` (Typ, Schlüssel, Status) und `content_versions` (Version, Daten-JSON, Schema-Version, Autor, Zustand, Veröffentlichungszeit).
- Laufende Kämpfe und Quests **pinnen** die Version, mit der sie gestartet wurden (z. B. `spell_version_id`). Eine Veröffentlichung verändert nie einen laufenden Kampf.

### Schema-Validierung
- JSON-Schemas in `shared/` als einzige Quelle; TS-Typen werden daraus generiert, PHP validiert mit einem kleinen eigenen Validator (keine Laufzeitabhängigkeit).
- CI prüft alle Content-Dateien in `content/` gegen ihre Schemas.
- Ein CLI-Import (`content:import`, geplant) nutzt denselben Validator.

### Sicherheit
- Uploads (Editor-Grafiken): MIME-Sniffing, Re-Encoding über GD, Größenlimit, Speicherung unter `storage/uploads/` außerhalb des DocumentRoots, Auslieferung über Controller.
- Jede Veröffentlichung/Rollback im Audit-Log; `content.publish` ist kritisch und nur vom Betreiber vergebbar.
