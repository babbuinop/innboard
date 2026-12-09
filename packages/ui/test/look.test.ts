// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { applyLookParams } from '../src/index.js';

describe('applyLookParams', () => {
  it('puts the variant and theme from the address on the root element', () => {
    const root = document.createElement('html');
    applyLookParams('?variant=B&theme=light', root);
    expect(root.dataset.variant).toBe('B');
    expect(root.dataset.theme).toBe('light');
  });

  it('leaves the root alone when the address names neither', () => {
    const root = document.createElement('html');
    applyLookParams('?t=secret', root);
    expect(root.dataset.variant).toBeUndefined();
    expect(root.dataset.theme).toBeUndefined();
  });
});
