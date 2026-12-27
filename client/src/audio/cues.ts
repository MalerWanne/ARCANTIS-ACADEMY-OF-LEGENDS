// Klang-Hinweise (Cues) des Kampfes: je Schlüssel optional eine Datei (ForgeGUI, geprüft und gewandelt, siehe
// docs/AUDIO_AUDIT.md) und immer ein prozeduraler WebAudio-Rückfall. Reine Daten, keine WebAudio-Aufrufe.
// Dateien liegen unter client/public/audio/<file>.ogg (Opus) und .m4a (AAC, Safari); `file` ist ohne Endung.
// Schlüssel der Zauber, Gegner und Reaktionen wie in content/spells, content/enemies.json, content/reactions.json
// (cues.test.ts prüft die Vollständigkeit gegen den Content).

export type SchoolCue = 'inferno' | 'frost' | 'tempest' | 'nature' | 'umbra' | 'celestial' | 'astral' | 'chronos';
export type UiCue = 'draw' | 'select' | 'confirm' | 'essence_gain' | 'essence_spend' | 'exchange';
export type MusicCue = 'battle' | 'boss' | 'victory' | 'defeat' | 'tutorial';
/** Klänge einer Beschwörung aus einem Spielerzauber (Choreografie-Schritt `sfx`, z. B. Brüllen des Feuerwyrms). */
export type SummonSound = 'roar' | 'breath' | 'smash' | 'rise' | 'lash' | 'grasp' | 'cry' | 'dive' | 'tick' | 'toll';
/** Prozedurale Effektklänge der Signaturzauber ohne Beschwörung bzw. für Arenaeffekte (Choreografie-Schritt `sfx`). */
export type SpellFxSound = 'frost.freeze' | 'frost.shatter' | 'tempest.thunder' | 'tempest.wind' | 'nature.roots' | 'nature.bloom' | 'umbra.rift' | 'umbra.curse'
  | 'celestial.choir' | 'astral.rift' | 'astral.impact' | 'chronos.freeze' | 'chronos.shatter'
  // Grund- und Zweitzauber (Task 23): kurze, leise Klangfarben je Schule.
  | 'inferno.blaze' | 'frost.tinkle' | 'tempest.crackle' | 'nature.rustle' | 'umbra.slash' | 'umbra.whisper'
  | 'celestial.chime' | 'astral.twinkle' | 'chronos.tick';

export type CueKey =
  | `spell.${string}.cast` | `spell.${string}.hit`
  | `enemy.${string}.attack` | `enemy.${string}.hit` | `enemy.${string}.defeat`
  | `ui.${UiCue}`
  | `reaction.${string}`
  | `summon.${string}.${SummonSound}`
  | `spellfx.${SpellFxSound}`
  | `music.${MusicCue}`
  | 'result.levelup'
  | 'transition.enter';

/**
 * Prozeduraler Klang: Oszillator (oder Rauschen) mit Tonhöhenverlauf, Tiefpass und Hüllkurve; `notes` spielt
 * mehrere Töne nacheinander (Halbtöne relativ zu `freq`, Abstand `step` s). Musik: `chords` (Halbtöne relativ zu
 * `freq`) je `step` s, bei `loop` endlos.
 */
export interface ProceduralSpec {
  wave: OscillatorType | 'noise';
  /** Grundfrequenz in Hz. */
  freq: number;
  /** Endfrequenz (gleitend), ohne Angabe gleichbleibend. */
  freqEnd?: number;
  /** Dauer eines Tons in s. */
  dur: number;
  /** Spitzenpegel (linear, ≤ 0,5). */
  gain: number;
  /** Tiefpass-Grenzfrequenz in Hz. */
  filter?: number;
  notes?: number[];
  chords?: number[][];
  step?: number;
  loop?: boolean;
}

export interface CueDef {
  file?: string;
  procedural: ProceduralSpec;
  bus: 'sfx' | 'music';
}

