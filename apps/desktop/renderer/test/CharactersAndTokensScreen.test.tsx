// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ApiError, type Api } from '@innboard/client';
import type {
  GmCharactersModule,
  GmHandout,
  GmHandoutsModule,
  GmTokensModule,
} from '@innboard/contracts';
import { CharactersAndTokensScreen } from '../src/CharactersAndTokensScreen.js';
import { fakeApi, withLocale } from './support/testing.js';

afterEach(cleanup);

const miraDefinition = {
  id: 'def-mira',
  name: 'Mira',
  glyph: 'M',
  color: '#2f6fb3',
  characterId: 'c-1',
  nameOnTv: false,
  placed: 0,
};
const goblinDefinition = {
  id: 'def-goblin',
  name: 'Goblin',
  glyph: 'G',
  color: '#b23a3a',
  characterId: null,
  nameOnTv: false,
  placed: 2,
};
const instance = (n: number, over: Record<string, unknown> = {}) => ({
  id: `t-${n}`,
  definitionId: 'def-goblin',
  mapId: 'm-1',
  number: n,
  label: `Goblin ${n}`,
  column: 0,
  row: n - 1,
  hidden: false,
  ...over,
});

const characters = (held = false, label: string | null = null): GmCharactersModule => ({
  characters: [
    {
      id: 'c-1',
      name: 'Mira',
      portrait: null,
      heldBy: held ? { deviceId: 'dev-9', shortId: 'K7P2', label } : null,
    },
  ],
});
const tokens = (over: Partial<GmTokensModule> = {}): GmTokensModule => ({
  definitions: [miraDefinition, goblinDefinition],
  instances: [instance(1), instance(2, { hidden: true })],
  ...over,
});

function open(
  props: {
    characters?: GmCharactersModule | null;
    tokens?: GmTokensModule | null;
    handouts?: GmHandoutsModule | null;
    sessionOpen?: boolean;
    error?: ApiError | null;
    api?: Partial<Record<keyof Api, unknown>>;
    locale?: 'en' | 'it';
  } = {},
) {
  const act = vi.fn(async (action: () => Promise<unknown>) => void (await action()));
  const api = fakeApi(props.api);
  const screenWith = (next: typeof props) => {
    const all = { ...props, ...next };
    return withLocale(
      all.locale ?? 'en',
      <CharactersAndTokensScreen
        characters={all.characters === undefined ? characters() : all.characters}
        tokens={all.tokens === undefined ? tokens() : all.tokens}
        handouts={all.handouts ?? null}
        sessionOpen={all.sessionOpen ?? true}
        error={all.error ?? null}
        api={api}
        busy={false}
        act={act}
      />,
    );
  };
  const page = render(screenWith({}));
  /** The server's next snapshot, or the session starting and ending. */
  const update = (next: typeof props) => page.rerender(screenWith(next));
  return { ...page, act, update };
}

const click = (name: string | RegExp, within_: HTMLElement = document.body) =>
  fireEvent.click(within(within_).getByRole('button', { name }));
const type = (label: string, value: string) =>
  fireEvent.change(within(sheet()).getByLabelText(label), { target: { value } });
const sheet = () => screen.getByRole('dialog');
const noSheet = () => expect(screen.queryByRole('dialog')).toBeNull();
const openCharacter = () => fireEvent.click(screen.getByTestId('character-card'));
const openToken = () => fireEvent.click(screen.getByTestId('definition-card'));

const handout = (id: string, title: string, grantedTo: string[]): GmHandout => ({
  id,
  title,
  description: '',
  gmNotes: 'a secret of the GM',
  contentType: 'DOCUMENT',
  status: 'DRAFT',
  document: { heading: title, subtitle: '', sections: [], quote: '' },
  grantedTo,
  shownOn: [],
  image: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});
const library: GmHandoutsModule = {
  handouts: [handout('h-1', 'The ferryman', ['c-1']), handout('h-2', 'The map', ['c-2'])],
};

