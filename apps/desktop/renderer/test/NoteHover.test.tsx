// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Api } from '@innboard/client';
import type { NoteIndexEntryResponse } from '@innboard/contracts';
import { CLOSE_DELAY_MS, HoverRow, NotePreviewProvider, OPEN_DELAY_MS } from '../src/NoteHover.js';
import { NotePreview } from '../src/NotePreview.js';
import { withLocale } from './support/testing.js';

const entry = (over: Partial<NoteIndexEntryResponse>): NoteIndexEntryResponse => ({
  name: 'Ada',
  folder: 'NPCs',
  kind: 'npc',
  aliases: [],
  tags: [],
  links: [],
  backlinks: ['Hall', 'Bo'],
  ...over,
});
const index = [entry({}), entry({ name: 'Bo', backlinks: [] })];

const readNote = vi.fn(async (name: string) => ({
  name,
  folder: 'NPCs',
  kind: 'npc' as const,
  content: `---\nsecret: no\n---\nOpening line of ${name}\n<img src=x onerror="alert(1)">`,
}));
const onOpen = vi.fn();

function page(list = index) {
  return withLocale(
    'en',
    <NotePreviewProvider api={{ readNote } as unknown as Api} index={list} onOpen={onOpen}>
      <ul>
        {list.map((one) => (
          <HoverRow key={one.name} name={one.name}>
            {(hover) => (
              <button type="button" data-testid={`row-${one.name}`} {...hover}>
                {one.name}
              </button>
            )}
          </HoverRow>
        ))}
      </ul>
    </NotePreviewProvider>,
  );
}