/** Zauberschlüssel je Schule (content/spells/<schule>.json). */
export const SPELLS: Record<SchoolCue, readonly string[]> = {
  inferno: ['inferno.glutfunke', 'inferno.flammensturm', 'inferno.ruf_des_feuerwyrms'],
  frost: ['frost.eissplitter', 'frost.kristallschild', 'frost.zorn_des_frosttitans'],
  tempest: ['tempest.blitzschlag', 'tempest.donnerkette', 'tempest.auge_des_sturms'],
  nature: ['nature.lebensfunke', 'nature.heilende_wurzeln', 'nature.waechter_des_weltenbaums'],
  umbra: ['umbra.schattenklinge', 'umbra.seelenraub', 'umbra.fluch_der_finsternis'],
  celestial: ['celestial.lichtstrahl', 'celestial.himmlischer_segen', 'celestial.ruf_des_sonnenphoenix'],
  astral: ['astral.sternenfunke', 'astral.kosmische_verzerrung', 'astral.sternenkatastrophe'],
  chronos: ['chronos.zeitimpuls', 'chronos.zeitgefaengnis', 'chronos.zerbrochene_ewigkeit'],
};

/** Gegnerschlüssel (content/enemies.json). */
export const ENEMIES = [
  'training_dummy', 'enchanted_broom', 'runaway_fire_spirit', 'book_wyrm', 'shadow_spirit', 'frostling',
  'crystal_warden', 'rune_golem', 'forgotten_guardian', 'arcane_crystal',
] as const;

/** Reaktionsschlüssel (content/reactions.json). */
export const REACTIONS = ['wildfire', 'crystal_discharge', 'arcane_eclipse', 'spacetime_rift'] as const;

/** Beschwörungen (summonManifest.ts) mit prozeduralen Klängen (keine Dateien, Ruling 14: prozedural, siehe ASSET_LICENSES). */
export const SUMMONS = ['feuerwyrm', 'frost_titan', 'world_tree_guardian', 'shadow_hand', 'sun_phoenix', 'giant_clock'] as const;

const SUMMON_PROC: Record<(typeof SUMMONS)[number], Partial<Record<SummonSound, ProceduralSpec>>> = {
  // Tiefes, abfallendes Grollen (Brüllen) und ein rauschender Feuerstoß (Atem).
  feuerwyrm: {
    roar: { wave: 'sawtooth', freq: 120, freqEnd: 48, dur: 1.1, gain: 0.2, filter: 700 },
    breath: { wave: 'noise', freq: 400, dur: 1.0, gain: 0.16, filter: 2400 },
  },
  // Frosttitan: hohles, sehr tiefes Brüllen (Dreieck, langsam fallend) und ein dumpfer Faustschlag (tiefes Rauschen).
  frost_titan: {
    roar: { wave: 'triangle', freq: 90, freqEnd: 40, dur: 1.4, gain: 0.22, filter: 500 },
    smash: { wave: 'noise', freq: 120, dur: 0.7, gain: 0.22, filter: 420 },
  },
  // Wächter: knarrendes Wachsen (Sägezahn, steigend, gedämpft) und ein Peitschenhieb der Ranken.
  world_tree_guardian: {
    rise: { wave: 'sawtooth', freq: 70, freqEnd: 150, dur: 1.3, gain: 0.14, filter: 600 },
    lash: { wave: 'noise', freq: 900, dur: 0.35, gain: 0.16, filter: 3200 },
  },
  // Schattenhand: tiefes, unheimliches Gleiten nach oben und ein Zugreifen (tiefer Sinus, schnell fallend).
  shadow_hand: {
    rise: { wave: 'sine', freq: 55, freqEnd: 110, dur: 1.2, gain: 0.2, filter: 400 },
    grasp: { wave: 'sawtooth', freq: 160, freqEnd: 50, dur: 0.6, gain: 0.18, filter: 900 },
  },
  // Sonnenphönix: heller, steigender Schrei (Dreieck, Tonfolge aufwärts) und ein rauschender Sturzflug (hell, fallend).
  sun_phoenix: {
    cry: { wave: 'triangle', freq: 880, freqEnd: 1320, dur: 0.35, gain: 0.1, filter: 5000, notes: [0, 5, 12], step: 0.11 },
    dive: { wave: 'noise', freq: 2400, freqEnd: 700, dur: 0.8, gain: 0.13, filter: 5200 },
  },
  // Riesige Uhr: trockenes Ticken (kurze, hohe Rechtecktöne im Takt) und ein tiefer Glockenschlag (Sinus, lang).
  giant_clock: {
    tick: { wave: 'square', freq: 1760, dur: 0.03, gain: 0.07, filter: 4000, notes: [0, 0, 0, 0, 0, 0], step: 0.25 },
    toll: { wave: 'sine', freq: 98, dur: 2.0, gain: 0.22, filter: 1200, notes: [0, 12], step: 0.04 },
  },
};

