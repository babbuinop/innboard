import { describe, expect, it } from 'vitest';
import { createEscapeDetector, DOUBLE_PRESS_MS } from '../src/escape-detector.js';

describe('the Curtain trigger', () => {
  it('needs two presses close together', () => {
    const press = createEscapeDetector();
    expect(press(1000)).toBe(false);
    expect(press(1000 + DOUBLE_PRESS_MS)).toBe(true);
  });

  it('a slow second press is only the first of a new pair', () => {
    const press = createEscapeDetector();
    expect(press(0)).toBe(false);
    expect(press(DOUBLE_PRESS_MS + 1)).toBe(false);
    expect(press(DOUBLE_PRESS_MS + 100)).toBe(true);
  });

  it('starts over after a pair, so the third press is not a trigger', () => {
    const press = createEscapeDetector();
    expect([press(0), press(100), press(200), press(300)]).toEqual([false, true, false, true]);
  });

  it('honours a custom window', () => {
    const press = createEscapeDetector(100);
    press(0);
    expect(press(101)).toBe(false);
  });
});
