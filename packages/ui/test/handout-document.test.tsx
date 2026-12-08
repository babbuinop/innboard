// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { HandoutDocument } from '../src/index.js';

afterEach(cleanup);

const full = {
  heading: 'Wanted: Oswin',
  subtitle: 'Ferryman of the grey river',
  sections: [
    { label: 'Reward', text: '50 gp' },
    { label: 'Seen', text: 'At the old pier' },
  ],
  quote: 'He rows at night.',
};

describe('HandoutDocument', () => {
  it('shows the title, heading, subtitle, labelled sections, quote and description', () => {
    render(<HandoutDocument title="The ferryman" description="Found on a door" document={full} />);
    expect(screen.getByText('The ferryman')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Wanted: Oswin' })).toBeTruthy();
    expect(screen.getByText('Ferryman of the grey river')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Reward' })).toBeTruthy();
    expect(screen.getByText('50 gp')).toBeTruthy();
    expect(screen.getByText('He rows at night.')).toBeTruthy();
    expect(screen.getByText('Found on a door')).toBeTruthy();
  });

  it('leaves out what the document does not have', () => {
    const { container } = render(
      <HandoutDocument
        title="Bare"
        document={{ heading: 'Only', subtitle: '', sections: [], quote: '' }}
      />,
    );
    expect(container.querySelector('blockquote')).toBeNull();
    expect(container.querySelectorAll('section')).toHaveLength(0);
  });

  it('inserts text as text: markup appears exactly as written', () => {
    const markup = '<img src=x onerror="alert(1)"><b>bold</b>';
    const { container } = render(
      <HandoutDocument
        title={markup}
        description={markup}
        document={{
          heading: markup,
          subtitle: markup,
          sections: [{ label: markup, text: markup }],
          quote: markup,
        }}
      />,
    );
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('b')).toBeNull();
    expect(screen.getAllByText(markup)).toHaveLength(7);
  });
});