const SPELLFX_PROC: Record<SpellFxSound, ProceduralSpec> = {
  // Knisterndes Gefrieren (hohes, gefiltertes Rauschen) und klirrendes Zerspringen (hohe Dreiecktöne abwärts).
  'frost.freeze': { wave: 'noise', freq: 5000, dur: 0.9, gain: 0.1, filter: 9000 },
  'frost.shatter': { wave: 'triangle', freq: 2093, dur: 0.18, gain: 0.1, filter: 9000, notes: [0, -5, -9, -12], step: 0.05 },
  // Donnerschlag (tiefes, langes Rauschen) und heulender Sturm (gefiltertes Rauschen, lang).
  'tempest.thunder': { wave: 'noise', freq: 80, dur: 1.6, gain: 0.24, filter: 380 },
  'tempest.wind': { wave: 'noise', freq: 600, dur: 2.6, gain: 0.09, filter: 900 },
  // Wurzeln brechen aus dem Boden (tiefes, kurzes Knacken) und Blüte (aufsteigende, warme Töne).
  'nature.roots': { wave: 'noise', freq: 220, dur: 0.5, gain: 0.16, filter: 700 },
  'nature.bloom': { wave: 'triangle', freq: 392, dur: 0.5, gain: 0.08, filter: 3000, notes: [0, 4, 7, 12, 16], step: 0.12 },
  // Riss der Finsternis (sehr tiefer, fallender Sägezahn) und Fluch (dissonante, tiefe Töne).
  'umbra.rift': { wave: 'sawtooth', freq: 70, freqEnd: 30, dur: 1.5, gain: 0.18, filter: 450 },
  'umbra.curse': { wave: 'sawtooth', freq: 110, dur: 0.7, gain: 0.12, filter: 800, notes: [0, 1, 6], step: 0.15 },
  // Himmlischer Chor (weicher Sinus-Dur-Akkord, Töne nacheinander, lang ausklingend).
  'celestial.choir': { wave: 'sine', freq: 523, dur: 1.2, gain: 0.08, filter: 4000, notes: [0, 4, 7, 12], step: 0.18 },
  // Kosmischer Riss (Sinus, von sehr hoch nach tief gleitend) und Einschlag der Sternenfragmente (tiefes Rauschen, kurz).
  'astral.rift': { wave: 'sine', freq: 1800, freqEnd: 60, dur: 1.4, gain: 0.14, filter: 6000 },
  'astral.impact': { wave: 'noise', freq: 160, dur: 0.45, gain: 0.22, filter: 900, notes: [0, 0, 0], step: 0.16 },
  // Zeitstillstand (Sinus, Tonhöhe fällt fast auf null – die Zeit dehnt sich) und zerspringendes Zifferblatt (Glas, abwärts).
  'chronos.freeze': { wave: 'sine', freq: 440, freqEnd: 110, dur: 1.6, gain: 0.1, filter: 2000 },
  'chronos.shatter': { wave: 'square', freq: 2637, dur: 0.12, gain: 0.08, filter: 7000, notes: [0, -2, -7, -3, -12, -14], step: 0.045 },
  // Task 23 – Grund- und Zweitzauber, bewusst kürzer und leiser als die Signaturklänge:
  // Feuerwalze (rauschendes Auflodern), Splitterklirren, Knistern der Entladung, Blätterrascheln, Klingenzischen,
  // Seelenflüstern, heller Glockenton, Sternfunkeln, Uhrticken.
  'inferno.blaze': { wave: 'noise', freq: 700, freqEnd: 300, dur: 0.7, gain: 0.12, filter: 1800 },
  'frost.tinkle': { wave: 'triangle', freq: 2637, dur: 0.08, gain: 0.07, filter: 9000, notes: [0, 3, 7, 12], step: 0.06 },
  'tempest.crackle': { wave: 'noise', freq: 3000, dur: 0.25, gain: 0.12, filter: 6000, notes: [0, 0, 0], step: 0.07 },
  'nature.rustle': { wave: 'noise', freq: 1800, dur: 0.4, gain: 0.07, filter: 3500 },
  'umbra.slash': { wave: 'noise', freq: 4000, freqEnd: 900, dur: 0.18, gain: 0.1, filter: 5000, notes: [0, 0], step: 0.14 },
  'umbra.whisper': { wave: 'sine', freq: 220, freqEnd: 140, dur: 0.9, gain: 0.08, filter: 900, notes: [0, 1], step: 0.25 },
  'celestial.chime': { wave: 'sine', freq: 1568, dur: 0.5, gain: 0.07, filter: 8000, notes: [0, 7], step: 0.12 },
  'astral.twinkle': { wave: 'sine', freq: 1975, dur: 0.12, gain: 0.06, filter: 8000, notes: [0, 5, 9, 14], step: 0.07 },
  'chronos.tick': { wave: 'square', freq: 1318, dur: 0.03, gain: 0.06, filter: 4000, notes: [0, 0, 0], step: 0.18 },
};

