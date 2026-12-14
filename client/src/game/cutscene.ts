// Zwischensequenzen: reine Ablaufsteuerung ohne Phaser (Tests laufen ohne Szene). Die Szene (bzw. der
// Bildschirm für den Dialog) spielt die einzelnen Schritte über CutsceneHost ab.

export type CutStep = { kind: 'fade' | 'particles' | 'portal' | 'pan' | 'appear' | 'dialogue'; ms: number; to?: { x: number; y: number } };

/** Kameraziele auf dem Akademieplatz (Kachelkoordinaten): Fassade der Eingangshalle und ihre Tür (content/maps/arcantis.plaza.json). */
export const ARRIVAL_FACADE = { x: 1, y: 10 } as const;
export const ARRIVAL_ENTRANCE = { x: 3, y: 10 } as const;

/**
 * Ankunft in Arcantis (Spawn „arrival“ auf dem Akademieplatz): Abblende auf, Funken sammeln sich, ein Portal öffnet sich,
 * die Kamera schwenkt über die Fassade der Akademie zum Eingang, die Figur erscheint, Vaelorian begrüßt sie.
 */
export const ARRIVAL: CutStep[] = [
  { kind: 'fade', ms: 900 },
  { kind: 'particles', ms: 1100 },
  { kind: 'portal', ms: 1100 },
  { kind: 'pan', ms: 1800, to: { ...ARRIVAL_FACADE } },
  { kind: 'pan', ms: 1500, to: { ...ARRIVAL_ENTRANCE } },
  { kind: 'appear', ms: 1200 },
  { kind: 'dialogue', ms: 0 },
];

/** Reduzierte Bewegung: keine Partikel und keine Kamerafahrten, kurze Blende; Erscheinen (nur Einblenden) und Dialog bleiben. */
export function arrivalSteps(reducedMotion: boolean): CutStep[] {
  if (!reducedMotion) return ARRIVAL;
  return ARRIVAL.filter((s) => s.kind !== 'particles' && s.kind !== 'pan')
    .map((s) => (s.kind === 'fade' || s.kind === 'portal' ? { ...s, ms: Math.min(s.ms, 400) } : s));
}

export type CutsceneResult = 'completed' | 'aborted';

export interface CutsceneHost {
  /** Spielt einen Schritt ab; erfüllt sich, wenn er vorbei ist (Zeitgeber begrenzt, Dialog: wenn er geschlossen ist). */
  play(step: CutStep): Promise<void>;
  /** Nach einem Abbruch: laufende Effekte beenden, Kamera zurück zur Figur, Figur sichtbar. */
  cancel(): void;
}

/**
 * Spielt steps nacheinander. onDone kommt genau einmal: 'completed' nach dem letzten Schritt, 'aborted' bei Abbruch
 * über signal (Überspringen, Verlassen des Bildschirms) oder wenn ein Schritt scheitert. Bei Abbruch räumt
 * scene.cancel() einmal auf; ein noch laufender Schritt wird nicht abgewartet.
 */
export async function runCutscene(scene: CutsceneHost, steps: readonly CutStep[], onDone: (result: CutsceneResult) => void, signal: AbortSignal): Promise<void> {
  let finished = false;
  const finish = (result: CutsceneResult) => {
    if (finished) return;
    finished = true;
    try {
      if (result === 'aborted') scene.cancel();
    } catch (e) {
      // Aufräumen ist bestmöglich; onDone darf nie verloren gehen (sonst bliebe die Welt eingefroren).
      console.warn('Zwischensequenz: Aufräumen fehlgeschlagen', e);
    } finally {
      onDone(result);
    }
  };
  if (signal.aborted) { finish('aborted'); return; }
  const aborted = new Promise<'aborted'>((resolve) => signal.addEventListener('abort', () => resolve('aborted'), { once: true }));
  try {
    for (const step of steps) {
      const r = await Promise.race([scene.play(step).then(() => 'next' as const), aborted]);
      if (r === 'aborted' || signal.aborted) { finish('aborted'); return; }
    }
    finish('completed');
  } catch {
    finish('aborted');
  }
}
