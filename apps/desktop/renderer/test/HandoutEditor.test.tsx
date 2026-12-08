// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ApiError, type Api } from '@innboard/client';
import type { GmCharactersModule, GmHandout } from '@innboard/contracts';
import { HandoutsScreen } from '../src/HandoutsScreen.js';
import { fakeApi, withLocale } from './support/testing.js';

afterEach(cleanup);

const handout = (over: Partial<GmHandout> = {}): GmHandout => ({
  id: 'h-1',
  title: 'The ferryman',
  description: 'Met at the river crossing.',
  gmNotes: 'He works for the smugglers.',
  contentType: 'DOCUMENT',
  status: 'DRAFT',
  document: {
    heading: 'Oswin the ferryman',
    subtitle: 'Keeper of the crossing',
    sections: [{ label: 'Looks', text: 'Grey beard.' }],
    quote: 'Two coppers, or swim.',
  },
  grantedTo: [],
  shownOn: [],
  image: null,
  createdAt: '2026-11-24T10:00:00.000Z',
  updatedAt: '2026-11-24T10:00:00.000Z',
  ...over,
});

const CHARACTERS: GmCharactersModule = {
  characters: [
    { id: 'c-1', name: 'Mira', portrait: null, heldBy: null },
    { id: 'c-2', name: 'Bran', portrait: null, heldBy: null },
  ],
};

interface Setup {
  handouts?: GmHandout[];
  api?: Partial<Record<keyof Api, unknown>>;
  locale?: 'en' | 'it';
}

function studio({ handouts = [handout()], api, locale = 'en' }: Setup = {}) {
  const calls = fakeApi(api);
  // A refused action stops there, as the console's own `act` does.
  const act = vi.fn((action: () => Promise<unknown>) =>
    action().then(
      () => undefined,
      () => undefined,
    ),
  );
  const element = (list: GmHandout[], error: ApiError | null, busy = false) =>
    withLocale(
      locale,
      <HandoutsScreen
        handouts={{ handouts: list }}
        characters={CHARACTERS}
        devices={null}
        api={calls}
        busy={busy}
        act={act}
        error={error}
      />,
    );
  const page = render(element(handouts, null));
  return {
    ...page,
    act,
    snapshot: (list: GmHandout[], error: ApiError | null = null, busy = false) =>
      page.rerender(element(list, error, busy)),
  };
}

const openCard = (title = 'The ferryman') =>
  fireEvent.click(screen.getByRole('button', { name: `Open “${title}”` }));
const field = (name: string) => screen.getByLabelText(name) as HTMLTextAreaElement;
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const status = (name: string) =>
  within(screen.getByRole('group', { name: 'Status' })).getByRole('button', {
    name,
  }) as HTMLButtonElement;
const press = (name: string) => fireEvent.click(button(name));

