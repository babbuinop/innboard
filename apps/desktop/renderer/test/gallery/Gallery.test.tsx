// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Gallery } from '../../src/gallery/Gallery.js';

afterEach(cleanup);

describe('the dev gallery', () => {
  it('renders every section, with the sheet closed', () => {
    render(<Gallery />);
    for (const title of ['Colours', 'Buttons', 'Fields', 'Sheet', 'Handouts']) {
      expect(screen.getByRole('heading', { name: title })).toBeTruthy();
    }
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens the sheet from the address, for a screenshot', () => {
    render(<Gallery open="sheet" />);
    expect(screen.getByRole('dialog', { name: 'A token' })).toBeTruthy();
  });
});