/**
 * Elementarreaktionen: je Reaktion eine eigene prozedurale Klangfarbe (Wildfeuer zusätzlich mit Datei): Auflodern,
 * klirrende Entladung, tiefes Verschlucken, verzerrter Zeitsprung.
 */
const REACTION_PROC: Record<(typeof REACTIONS)[number], ProceduralSpec> = {
  wildfire: { wave: 'sawtooth', freq: 220, dur: 0.5, gain: 0.12, filter: 2600, notes: [0, 7, 12], step: 0.12 },
  crystal_discharge: { wave: 'triangle', freq: 1760, dur: 0.14, gain: 0.1, filter: 9000, notes: [0, 6, -1, 11, -6], step: 0.06 },
  arcane_eclipse: { wave: 'sawtooth', freq: 98, freqEnd: 196, dur: 0.9, gain: 0.12, filter: 1200, notes: [0, 4], step: 0.3 },
  spacetime_rift: { wave: 'sine', freq: 330, freqEnd: 990, dur: 0.35, gain: 0.1, filter: 5000, notes: [0, -12, 7], step: 0.16 },
};

/** Klangfarbe je Schule für den prozeduralen Rückfall. */
const SCHOOL_TONE: Record<SchoolCue, { wave: OscillatorType | 'noise'; freq: number; filter: number }> = {
  inferno: { wave: 'sawtooth', freq: 180, filter: 1800 },
  frost: { wave: 'triangle', freq: 1320, filter: 6000 },
  tempest: { wave: 'square', freq: 440, filter: 3200 },
  nature: { wave: 'triangle', freq: 392, filter: 2400 },
  umbra: { wave: 'sawtooth', freq: 110, filter: 900 },
  celestial: { wave: 'sine', freq: 880, filter: 8000 },
  astral: { wave: 'sine', freq: 660, filter: 5000 },
  chronos: { wave: 'triangle', freq: 523, filter: 4000 },
};

