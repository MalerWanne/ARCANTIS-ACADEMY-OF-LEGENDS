import { afterEach, describe, expect, it, vi } from 'vitest';
import { Api, ApiError } from './api';
import { resetConnection, startConnectionWatch, useConnection } from './connection';

describe('Verbindungszustand (Task 26)', () => {
  afterEach(() => { resetConnection(); vi.restoreAllMocks(); vi.useRealTimers(); });

  it('Browser meldet offline → Countdown, gescheiterte Prüfung → längerer Backoff', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    // Prüfung scheitert: nächster Versuch mit doppelter Wartezeit (Backoff).
    const status = vi.spyOn(Api, 'status').mockRejectedValueOnce(new ApiError(0, 'network', 'x'));
    const stop = startConnectionWatch();
    window.dispatchEvent(new Event('offline'));
    expect(useConnection.getState().online).toBe(false);
    expect(useConnection.getState().retryIn).toBe(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(status).toHaveBeenCalledTimes(1);
    expect(useConnection.getState().online).toBe(false);
    expect(useConnection.getState().retryIn).toBe(2);
    stop();
  });

  it('Unterdrückung des Banners zählt (Arena zeigt eigene Anzeige)', () => {
    const { setSuppressed } = useConnection.getState();
    setSuppressed(1); setSuppressed(1); setSuppressed(-1);
    expect(useConnection.getState().suppressBanner).toBe(1);
    setSuppressed(-1); setSuppressed(-1);
    expect(useConnection.getState().suppressBanner).toBe(0);
  });
});
