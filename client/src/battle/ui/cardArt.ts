// Kartenillustrationen (ab Task 14): gemalte Bilder unter /battle/cards/<spellKey>.webp, welche es gibt, schreibt die
// Kampf-Pipeline (tools/assets/battle) in battleArt.json. Ohne Bild bleibt die Illustrationsfläche mit Schulsymbol.
import battleArt from '../battleArt.json';

const AVAILABLE: ReadonlySet<string> = new Set(battleArt.cards);

/** Adresse der Illustration eines Zaubers oder null (keine geliefert). */
export function cardArtUrl(spellKey: string): string | null {
  return AVAILABLE.has(spellKey) ? `/battle/cards/${spellKey}.webp` : null;
}
