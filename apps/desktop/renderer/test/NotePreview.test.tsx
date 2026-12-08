// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { NotePreview } from '../src/NotePreview.js';
import { withLocale } from './support/testing.js';

afterEach(cleanup);

/* A note may come from someone else's campaign folder: it is text, never markup (threat M1). */
describe('the note preview', () => {
  it('shows markup as the text it is', () => {
    const markup = '<img src=x onerror="alert(1)">';
    render(
      withLocale(
        'en',
        <NotePreview
          content={`# ${markup}\n\n${markup}\n- [[${markup}]]`}
          links={[]}
          onOpen={() => undefined}
        />,
      ),
    );
    const preview = screen.getByTestId('note-preview');
    expect(preview.querySelector('img')).toBeNull();
    expect(preview.textContent).toContain(markup);
  });
});
