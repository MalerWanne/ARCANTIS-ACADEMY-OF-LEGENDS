import { describe, expect, it } from 'vitest';
import { backoffDelay } from './reconnect';

describe('backoffDelay', () => {
  it('wächst exponentiell und bleibt unter dem Maximum', () => {
    expect(backoffDelay(0)).toBeLessThanOrEqual(1000);
    expect(backoffDelay(0)).toBeGreaterThanOrEqual(800);
    expect(backoffDelay(3)).toBeGreaterThanOrEqual(6400);
    expect(backoffDelay(20)).toBeLessThanOrEqual(30000);
  });
});