/** Vorhandene, geprüfte Dateien je Schule (Wirken/Treffer), siehe docs/AUDIO_AUDIT.md. */
const SCHOOL_FILES: Record<SchoolCue, { cast: string; hit: string }> = Object.fromEntries(
  (Object.keys(SPELLS) as SchoolCue[]).map((s) => [s, { cast: `sfx/${s}-cast`, hit: `sfx/${s}-hit` }]),
) as Record<SchoolCue, { cast: string; hit: string }>;

/** Einzelne Zauber mit eigener Datei statt der Schuldatei. */
const SPELL_FILE_OVERRIDES: Partial<Record<CueKey, string>> = {
  'spell.frost.eissplitter.cast': 'sfx/frost-eissplitter-cast',
};

const REACTION_FILES: Partial<Record<(typeof REACTIONS)[number], string>> = { wildfire: 'sfx/reaction-wildfire' };

const MUSIC_FILES: Record<MusicCue, string> = {
  battle: 'music/battle', boss: 'music/boss-draft', tutorial: 'music/tutorial', victory: 'music/victory', defeat: 'music/defeat',
};

// Akkordfolgen des prozeduralen Musikrückfalls (Halbtöne über dem Grundton).
const MUSIC_PROC: Record<MusicCue, ProceduralSpec> = {
  battle: { wave: 'sawtooth', freq: 110, dur: 4, gain: 0.05, filter: 900, chords: [[0, 7, 12, 15], [-4, 3, 8, 12], [-2, 5, 10, 14], [-5, 2, 7, 10]], step: 4, loop: true },
  boss: { wave: 'sawtooth', freq: 73.4, dur: 4, gain: 0.06, filter: 700, chords: [[0, 6, 12, 15], [1, 7, 13, 16], [-1, 6, 11, 14], [0, 3, 6, 12]], step: 4, loop: true },
  tutorial: { wave: 'triangle', freq: 146.8, dur: 4, gain: 0.05, filter: 1600, chords: [[0, 7, 12, 16], [5, 9, 12, 17], [7, 11, 14, 19], [0, 4, 7, 12]], step: 4, loop: true },
  victory: { wave: 'triangle', freq: 261.6, dur: 0.6, gain: 0.12, filter: 4000, notes: [0, 4, 7, 12, 16], step: 0.18 },
  defeat: { wave: 'sine', freq: 220, dur: 1.2, gain: 0.1, filter: 1200, notes: [7, 3, 0, -5], step: 0.5 },
};

const UI_PROC: Record<UiCue, ProceduralSpec> = {
  draw: { wave: 'noise', freq: 2400, dur: 0.12, gain: 0.08, filter: 5000 },
  select: { wave: 'sine', freq: 1046.5, dur: 0.12, gain: 0.07 },
  confirm: { wave: 'sine', freq: 880, dur: 0.25, gain: 0.08, notes: [0, 7], step: 0.07 },
  essence_gain: { wave: 'sine', freq: 1318.5, freqEnd: 1760, dur: 0.3, gain: 0.06 },
  essence_spend: { wave: 'triangle', freq: 990, freqEnd: 660, dur: 0.25, gain: 0.06 },
  exchange: { wave: 'noise', freq: 1800, dur: 0.25, gain: 0.08, filter: 3500, notes: [0, 5], step: 0.1 },
};

/** Gegnerklänge: alle prozedural (noch keine Dateien, siehe ASSET_LICENSES „noch zu ersetzen“). */
const ENEMY_BASE: Record<(typeof ENEMIES)[number], number> = {
  training_dummy: 140, enchanted_broom: 330, runaway_fire_spirit: 200, book_wyrm: 120, shadow_spirit: 95,
  frostling: 700, crystal_warden: 520, rune_golem: 70, forgotten_guardian: 55, arcane_crystal: 880,
};

