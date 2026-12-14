import { useState } from 'react';
import { RANKS, SCHOOLS, RARITIES, defaultAppearance, type Appearance } from '@shared/data';
import { Button, EnergyGems, Field, Frame, InventorySlot, NpcDialog, RankBadge, ResourceBar, SchoolSigil, SpellCard, Tooltip } from '../ui/components';
import { Paperdoll } from '../ui/Paperdoll';

const PALETTE = [
  ['Midnight Abyss', '#0B1020'], ['Royal Arcane', '#33245E'], ['Mystic Violet', '#8056CC'], ['Ancient Gold', '#DDB66B'],
  ['Celestial Light', '#FFF1CF'], ['Arcane Cyan', '#59CBE8'], ['Crimson Magic', '#B63754'], ['Emerald Essence', '#3BAA82'],
] as const;

const SAMPLE_LOOKS: { school: (typeof SCHOOLS)[number]['key']; look: Appearance }[] = [
  { school: 'inferno', look: { ...defaultAppearance(), hair: 'tousled', hairColor: 'copper', robeColor: 'crimson', skin: 's3', eyeColor: 'amber' } },
  { school: 'frost', look: { ...defaultAppearance(), body: 'slender', hair: 'long', hairColor: 'white', robeColor: 'midnight', skin: 's1', eyes: 'calm', eyeColor: 'blue', face: 'long' } },
  { school: 'nature', look: { ...defaultAppearance(), body: 'sturdy', hair: 'curls', hairColor: 'black', robeColor: 'emerald', skin: 's6', outfit: 'traveler', eyes: 'wide', eyeColor: 'green', face: 'round' } },
  { school: 'chronos', look: { ...defaultAppearance(), body: 'small', hair: 'bun', hairColor: 'teal', robeColor: 'ochre', skin: 's4', outfit: 'scholar', eyes: 'sly', eyeColor: 'gold', face: 'heart' } },
  { school: 'umbra', look: { ...defaultAppearance(), hair: 'mohawk', hairColor: 'violet', robeColor: 'slate', skin: 's8', outfit: 'apprentice', eyes: 'sharp', eyeColor: 'violet', face: 'angular' } },
  { school: 'celestial', look: { ...defaultAppearance(), hair: 'braid', hairColor: 'blonde', robeColor: 'ivory', skin: 's2', eyes: 'bright', eyeColor: 'cyan', face: 'freckled' } },
];

/** Interne Übersicht aller Gestaltungsbausteine (nur Entwicklung, noindex). */
export function DesignPage() {
  const [hp] = useState(1240);
  return (
    <main className="ds">
      <header className="ds-head">
        <h1 className="ds-logo">ARCANTIS</h1>
        <p>Designsystem „Arkane Buchmalerei“ – Bausteine für Spiel, Menüs und Control Center.</p>
      </header>

      <Frame title="Farbpalette">
        <ul className="ds-palette">
          {PALETTE.map(([name, hex]) => (
            <li key={hex}><span style={{ background: hex }} /><strong>{name}</strong><code>{hex}</code></li>
          ))}
        </ul>
      </Frame>

      <Frame title="Typografie">
        <div className="ds-type">
          <p className="ds-type-logo">Academy of Legends</p>
          <h1>Die Tore von Arcantis</h1>
          <h2 style={{ position: 'static', transform: 'none' }}>Kapitel I · Das Erwachen</h2>
          <p className="ds-body">Zukünftige Legende, die Magie hat dich erwählt. Doch sei gewarnt: Nicht jede Macht, die dich ruft, ist dein Verbündeter. – Fließtext in Alegreya Sans, Überschriften in Cinzel, Logo in Cinzel Decorative.</p>
        </div>
      </Frame>

      <div className="ds-grid">
        <Frame title="Schaltflächen" variant="panel">
          <div className="ds-row">
            <Button>Spielen</Button>
            <Button variant="secondary">Einstellungen</Button>
            <Button variant="danger">Charakter löschen</Button>
            <Button variant="ghost">Abbrechen</Button>
            <Button busy>Verbinde …</Button>
            <Button size="sm" variant="secondary">Klein</Button>
          </div>
        </Frame>
        <Frame title="Eingaben" variant="panel">
          <div className="ds-stack">
            <Field label="E-Mail-Adresse" type="email" placeholder="du@beispiel.de" />
            <Field label="Passwort" type="password" error="Das Passwort muss mindestens 10 Zeichen lang sein." />
          </div>
        </Frame>
      </div>

      <Frame title="Öffentliche Ränge">
        <div className="ds-row">{RANKS.map((r) => <RankBadge key={r.key} rank={r.key} />)}</div>
        <div className="ds-row" style={{ marginTop: 12 }}>{RANKS.map((r) => <RankBadge key={r.key} rank={r.key} size="sm" />)}</div>
        <div className="ds-row" style={{ marginTop: 12 }}>{RANKS.map((r) => <RankBadge key={r.key} rank={r.key} size="lg" />)}</div>
      </Frame>

      <Frame title="Die acht Orden">
        <ul className="ds-schools">
          {SCHOOLS.map((s) => (
            <li key={s.key}><SchoolSigil school={s.key} size={64} /><strong>{s.name}</strong><span>{s.element}</span></li>
          ))}
        </ul>
      </Frame>

      <Frame title="Charakter-Paperdoll">
        <ul className="ds-dolls">
          {SAMPLE_LOOKS.map(({ school, look }) => <li key={school}><Paperdoll appearance={look} school={school} /></li>)}
        </ul>
      </Frame>

      <div className="ds-grid">
        <Frame title="Zauberkarten" variant="panel">
          <div className="ds-row ds-cards">
            <SpellCard name="Höllenwyrm" school="inferno" art="/art/card-inferno-hoellenwyrm-512.webp" energy={7} mana={45} kind="Flächenangriff" accuracy={75} rarity="legendary" text="Fügt allen Gegnern 420–520 Feuerschaden zu und verbrennt sie für 3 Runden." />
            <SpellCard name="Funkenschlag" school="inferno" energy={1} mana={5} kind="Einzelangriff" accuracy={80} rarity="common" text="Fügt einem Gegner 70–90 Feuerschaden zu." />
          </div>
        </Frame>
        <Frame title="Werte & Inventar" variant="panel">
          <div className="ds-stack">
            <ResourceBar kind="health" value={hp} max={1500} label="Lebenspunkte" />
            <ResourceBar kind="mana" value={88} max={140} label="Mana" />
            <ResourceBar kind="xp" value={3420} max={5000} label="Erfahrung" />
            <EnergyGems value={6} />
            <div className="ds-row">
              {RARITIES.map((r) => <Tooltip key={r.key} label={r.name}><InventorySlot rarity={r.key} label={r.name} /></Tooltip>)}
              <InventorySlot label="Leerer Platz" />
            </div>
          </div>
        </Frame>
      </div>

      <Frame title="Dialog">
        <NpcDialog speaker="Erzmagister Vaelorian" title="Leiter der Akademie" portrait="/art/portrait-vaelorian-256.webp"
          text="Ah, da bist du ja. Der Brief hat dich also gefunden – das tun sie nicht bei jedem. Komm, die Portalhalle wartet nicht gern."
          choices={[{ label: 'Wer hat mir den Brief geschickt?', onSelect: () => undefined }, { label: 'Ich bin bereit.', onSelect: () => undefined }]} />
      </Frame>
    </main>
  );
}
