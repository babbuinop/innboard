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

  it('shows a tour step that waits for the GM from the address, for a screenshot', () => {
    render(<Gallery open="tour" />);
    expect(screen.getByRole('dialog', { name: 'Merlin' }).textContent).toContain('8 of 13');
    expect(screen.getByTestId('tour-waiting').textContent).toContain('wait');
    expect((screen.getByTestId('tour-next') as HTMLButtonElement).disabled).toBe(true);
  });
});
