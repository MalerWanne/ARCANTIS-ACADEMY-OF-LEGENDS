// Ladegeneration der Kampfszene: Phaser verwendet das Szenenobjekt für jeden Kampf wieder. Ein noch laufendes
// Laden eines früheren Kampfes (langsames Netz) darf weder dessen Fehlliste noch den Aufbau in den nächsten Kampf
// tragen. create() holt sich ein Zeichen; nur das Ergebnis mit dem aktuellen Zeichen wird übernommen.

export class LoadGeneration {
  private current = 0;

  /** Neues Zeichen für den nächsten Ladevorgang; alle früheren werden damit veraltet. */
  next(): number {
    this.current += 1;
    return this.current;
  }

  /** Ob ein Zeichen noch zum laufenden Kampf gehört. */
  isCurrent(token: number): boolean {
    return token === this.current;
  }

  /** `fn` nur ausführen, wenn das Zeichen noch aktuell ist; sonst still verwerfen. */
  ifCurrent(token: number, fn: () => void): void {
    if (this.isCurrent(token)) fn();
  }
}
