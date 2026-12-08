import { describe, expect, it } from 'vitest';
import { formatRemaining } from '../src/time.js';

describe('formatRemaining', () => {
  it('shows minutes and zero-padded seconds', () => {
    expect(formatRemaining(299_000)).toBe('4:59');
    expect(formatRemaining(60_000)).toBe('1:00');
    expect(formatRemaining(9_000)).toBe('0:09');
  });

  it('rounds up so it never shows 0:00 while time is left, and never goes negative', () => {
    expect(formatRemaining(1)).toBe('0:01');
    expect(formatRemaining(0)).toBe('0:00');
    expect(formatRemaining(-5000)).toBe('0:00');
  });
});