describe('the character cards', () => {
  it('show the initial, the name, the phone and the number of handouts', () => {
    open({ characters: characters(true), handouts: library });
    const card = screen.getByTestId('character-card');
    expect(within(card).getByTestId('character-initial').textContent).toBe('M');
    expect(within(card).getByText('Mira')).toBeTruthy();
    expect(within(card).getByText('Phone K7P2')).toBeTruthy();
    expect(within(card).getByText('1 handout')).toBeTruthy();
    noSheet();
  });

  it('show the holding phone label next to its ID', () => {
    open({ characters: characters(true, 'Marco phone') });
    expect(screen.getByText('Phone K7P2 · Marco phone')).toBeTruthy();
  });

  it('say when no phone holds a character and it has no handouts', () => {
    open();
    expect(screen.getByText('No phone yet')).toBeTruthy();
    expect(screen.getByText('No handouts')).toBeTruthy();
  });

  it('say so when there are none, and show nothing while the first snapshot has not arrived', () => {
    open({ characters: { characters: [] } });
    expect(screen.getByTestId('characters-empty')).toBeTruthy();
    cleanup();
    open({ characters: null });
    expect(screen.queryByTestId('characters-empty')).toBeNull();
  });
});

describe('a character added, edited and deleted', () => {
  it('is added from its card, and the sheet turns into its editor', async () => {
    const createCharacter = vi.fn().mockResolvedValue('c-1');
    const page = open({ characters: { characters: [] }, api: { createCharacter } });
    click('New character');
    type('Name', '  Mira ');
    click('Add character', sheet());
    await waitFor(() => expect(createCharacter).toHaveBeenCalledWith('Mira'));
    // Until the snapshot brings it, a second press cannot make a second one.
    await waitFor(() =>
      expect(
        (within(sheet()).getByRole('button', { name: 'Add character' }) as HTMLButtonElement)
          .disabled,
      ).toBe(true),
    );
    page.update({ characters: characters() });
    expect(within(sheet()).getByRole('heading', { name: 'Mira' })).toBeTruthy();
    expect(within(sheet()).getByRole('button', { name: 'Delete' })).toBeTruthy();
  });

  it('is renamed in the sheet', async () => {
    const renameCharacter = vi.fn().mockResolvedValue(undefined);
    open({ api: { renameCharacter } });
    openCharacter();
    const save = within(sheet()).getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    type('Name', 'Mirabel');
    click('Save', sheet());
    await waitFor(() => expect(renameCharacter).toHaveBeenCalledWith('c-1', 'Mirabel'));
  });

  it('gets a portrait from a chosen file, and loses it on request', async () => {
    const setCharacterPortrait = vi.fn().mockResolvedValue(undefined);
    const removeCharacterPortrait = vi.fn().mockResolvedValue(undefined);
    const api = { setCharacterPortrait, removeCharacterPortrait };
    const page = open({ api });
    openCharacter();
    expect(within(sheet()).queryByRole('button', { name: 'Remove the portrait' })).toBeNull();
    const file = new File([new Uint8Array([1, 2, 3])], 'mira.png', { type: 'image/png' });
    fireEvent.change(within(sheet()).getByLabelText('Upload a portrait'), {
      target: { files: [file] },
    });
    await waitFor(() => expect(setCharacterPortrait).toHaveBeenCalledWith('c-1', file));

    page.update({
      characters: {
        characters: [
          { ...characters().characters[0]!, portrait: '/api/v1/campaigns/x/portraits/p' },
        ],
      },
    });
    expect(within(sheet()).getByRole('img', { name: 'Portrait of Mira' }).getAttribute('src')).toBe(
      '/api/v1/campaigns/x/portraits/p',
    );
    click('Remove the portrait', sheet());
    await waitFor(() => expect(removeCharacterPortrait).toHaveBeenCalledWith('c-1'));
  });

  it('is deleted only after the confirmation, which closes the sheet', async () => {
    const deleteCharacter = vi.fn().mockResolvedValue(undefined);
    open({ api: { deleteCharacter } });
    openCharacter();
    click('Delete', sheet());
    expect(deleteCharacter).not.toHaveBeenCalled();
    expect(screen.getByText(/Delete Mira, its token/)).toBeTruthy();
    click('Yes, delete', sheet());
    await waitFor(() => expect(deleteCharacter).toHaveBeenCalledWith('c-1'));
    await waitFor(noSheet);
  });

  it('is freed from its phone in the sheet', async () => {
    const freeDeviceCharacter = vi.fn().mockResolvedValue(undefined);
    open({ characters: characters(true), api: { freeDeviceCharacter } });
    openCharacter();
    expect(within(sheet()).getByText('Held by phone K7P2')).toBeTruthy();
    click('Free it', sheet());
    await waitFor(() => expect(freeDeviceCharacter).toHaveBeenCalledWith('dev-9'));
  });

  it('offers no "Free it" when nobody holds it', () => {
    open();
    openCharacter();
    expect(within(sheet()).queryByRole('button', { name: 'Free it' })).toBeNull();
  });

  it('lists the handouts granted to it, by title only', () => {
    open({ handouts: library });
    openCharacter();
    expect(within(sheet()).getByText('The ferryman')).toBeTruthy();
    expect(within(sheet()).getByText('Draft')).toBeTruthy();
    expect(within(sheet()).queryByText('The map')).toBeNull();
    expect(sheet().textContent).not.toContain('a secret of the GM');
  });

  it('closes with the corner button, forgetting what was typed', () => {
    open();
    openCharacter();
    type('Name', 'Nobody');
    click('Close', sheet());
    noSheet();
    openCharacter();
    expect((within(sheet()).getByLabelText('Name') as HTMLInputElement).value).toBe('Mira');
  });

  it('does not repeat in a new sheet a refusal from before it opened', () => {
    open({ error: new ApiError(409, 'CONFLICT') });
    openCharacter();
    expect(within(sheet()).queryByRole('alert')).toBeNull();
  });

  it('says in the sheet why the server refused', () => {
    const page = open();
    openCharacter();
    page.update({
      error: new ApiError(422, 'VALIDATION_ERROR', [
        { field: 'name', code: 'TOO_LONG', params: { max: 60 } },
      ]),
    });
    expect(within(sheet()).getByRole('alert').textContent).toContain('Use at most 60 characters.');
  });
});