describe('editing a handout in place', () => {
  it('types every text where it appears, in fields that wrap', () => {
    studio();
    openCard();
    const typed = {
      Title: 'The ferryman',
      Heading: 'Oswin the ferryman',
      Subtitle: 'Keeper of the crossing',
      'Label of section 1': 'Looks',
      'Text of section 1': 'Grey beard.',
      Quote: 'Two coppers, or swim.',
      Description: 'Met at the river crossing.',
      'Your notes': 'He works for the smugglers.',
    };
    for (const [name, value] of Object.entries(typed)) {
      expect(field(name).tagName, name).toBe('TEXTAREA');
      expect(field(name).value, name).toBe(value);
    }
  });

  it('keeps a one-line text on one line: Enter saves, a pasted line break becomes a space', async () => {
    const patchHandout = vi.fn(async () => undefined);
    studio({ api: { patchHandout } });
    openCard();
    type('Heading', 'A long\n  heading');
    expect(field('Heading').value).toBe('A long heading');
    type('Text of section 1', 'two\nlines');
    expect(field('Text of section 1').value).toBe('two\nlines');

    expect(fireEvent.keyDown(field('Text of section 1'), { key: 'Enter' })).toBe(true);
    expect(patchHandout).not.toHaveBeenCalled();
    expect(fireEvent.keyDown(field('Heading'), { key: 'Enter' })).toBe(false);
    await vi.waitFor(() => expect(patchHandout).toHaveBeenCalledTimes(1));
  });

  it('saves exactly what was typed, and says it is saved once the server has it', async () => {
    const patchHandout = vi.fn(async () => undefined);
    const page = studio({ api: { patchHandout } });
    openCard();
    expect(button('Save').disabled).toBe(true);
    type('Heading', '<b>Oswin</b> takes no coin ');
    type('Your notes', 'Lies.');
    press('Save');
    await vi.waitFor(() => expect(patchHandout).toHaveBeenCalledTimes(1));
    expect(patchHandout).toHaveBeenCalledWith('h-1', {
      title: 'The ferryman',
      description: 'Met at the river crossing.',
      gmNotes: 'Lies.',
      document: { ...handout().document, heading: '<b>Oswin</b> takes no coin ' },
    });
    // The server trims the ends: that is not a change still to be saved.
    page.snapshot([
      handout({
        gmNotes: 'Lies.',
        document: { ...handout().document!, heading: '<b>Oswin</b> takes no coin' },
      }),
    ]);
    expect(button('Save').disabled).toBe(true);
    expect(page.container.querySelector('b')).toBeNull();
  });

  it('adds sections up to eight, and removes one', () => {
    studio();
    openCard();
    for (let i = 0; i < 9; i += 1) fireEvent.click(button('+ Section'));
    expect(screen.getAllByLabelText(/^Label of section/)).toHaveLength(8);
    expect(button('+ Section').disabled).toBe(true);
    press('Remove section 1');
    expect(screen.getAllByLabelText(/^Label of section/)).toHaveLength(7);
    expect(screen.queryByDisplayValue('Grey beard.')).toBeNull();
  });

  it('puts a refused field’s reason next to it', () => {
    const page = studio();
    openCard();
    page.snapshot(
      [handout()],
      new ApiError(400, 'VALIDATION_ERROR', [
        { field: 'document.heading', code: 'TOO_LONG', params: { max: 80 } },
        { field: 'gmNotes', code: 'TOO_LONG', params: { max: 1000 } },
      ]),
    );
    expect(field('Heading').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Use at most 80 characters.')).toBeTruthy();
    expect(field('Your notes').getAttribute('aria-invalid')).toBe('true');
  });

  it('is read at the size of a phone or of the TV', () => {
    studio();
    openCard();
    const size = () => screen.getByTestId('handout-sheet').getAttribute('data-size');
    expect(size()).toBe('reading');
    press('The TV');
    expect(size()).toBe('screen');
    expect(button('The TV').getAttribute('aria-pressed')).toBe('true');
    press('A phone');
    expect(size()).toBe('reading');
  });

  it('makes a new document only on Create, then goes on editing it', async () => {
    const createHandout = vi.fn(async () => 'h-new');
    studio({ handouts: [], api: { createHandout } });
    press('New document');
    expect(screen.queryByRole('group', { name: 'Status' })).toBeNull();
    type('Title', 'Wanted');
    type('Heading', 'The Grey Fox');
    expect(createHandout).not.toHaveBeenCalled();
    press('Create');
    await vi.waitFor(() => expect(createHandout).toHaveBeenCalledTimes(1));
    expect(createHandout).toHaveBeenCalledWith({
      title: 'Wanted',
      description: '',
      gmNotes: '',
      document: { heading: 'The Grey Fox', subtitle: '', sections: [], quote: '' },
    });
    expect(await screen.findByRole('button', { name: 'Save' })).toBeTruthy();
  });

  it('replaces a picture by tapping it, and has no document fields', async () => {
    const replaceHandoutImage = vi.fn(async () => undefined);
    studio({
      handouts: [
        handout({
          contentType: 'IMAGE',
          document: null,
          image: { url: '/x?k=1', width: 10, height: 10 },
        }),
      ],
      api: { replaceHandoutImage },
    });
    openCard();
    expect(screen.queryByLabelText('Heading')).toBeNull();
    const input = screen.getByLabelText('Replace the picture');
    expect(input.closest('label')!.contains(screen.getByTestId('handout-preview'))).toBe(true);
    const file = new File(['x'], 'map.png', { type: 'image/png' });
    fireEvent.change(input, { target: { files: [file] } });
    await vi.waitFor(() => expect(replaceHandoutImage).toHaveBeenCalledWith('h-1', file));
  });
});

describe('the sides of the in-place editor', () => {
  it('lists every handout to jump between them, with new ones and the way back', () => {
    studio({
      handouts: [handout(), handout({ id: 'a', title: 'Old notice', status: 'ARCHIVED' })],
    });
    openCard();
    const titles = () => within(screen.getByRole('navigation', { name: 'Handout titles' }));
    const current = titles().getByRole('button', { name: /The ferryman/ });
    expect(current.getAttribute('aria-current')).toBe('page');
    fireEvent.click(titles().getByRole('button', { name: /Old notice/ }));
    expect(field('Title').value).toBe('Old notice');
    fireEvent.click(titles().getByRole('button', { name: '+ Picture' }));
    expect(screen.getByTestId('picture-upload')).toBeTruthy();
    fireEvent.click(titles().getByRole('button', { name: '+ Document' }));
    expect(field('Title').value).toBe('');
    press('All handouts');
    expect(screen.getAllByTestId('handout-card')).toHaveLength(2);
  });

  it('asks before leaving unsaved text behind', () => {
    studio();
    openCard();
    type('Heading', 'Changed');
    press('All handouts');
    expect(screen.queryByTestId('handout-card')).toBeNull();
    press('Keep editing');
    expect(field('Heading').value).toBe('Changed');
    press('All handouts');
    press('Discard changes');
    expect(screen.getByTestId('handout-card')).toBeTruthy();
  });

  it('drops the question about leaving once the text is saved', () => {
    studio();
    openCard();
    type('Heading', 'Changed');
    press('All handouts');
    press('Save');
    expect(screen.queryByRole('button', { name: 'Discard changes' })).toBeNull();
  });

  it('cannot be left while something is on its way', () => {
    const page = studio();
    openCard();
    type('Heading', 'Changed');
    press('All handouts');
    page.snapshot([handout()], null, true);
    expect(button('All handouts').disabled).toBe(true);
    expect(button('Discard changes').disabled).toBe(true);
  });

  it('takes no typing on a handout just made until the snapshot brings it', async () => {
    const createHandout = vi.fn(async () => 'h-new');
    const page = studio({ handouts: [], api: { createHandout } });
    press('New document');
    type('Title', 'Wanted');
    press('Create');
    await screen.findByRole('button', { name: 'Save' });
    expect(field('Heading').readOnly).toBe(true);
    page.snapshot([handout({ id: 'h-new', title: 'Wanted' })]);
    expect(field('Heading').readOnly).toBe(false);
  });

  it('shows the status and moves it by the rules: no direct way from archived to published', async () => {
    const setHandoutStatus = vi.fn(async () => undefined);
    const page = studio({ api: { setHandoutStatus } });
    openCard();
    expect(status('Draft').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(status('Published'));
    await vi.waitFor(() => expect(setHandoutStatus.mock.calls).toEqual([['h-1', 'publish']]));

    setHandoutStatus.mockClear();
    page.snapshot([handout({ status: 'PUBLISHED' })]);
    expect(status('Published').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(status('Draft'));
    await vi.waitFor(() =>
      expect(setHandoutStatus.mock.calls).toEqual([
        ['h-1', 'archive'],
        ['h-1', 'unarchive'],
      ]),
    );

    page.snapshot([handout({ status: 'ARCHIVED' })]);
    expect(status('Published').disabled).toBe(true);
    expect(status('Draft').disabled).toBe(false);
  });

  it('saves unsaved text before publishing, and publishes nothing if the save is refused', async () => {
    const order: string[] = [];
    const patchHandout = vi.fn(async () => void order.push('patch'));
    const setHandoutStatus = vi.fn(async () => void order.push('publish'));
    studio({ api: { patchHandout, setHandoutStatus } });
    openCard();
    type('Heading', 'New heading');
    fireEvent.click(status('Published'));
    await vi.waitFor(() => expect(order).toEqual(['patch', 'publish']));

    cleanup();
    setHandoutStatus.mockClear();
    patchHandout.mockImplementationOnce(async () => {
      throw new ApiError(400, 'VALIDATION_ERROR', []);
    });
    const page = studio({ api: { patchHandout, setHandoutStatus } });
    openCard();
    type('Heading', 'Refused');
    fireEvent.click(status('Published'));
    await page.act.mock.results[0]!.value;
    expect(setHandoutStatus).not.toHaveBeenCalled();
  });

  it('gives it to characters, a row each, and warns while it is not published', async () => {
    const grantHandout = vi.fn(async () => undefined);
    const page = studio({ api: { grantHandout } });
    openCard();
    const who = () => within(screen.getByRole('group', { name: 'Who gets it' }));
    fireEvent.click(who().getByRole('checkbox', { name: 'Mira' }));
    await vi.waitFor(() => expect(grantHandout).toHaveBeenCalledWith('h-1', 'c-1'));
    expect(who().getByText('They receive it once it is published.')).toBeTruthy();
    page.snapshot([handout({ status: 'PUBLISHED' })]);
    expect(who().queryByText('They receive it once it is published.')).toBeNull();
    expect(screen.getByRole('group', { name: 'Show on…' })).toBeTruthy();
    expect(screen.getByText('only you')).toBeTruthy();
  });

  it('speaks Italian', () => {
    studio({ locale: 'it' });
    press('Apri «The ferryman»');
    expect(screen.getByRole('group', { name: 'Chi lo riceve' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Stato' })).toBeTruthy();
    expect(button('+ Sezione')).toBeTruthy();
    expect(screen.getByText('solo tu')).toBeTruthy();
  });
});