const card = () => screen.queryByTestId('note-hover-card');
const settle = () => act(() => vi.advanceTimersByTimeAsync(0));
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  readNote.mockClear();
  onOpen.mockClear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('the note preview card', () => {
  it('opens on hover only after the delay, and closes after the grace when the pointer leaves', async () => {
    render(page());
    fireEvent.pointerEnter(screen.getByTestId('row-Ada'));
    await wait(OPEN_DELAY_MS - 1);
    expect(card()).toBeNull();
    await wait(1);
    expect(card()).not.toBeNull();
    fireEvent.pointerLeave(screen.getByTestId('row-Ada'));
    await wait(CLOSE_DELAY_MS - 1);
    expect(card()).not.toBeNull();
    await wait(1);
    expect(card()).toBeNull();
  });

  it('stays open while the pointer is on the card', async () => {
    render(page());
    fireEvent.pointerEnter(screen.getByTestId('row-Ada'));
    await wait(OPEN_DELAY_MS);
    fireEvent.pointerLeave(screen.getByTestId('row-Ada'));
    fireEvent.pointerEnter(card()!);
    await wait(CLOSE_DELAY_MS * 3);
    expect(card()).not.toBeNull();
    fireEvent.pointerLeave(card()!);
    await wait(CLOSE_DELAY_MS);
    expect(card()).toBeNull();
  });

  it('opens on keyboard focus and closes on blur', async () => {
    render(page());
    act(() => screen.getByTestId('row-Ada').focus());
    await settle();
    expect(card()).not.toBeNull();
    act(() => screen.getByTestId('row-Ada').blur());
    await settle();
    expect(card()).toBeNull();
  });

  it('does not open when a mouse press focuses the row', async () => {
    render(page());
    const matches = vi.spyOn(Element.prototype, 'matches').mockReturnValue(false);
    act(() => screen.getByTestId('row-Ada').focus());
    await settle();
    matches.mockRestore();
    expect(card()).toBeNull();
  });

  it('opens from the preview button on touch, and the same button closes it', async () => {
    render(page());
    fireEvent.click(screen.getByTestId('preview-button-Ada'));
    await settle();
    expect(card()).not.toBeNull();
    fireEvent.click(screen.getByTestId('preview-button-Ada'));
    expect(card()).toBeNull();
  });

  it('does not open on a touch pointer entering the row', async () => {
    render(page());
    fireEvent.pointerEnter(screen.getByTestId('row-Ada'), { pointerType: 'touch' });
    await wait(OPEN_DELAY_MS * 2);
    expect(card()).toBeNull();
  });

  it('closes on Escape', async () => {
    render(page());
    fireEvent.click(screen.getByTestId('preview-button-Ada'));
    await settle();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(card()).toBeNull();
  });

  it('closes on a tap outside', async () => {
    render(page());
    fireEvent.click(screen.getByTestId('preview-button-Ada'));
    await settle();
    fireEvent.pointerDown(document.body);
    expect(card()).toBeNull();
  });

  it('shows name, kind, folder, opening text and link count, as text', async () => {
    render(page());
    fireEvent.click(screen.getByTestId('preview-button-Ada'));
    await settle();
    const shown = card()!;
    expect(shown.textContent).toContain('Ada');
    expect(shown.textContent).toContain('NPC');
    expect(shown.textContent).toContain('NPCs');
    expect(shown.textContent).toContain('2 notes link here');
    const text = screen.getByTestId('note-hover-text');
    expect(text.textContent).toContain('Opening line of Ada');
    expect(text.textContent).not.toContain('secret: no'); // the frontmatter is not text
    expect(text.textContent).toContain('<img src=x onerror="alert(1)">');
    expect(shown.querySelector('img')).toBeNull();
  });

  it('opens the note from its button, and closes', async () => {
    render(page());
    fireEvent.click(screen.getByTestId('preview-button-Ada'));
    await settle();
    fireEvent.click(screen.getByTestId('note-hover-open'));
    expect(onOpen).toHaveBeenCalledWith('Ada');
    expect(card()).toBeNull();
  });

  it('reads a note once per visit, however often its card opens', async () => {
    render(page());
    for (let i = 0; i < 3; i++) {
      fireEvent.click(screen.getByTestId('preview-button-Ada'));
      await settle();
      fireEvent.click(screen.getByTestId('preview-button-Ada'));
    }
    expect(readNote).toHaveBeenCalledTimes(1);
  });

  it('reads an open card again once the notes change', async () => {
    const view = render(page());
    fireEvent.click(screen.getByTestId('preview-button-Ada'));
    await settle();
    view.rerender(page([entry({ backlinks: [] }), entry({ name: 'Bo' })]));
    await settle();
    expect(readNote).toHaveBeenCalledTimes(2);
    expect(card()!.textContent).toContain('0 notes link here');
  });

  it('reads it again once the notes change', async () => {
    const view = render(page());
    fireEvent.click(screen.getByTestId('preview-button-Ada'));
    await settle();
    fireEvent.click(screen.getByTestId('preview-button-Ada'));
    view.rerender(page([...index]));
    fireEvent.click(screen.getByTestId('preview-button-Ada'));
    await settle();
    expect(readNote).toHaveBeenCalledTimes(2);
  });

  it('has no card for a name the index does not know', () => {
    render(
      withLocale(
        'en',
        <NotePreviewProvider api={{ readNote } as unknown as Api} index={index} onOpen={onOpen}>
          <NotePreview
            content="[[Ghost]] and [[Ada]]"
            links={[
              { target: 'Ghost', resolved: { type: 'map', name: 'Ghost' } },
              { target: 'Ada', resolved: { type: 'note', name: 'Ada' } },
            ]}
            onOpen={() => undefined}
          />
        </NotePreviewProvider>,
      ),
    );
    const ghost = screen.getByRole('button', { name: 'Ghost' });
    act(() => ghost.focus());
    expect(card()).toBeNull();
  });

  it('opens from a link inside a note', async () => {
    render(
      withLocale(
        'en',
        <NotePreviewProvider api={{ readNote } as unknown as Api} index={index} onOpen={onOpen}>
          <NotePreview
            content="See [[Ada]]"
            links={[{ target: 'Ada', resolved: { type: 'note', name: 'Ada' } }]}
            onOpen={() => undefined}
          />
        </NotePreviewProvider>,
      ),
    );
    const b = screen.getByRole('button', { name: 'Ada' });
    act(() => b.focus());
    await settle();
    expect(card()).not.toBeNull();
  });
});
