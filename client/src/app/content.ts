// Redaktionelle Texte der Startphase (Story-Bibel: docs/STORY_BIBLE.md).

export const LOADING_TIPS = [
  'Arkane Energie wächst jede Runde um eins. Große Zauber wollen geduldig vorbereitet werden.',
  'Zauber derselben Schule hintereinander erzeugen Resonanz – auch über Gruppenmitglieder hinweg.',
  'Die Konstellation über der Arena wechselt. Sie wird eine Runde vorher angekündigt.',
  'Im Verbotenen Garten wächst mehr als Unkraut. Geh nicht allein, wenn der Nebel violett wird.',
  'Bibliothekarin Wenna Quill verleiht Bücher nur gegen ein Rätsel. Sie verliert nicht gern.',
  'Jede Magieschule ist gegen eine andere stark – und gegen eine andere verwundbar.',
  'Der Ring über der Portalhalle verbindet acht Welten. Sieben davon schlafen noch.',
  'Niemand vom Team wird dich je nach deinem Passwort fragen.',
];

export const LETTER = {
  salutation: 'Junger Magier,',
  body: [
    'die Magie hat dich erwählt. Die Tore von Arcantis stehen dir offen.',
    'Doch sei gewarnt: Nicht jede Macht, die dich ruft, ist dein Verbündeter.',
    'Das Schicksal unserer Welten liegt bald in deinen Händen.',
  ],
  signature: '– Erzmagister Vaelorian',
};

export const CREDITS = [
  { role: 'Spielidee & Betrieb', names: ['Das ARCANTIS-Team'] },
  { role: 'Entwicklung, Gamedesign, Weltenbau', names: ['ARCANTIS-Studio mit Claude Code'] },
  { role: 'Illustrationen', names: ['KI-gestützt erzeugt (Figma AI), kuratiert und nachbearbeitet – Nachweise in docs/ASSET_LICENSES.md'] },
  { role: 'Charaktere, Siegel, Rahmen, Rangabzeichen', names: ['Eigene Vektorgrafik'] },
  { role: 'Musik & Klang', names: ['Prozedural erzeugt im Browser (WebAudio), eigene Komposition'] },
  { role: 'Schriften', names: ['Cinzel & Cinzel Decorative (Natanael Gama), Alegreya Sans (Huerta Tipográfica) – SIL Open Font License'] },
  { role: 'Technik', names: ['React, Phaser, Vite, PHP, MariaDB'] },
];

export const QUIZ: { q: string; answers: { text: string; schools: string[] }[] }[] = [
  { q: 'Ein Sturm zieht über die Akademie. Was tust du?', answers: [
    { text: 'Ich steige auf den höchsten Turm und schaue ihm in die Augen.', schools: ['tempest', 'inferno'] },
    { text: 'Ich sichere die Fenster und sorge dafür, dass alle drinnen sind.', schools: ['frost', 'celestial'] },
    { text: 'Ich beobachte, wie die Bäume sich im Wind verneigen.', schools: ['nature', 'astral'] },
    { text: 'Ich zähle die Sekunden zwischen Blitz und Donner.', schools: ['chronos', 'umbra'] },
  ] },
  { q: 'Welches Buch nimmst du aus der verbotenen Abteilung?', answers: [
    { text: '„Flammen, die nicht verlöschen“', schools: ['inferno'] },
    { text: '„Was die Schatten flüstern“', schools: ['umbra'] },
    { text: '„Karten des Himmels, die es nicht gibt“', schools: ['astral'] },
    { text: '„Das Uhrwerk der Welt“', schools: ['chronos'] },
  ] },
  { q: 'Deine Gruppe steckt in der Klemme. Deine Rolle?', answers: [
    { text: 'Ich beende den Kampf, bevor er richtig beginnt.', schools: ['tempest', 'inferno'] },
    { text: 'Ich halte die Linie, egal was kommt.', schools: ['frost'] },
    { text: 'Ich halte alle am Leben.', schools: ['nature', 'celestial'] },
    { text: 'Ich verwirre den Gegner, bis er sich selbst schlägt.', schools: ['astral', 'umbra'] },
  ] },
  { q: 'Was bedeutet Macht für dich?', answers: [
    { text: 'Verantwortung für andere.', schools: ['celestial', 'nature'] },
    { text: 'Freiheit.', schools: ['tempest', 'astral'] },
    { text: 'Kontrolle über den richtigen Moment.', schools: ['chronos', 'frost'] },
    { text: 'Ein Werkzeug – nicht mehr, nicht weniger.', schools: ['umbra', 'inferno'] },
  ] },
  { q: 'Ein Fremder bittet dich um Hilfe, doch sein Blick verrät etwas. Du …', answers: [
    { text: '… hilfst trotzdem. Jeder verdient eine Chance.', schools: ['celestial', 'nature'] },
    { text: '… hilfst und behältst ihn genau im Auge.', schools: ['frost', 'chronos'] },
    { text: '… stellst ihm eine Frage, auf die nur ein Ehrlicher antworten kann.', schools: ['astral', 'umbra'] },
    { text: '… folgst ihm heimlich, um herauszufinden, was er vorhat.', schools: ['umbra', 'tempest'] },
  ] },
];

/** Wertet die Quizantworten aus. Gleichstände entscheidet die Reihenfolge der letzten Antworten. */
export function scoreQuiz(answerIndexes: number[]): string {
  const score: Record<string, number> = {};
  answerIndexes.forEach((a, qi) => {
    QUIZ[qi]?.answers[a]?.schools.forEach((s, i) => { score[s] = (score[s] ?? 0) + (i === 0 ? 2 : 1) + qi * 0.01; });
  });
  return Object.entries(score).sort((x, y) => y[1] - x[1])[0]?.[0] ?? 'inferno';
}