describe('the QR code of a character', () => {
  const qrApi = () =>
    vi.fn().mockResolvedValue({
      url: 'http://192.168.1.50:47821/join?t=secret',
      qr: { size: 21, path: 'M0 0h1v1H0z' },
      expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
    });

  it('opens one phone onto it, with a countdown, and can be hidden', async () => {
    const characterQr = qrApi();
    open({ api: { characterQr } });
    expect(characterQr).not.toHaveBeenCalled();
    openCharacter();
    click('QR code', sheet());
    const shown = await screen.findByTestId('character-qr');
    expect(characterQr).toHaveBeenCalledWith('c-1');
    expect(within(shown).getByRole('img', { name: 'QR code to play Mira' })).toBeTruthy();
    expect(within(shown).getByText(/Expires in (5:00|4:5\d)/)).toBeTruthy();
    // The address with the secret is never written out as text.
    expect(document.body.textContent).not.toContain('secret');
    click('Hide the code', shown);
    expect(screen.queryByTestId('character-qr')).toBeNull();
  });

  it('is greyed while no session runs, and says why', () => {
    open({ sessionOpen: false });
    openCharacter();
    const button = within(sheet()).getByRole('button', { name: 'QR code' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(within(sheet()).getByText(/Start the session first/)).toBeTruthy();
  });

  it('leaves the screen when the session ends', async () => {
    const page = open({ api: { characterQr: qrApi() } });
    openCharacter();
    click('QR code', sheet());
    await screen.findByTestId('character-qr');
    page.update({ sessionOpen: false });
    expect(screen.queryByTestId('character-qr')).toBeNull();
  });
});

describe('a delete the server answers late', () => {
  it('leaves alone a sheet opened in the meantime', async () => {
    let answer = () => {};
    const deleteCharacter = vi.fn(() => new Promise<void>((resolve) => (answer = resolve)));
    open({ api: { deleteCharacter } });
    openCharacter();
    click('Delete', sheet());
    click('Yes, delete', sheet());
    click('Close', sheet());
    openToken();
    await act(async () => answer());
    expect(within(sheet()).getByRole('heading', { name: 'Goblin' })).toBeTruthy();
  });
});

describe('the token coins', () => {
  it('show each NPC token with its name and how many copies are on maps, and no player character', () => {
    open();
    const card = screen.getByTestId('definition-card');
    expect(within(card).getByText('Goblin')).toBeTruthy();
    expect(within(card).getByText('2 on maps')).toBeTruthy();
    expect(within(card).getByTestId('token-chip').textContent).toBe('G');
  });

  it('say when one is not placed, and when there is none', () => {
    open({ tokens: tokens({ definitions: [{ ...goblinDefinition, placed: 0 }] }) });
    expect(screen.getByText('Not placed')).toBeTruthy();
    cleanup();
    open({ tokens: tokens({ definitions: [miraDefinition] }) });
    expect(screen.getByTestId('definitions-empty')).toBeTruthy();
  });
});

describe('a token added, edited and deleted', () => {
  it('is added from its card with a name and a colour, leaving the letter to the server', async () => {
    const createTokenDefinition = vi.fn().mockResolvedValue('def-goblin');
    const page = open({
      tokens: tokens({ definitions: [] }),
      api: { createTokenDefinition },
    });
    click('New token');
    type('Name', 'Goblin');
    click('Add token', sheet());
    await waitFor(() =>
      expect(createTokenDefinition).toHaveBeenCalledWith({ name: 'Goblin', color: '#b23a3a' }),
    );
    page.update({ tokens: tokens() });
    expect(within(sheet()).getByRole('heading', { name: 'Goblin' })).toBeTruthy();
    expect(within(sheet()).getByRole('button', { name: 'Delete' })).toBeTruthy();
  });

  it('sends the letter when one was typed', async () => {
    const createTokenDefinition = vi.fn().mockResolvedValue('def-new');
    open({ api: { createTokenDefinition } });
    click('New token');
    type('Name', 'Skeleton');
    type('Letter or symbol', '☠');
    click('Add token', sheet());
    await waitFor(() =>
      expect(createTokenDefinition).toHaveBeenCalledWith({
        name: 'Skeleton',
        glyph: '☠',
        color: '#b23a3a',
      }),
    );
  });

  it('has its name, letter and colour changed in the sheet', async () => {
    const patchTokenDefinition = vi.fn().mockResolvedValue(undefined);
    open({ api: { patchTokenDefinition } });
    openToken();
    const save = () => within(sheet()).getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save().disabled).toBe(true);
    // A token cannot lose its letter.
    type('Letter or symbol', ' ');
    expect(save().disabled).toBe(true);
    type('Name', 'Hobgoblin');
    type('Letter or symbol', 'H');
    type('Colour', '#22dd22');
    click('Save', sheet());
    await waitFor(() =>
      expect(patchTokenDefinition).toHaveBeenCalledWith('def-goblin', {
        name: 'Hobgoblin',
        glyph: 'H',
        color: '#22dd22',
      }),
    );
  });

  it('switches Name on TV on in the sheet, and only for an NPC', async () => {
    const patchTokenDefinition = vi.fn().mockResolvedValue(undefined);
    open({ api: { patchTokenDefinition } });
    openToken();
    const box = within(sheet()).getByLabelText('Name on TV') as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    click('Save', sheet());
    await waitFor(() =>
      expect(patchTokenDefinition).toHaveBeenCalledWith('def-goblin', { nameOnTv: true }),
    );
  });

  it('is deleted only after a confirmation that says how many copies go with it', async () => {
    const deleteTokenDefinition = vi.fn().mockResolvedValue(undefined);
    open({ api: { deleteTokenDefinition } });
    openToken();
    click('Delete', sheet());
    expect(deleteTokenDefinition).not.toHaveBeenCalled();
    expect(within(sheet()).getByText('Delete Goblin and its 2 copies on maps?')).toBeTruthy();
    click('Yes, delete', sheet());
    await waitFor(() => expect(deleteTokenDefinition).toHaveBeenCalledWith('def-goblin'));
    await waitFor(noSheet);
  });
});

describe('the screen', () => {
  it('is in Italian for an Italian GM', () => {
    open({ locale: 'it' });
    expect(screen.getByRole('heading', { name: 'Personaggi e pedine' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Nuovo personaggio' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Nuova pedina' })).toBeTruthy();
  });
});