function build(): Record<CueKey, CueDef> {
  const out: Partial<Record<CueKey, CueDef>> = {};
  for (const school of Object.keys(SPELLS) as SchoolCue[]) {
    const tone = SCHOOL_TONE[school];
    for (const spell of SPELLS[school]) {
      const cast: CueKey = `spell.${spell}.cast`;
      const hit: CueKey = `spell.${spell}.hit`;
      out[cast] = {
        file: SPELL_FILE_OVERRIDES[cast] ?? SCHOOL_FILES[school].cast, bus: 'sfx',
        procedural: { wave: tone.wave, freq: tone.freq, freqEnd: tone.freq * 2, dur: 0.6, gain: 0.12, filter: tone.filter },
      };
      out[hit] = {
        file: SPELL_FILE_OVERRIDES[hit] ?? SCHOOL_FILES[school].hit, bus: 'sfx',
        procedural: { wave: 'noise', freq: tone.freq, dur: 0.35, gain: 0.16, filter: tone.filter },
      };
    }
  }
  for (const enemy of ENEMIES) {
    const f = ENEMY_BASE[enemy];
    out[`enemy.${enemy}.attack`] = { bus: 'sfx', procedural: { wave: 'sawtooth', freq: f, freqEnd: f * 1.5, dur: 0.4, gain: 0.1, filter: 1400 } };
    out[`enemy.${enemy}.hit`] = { bus: 'sfx', procedural: { wave: 'noise', freq: f, dur: 0.25, gain: 0.12, filter: 1200 } };
    out[`enemy.${enemy}.defeat`] = { bus: 'sfx', procedural: { wave: 'triangle', freq: f * 2, freqEnd: f / 2, dur: 0.9, gain: 0.12, filter: 2000 } };
  }
  for (const r of REACTIONS) {
    out[`reaction.${r}`] = { file: REACTION_FILES[r], bus: 'sfx', procedural: REACTION_PROC[r] };
  }
  for (const key of SUMMONS) {
    for (const [sound, spec] of Object.entries(SUMMON_PROC[key]) as [SummonSound, ProceduralSpec][]) out[`summon.${key}.${sound}`] = { bus: 'sfx', procedural: spec };
  }
  for (const [sound, spec] of Object.entries(SPELLFX_PROC) as [SpellFxSound, ProceduralSpec][]) out[`spellfx.${sound}`] = { bus: 'sfx', procedural: spec };
  for (const u of Object.keys(UI_PROC) as UiCue[]) out[`ui.${u}`] = { bus: 'sfx', procedural: UI_PROC[u] };
  for (const m of Object.keys(MUSIC_PROC) as MusicCue[]) out[`music.${m}`] = { file: MUSIC_FILES[m], bus: 'music', procedural: MUSIC_PROC[m] };
  out['result.levelup'] = { bus: 'sfx', procedural: { wave: 'sine', freq: 523.3, dur: 0.5, gain: 0.1, notes: [0, 4, 7, 12, 16, 19], step: 0.1 } };
  out['transition.enter'] = { bus: 'sfx', procedural: { wave: 'noise', freq: 600, dur: 1.4, gain: 0.08, filter: 2200 } };
  for (const def of Object.values(out)) if (def && def.file === undefined) delete def.file;
  return out as Record<CueKey, CueDef>;
}

export const CUES: Record<CueKey, CueDef> = build();

export const isCueKey = (key: string): key is CueKey => Object.prototype.hasOwnProperty.call(CUES, key);

/** Musik-Cues, die als Schleife laufen (Sieg und Niederlage spielen einmal). */
export const LOOPING_MUSIC: ReadonlySet<MusicCue> = new Set<MusicCue>(['battle', 'boss', 'tutorial']);

/**
 * Überblendung der Musikschleife in s (Ende des Durchlaufs überlappt den Anfang des nächsten). Die ForgeGUI-Stücke
 * sind keine nahtlosen Schleifen: sie blenden in den letzten ≈ 3 s aus (docs/AUDIO_AUDIT.md, Hüllkurve), daher 3 s.
 */
export const MUSIC_CROSSFADE_S = 3;

/** Ausblendung der laufenden Musik beim Wechsel (z. B. Kampf → Sieg) in s. */
export const MUSIC_SWITCH_FADE_S = 1.5;
