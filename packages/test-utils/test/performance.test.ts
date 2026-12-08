import { describe, expect, it } from 'vitest';
import { budgetLine } from '../src/performance.js';

describe('budgetLine', () => {
  it('says OK under the budget and OVER from it on, in plain text', () => {
    expect(budgetLine('campaign open', 1400, 2000)).toBe('campaign open 1.40s, budget 2.00s: OK');
    expect(budgetLine('campaign open', 2000, 2000)).toBe('campaign open 2.00s, budget 2.00s: OVER');
  });
});
