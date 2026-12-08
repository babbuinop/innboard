// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ApiError, type Api } from '@innboard/client';
import type {
  GmCharactersModule,
  GmDevice,
  GmDevicesModule,
  GmHandout,
  GmHandoutsModule,
} from '@innboard/contracts';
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

const device = (over: Partial<GmDevice> = {}): GmDevice => ({
  id: 'd-1',
  shortId: 'K7QM',
  name: 'Smart TV',
  deviceClass: 'DISPLAY',
  status: 'ASSIGNED',
  online: true,
  roundTripMs: null,
  characterId: null,
  label: null,
  lastSeenAt: null,
  ...over,
});

const devicesOf = (...devices: GmDevice[]): GmDevicesModule => ({
  mode: 'SESSION',
  lan: [],
  tabletTokenExpiresAt: null,
  devices,
});

function open(
  props: {
    handouts?: GmHandoutsModule | null;
    characters?: GmCharactersModule | null;
    devices?: GmDevicesModule | null;
    api?: Partial<Record<keyof Api, unknown>>;
    error?: ApiError | null;
    locale?: 'en' | 'it';
    layout?: 'page' | 'pane';
  } = {},
) {
  const act = vi.fn(async (action: () => Promise<unknown>) => void (await action()));
  const page = render(
    withLocale(
      props.locale ?? 'en',
      // The list is Session mode's pane; the studio's page, a board, has its own tests below.
      <HandoutsScreen
        layout={props.layout ?? 'pane'}
        handouts={props.handouts === undefined ? { handouts: [handout()] } : props.handouts}
        characters={props.characters === undefined ? CHARACTERS : props.characters}
        devices={props.devices === undefined ? devicesOf() : props.devices}
        api={fakeApi(props.api)}
        busy={false}
        act={act}
        error={props.error ?? null}
      />,
    ),
  );
  return { ...page, act };
}

const field = (name: string | RegExp) => screen.getByLabelText(name);
const type = (name: string | RegExp, value: string) =>
  fireEvent.change(field(name), { target: { value } });

describe('the Handouts screen', () => {
  it('lists the library with each handout’s status, and says so when it is empty', () => {
    open();
    const row = screen.getByTestId('handout-row');
    expect(row.textContent).toContain('The ferryman');
    expect(row.textContent).toContain('Draft');
    cleanup();
    open({ handouts: { handouts: [] } });
    expect(screen.getByTestId('handouts-empty').textContent).toBe('No handouts yet.');
  });

  it('writes a new document handout and sends exactly what the GM typed', async () => {
    const createHandout = vi.fn(async () => 'h-new');
    open({ handouts: { handouts: [] }, api: { createHandout } });
    fireEvent.click(screen.getByRole('button', { name: 'New document' }));
    type('Title', 'Wanted');
    type('GM notes', 'The reward is fake.');
    type('Heading', 'Wanted: the Grey Fox');
    fireEvent.click(screen.getByRole('button', { name: 'Add a section' }));
    type('Label of section 1', 'Reward');
    type('Text of section 1', '100 gold\nalive');
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    await vi.waitFor(() => expect(createHandout).toHaveBeenCalledTimes(1));
    expect(createHandout).toHaveBeenCalledWith({
      title: 'Wanted',
      description: '',
      gmNotes: 'The reward is fake.',
      document: {
        heading: 'Wanted: the Grey Fox',
        subtitle: '',
        sections: [{ label: 'Reward', text: '100 gold\nalive' }],
        quote: '',
      },
    });
    // The editor stays on what was just made, so a second press saves instead of making a copy.
    expect(await screen.findByRole('button', { name: 'Save' })).toBeTruthy();
  });

  it('edits a handout: every field comes filled in, and Save sends the change', async () => {
    const patchHandout = vi.fn(async () => undefined);
    open({ api: { patchHandout } });
    fireEvent.click(
      within(screen.getByTestId('handout-row')).getByRole('button', { name: 'Edit' }),
    );
    expect((field('Title') as HTMLInputElement).value).toBe('The ferryman');
    expect((field('GM notes') as HTMLTextAreaElement).value).toBe('He works for the smugglers.');
    expect((field('Quote') as HTMLTextAreaElement).value).toBe('Two coppers, or swim.');
    expect((field('Text of section 1') as HTMLTextAreaElement).value).toBe('Grey beard.');

    type('Title', 'The old ferryman');
    fireEvent.click(screen.getByRole('button', { name: 'Remove section 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(patchHandout).toHaveBeenCalledTimes(1));
    expect(patchHandout).toHaveBeenCalledWith('h-1', {
      title: 'The old ferryman',
      description: 'Met at the river crossing.',
      gmNotes: 'He works for the smugglers.',
      document: {
        heading: 'Oswin the ferryman',
        subtitle: 'Keeper of the crossing',
        sections: [],
        quote: 'Two coppers, or swim.',
      },
    });
  });

  it('offers at most eight sections', () => {
    open({ handouts: { handouts: [] } });
    fireEvent.click(screen.getByRole('button', { name: 'New document' }));
    const add = screen.getByRole('button', { name: 'Add a section' }) as HTMLButtonElement;
    for (let i = 0; i < 8; i += 1) fireEvent.click(add);
    expect(screen.getAllByLabelText(/^Label of section/)).toHaveLength(8);
    expect(add.disabled).toBe(true);
  });

  it('deletes only after asking', async () => {
    const deleteHandout = vi.fn(async () => undefined);
    open({ api: { deleteHandout } });
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(deleteHandout).not.toHaveBeenCalled();
    expect(screen.getByRole('group', { name: 'Delete “The ferryman” for good?' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Yes, delete' }));
    await vi.waitFor(() => expect(deleteHandout).toHaveBeenCalledWith('h-1'));
  });

  it('offers the moves each status allows: publish or archive a draft, archive a published one, unarchive an archived one', async () => {
    const setHandoutStatus = vi.fn(async () => undefined);
    const names = (row: HTMLElement) =>
      within(row)
        .getAllByRole('button')
        .map((button) => button.textContent);
    open({
      api: { setHandoutStatus },
      handouts: {
        handouts: [
          handout({ id: 'd', title: 'Draft', status: 'DRAFT' }),
          handout({ id: 'p', title: 'Live', status: 'PUBLISHED' }),
          handout({ id: 'a', title: 'Old', status: 'ARCHIVED' }),
        ],
      },
    });
    // The archived one waits behind the filter.
    const [draft, live] = screen.getAllByTestId('handout-row');
    expect(names(draft!)).toEqual(expect.arrayContaining(['Publish', 'Archive']));
    expect(names(draft!)).not.toContain('Unarchive');
    expect(names(live!)).toContain('Archive');
    expect(names(live!)).not.toContain('Publish');
    expect(within(live!).getByText('Published')).toBeTruthy();

    fireEvent.click(within(draft!).getByRole('button', { name: 'Publish' }));
    await vi.waitFor(() => expect(setHandoutStatus).toHaveBeenCalledWith('d', 'publish'));
    fireEvent.click(within(live!).getByRole('button', { name: 'Archive' }));
    await vi.waitFor(() => expect(setHandoutStatus).toHaveBeenCalledWith('p', 'archive'));

    fireEvent.click(screen.getByRole('checkbox', { name: 'Show archived (1)' }));
    const archived = screen.getAllByTestId('handout-row')[2]!;
    expect(names(archived)).toContain('Unarchive');
    expect(names(archived)).not.toContain('Archive');
    fireEvent.click(within(archived).getByRole('button', { name: 'Unarchive' }));
    await vi.waitFor(() => expect(setHandoutStatus).toHaveBeenCalledWith('a', 'unarchive'));
  });

  it('keeps archived handouts behind a filter, and counts them', () => {
    open({
      handouts: {
        handouts: [
          handout({ id: 'd', title: 'Draft' }),
          handout({ id: 'a', title: 'Old letter', status: 'ARCHIVED' }),
          handout({ id: 'b', title: 'Old card', status: 'ARCHIVED' }),
        ],
      },
    });
    expect(screen.getAllByTestId('handout-row').map((row) => row.textContent)).toEqual([
      expect.stringContaining('Draft'),
    ]);
    const filter = screen.getByRole('checkbox', { name: 'Show archived (2)' }) as HTMLInputElement;
    expect(filter.checked).toBe(false);
    fireEvent.click(filter);
    expect(screen.getAllByTestId('handout-row')).toHaveLength(3);
    fireEvent.click(filter);
    expect(screen.getAllByTestId('handout-row')).toHaveLength(1);
  });

  it('has no archived filter when nothing is archived', () => {
    open();
    expect(screen.queryByRole('checkbox', { name: /Show archived/ })).toBeNull();
  });

  it('shows who holds a grant as a checkbox per character, and grants or revokes with one press', async () => {
    const grantHandout = vi.fn(async () => undefined);
    const revokeHandout = vi.fn(async () => undefined);
    open({
      api: { grantHandout, revokeHandout },
      handouts: { handouts: [handout({ grantedTo: ['c-1'] })] },
    });
    const row = screen.getByTestId('handout-row');
    const group = within(row).getByRole('group', { name: 'Granted to' });
    const mira = within(group).getByRole('checkbox', { name: 'Mira' }) as HTMLInputElement;
    const bran = within(group).getByRole('checkbox', { name: 'Bran' }) as HTMLInputElement;
    expect([mira.checked, bran.checked]).toEqual([true, false]);

    fireEvent.click(bran);
    await vi.waitFor(() => expect(grantHandout).toHaveBeenCalledWith('h-1', 'c-2'));
    fireEvent.click(mira);
    await vi.waitFor(() => expect(revokeHandout).toHaveBeenCalledWith('h-1', 'c-1'));
    expect(grantHandout).toHaveBeenCalledTimes(1);
    expect(revokeHandout).toHaveBeenCalledTimes(1);
  });

  it('can grant a draft and an archived handout, and says a grant takes effect only while published', () => {
    open({
      handouts: {
        handouts: [handout({ status: 'DRAFT' }), handout({ id: 'a', status: 'ARCHIVED' })],
      },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: /Show archived/ }));
    for (const row of screen.getAllByTestId('handout-row')) {
      expect(within(row).getByRole('checkbox', { name: 'Mira' })).toBeTruthy();
      expect(row.textContent).toContain(
        'A grant takes effect only while the handout is published.',
      );
    }
  });

  it('says so when there is no character to grant to', () => {
    open({ characters: { characters: [] } });
    expect(screen.getByTestId('handout-row').textContent).toContain(
      'No characters yet. Create them in Characters and tokens.',
    );
    cleanup();
    open({ characters: null });
    expect(screen.queryByRole('checkbox', { name: 'Mira' })).toBeNull();
  });

  it('speaks Italian: Pubblica, Archivia, Riattiva, and the grants', () => {
    open({
      locale: 'it',
      handouts: {
        handouts: [handout({ id: 'd', status: 'DRAFT' }), handout({ id: 'a', status: 'ARCHIVED' })],
      },
    });
    const draft = screen.getByTestId('handout-row');
    expect(within(draft).getByRole('button', { name: 'Pubblica' })).toBeTruthy();
    expect(within(draft).getByRole('button', { name: 'Archivia' })).toBeTruthy();
    expect(within(draft).getByRole('group', { name: 'Concesso a' })).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Mostra gli archiviati (1)' }));
    expect(screen.getByRole('button', { name: 'Riattiva' })).toBeTruthy();
  });

  it('shows text that looks like markup as text', () => {
    const { container } = open({
      handouts: { handouts: [handout({ title: '<b>bold</b><img src=x>' })] },
    });
    expect(screen.getByTestId('handout-row').textContent).toContain('<b>bold</b><img src=x>');
    expect(container.querySelector('b, img')).toBeNull();
  });

  it('puts a refused field’s reason next to it, in the GM’s language, and only in the editor it belongs to', () => {
    const refused = new ApiError(400, 'VALIDATION_ERROR', [
      { field: 'title', code: 'REQUIRED' },
      { field: 'document.sections.0.text', code: 'TOO_LONG', params: { max: 600 } },
    ]);
    const screenWith = (error: ApiError | null) =>
      withLocale(
        'it',
        <HandoutsScreen
          layout="pane"
          handouts={{ handouts: [handout()] }}
          characters={CHARACTERS}
          devices={devicesOf()}
          api={fakeApi()}
          busy={false}
          act={vi.fn()}
          error={error}
        />,
      );
    const { rerender } = render(screenWith(null));
    fireEvent.click(screen.getByRole('button', { name: 'Modifica' }));
    // The GM presses Save, and the server refuses.
    rerender(screenWith(refused));
    expect(field('Titolo').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Questo campo è obbligatorio.')).toBeTruthy();
    expect(screen.getByText('Usa al massimo 600 caratteri.')).toBeTruthy();
    expect(field('Testo della sezione 1').getAttribute('aria-invalid')).toBe('true');

    // Another editor opened while that refusal is still the last error: nothing is marked there.
    fireEvent.click(screen.getByRole('button', { name: 'Nuovo documento' }));
    expect(field('Titolo').getAttribute('aria-invalid')).toBeNull();
    expect(screen.queryByText('Questo campo è obbligatorio.')).toBeNull();
  });
});

describe('showing a handout on a screen', () => {
  const published = (over: Partial<GmHandout> = {}) => handout({ status: 'PUBLISHED', ...over });
  const TVS = devicesOf(
    device({ id: 'tv-a', shortId: 'K7QM', label: 'Living room' }),
    device({ id: 'tv-b', shortId: 'R2XN' }),
  );

  it('offers the tablet and each TV, by label or by short ID, on a published document', () => {
    open({ handouts: { handouts: [published()] }, devices: TVS });
    const menu = within(screen.getByTestId('handout-row')).getByRole('group', {
      name: 'Show on…',
    });
    expect(
      within(menu)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Tablet', 'TV Living room', 'TV R2XN']);
  });

  it('shows the handout on the chosen screen, by the target the server knows', () => {
    const showHandout = vi.fn(async () => undefined);
    open({ handouts: { handouts: [published()] }, devices: TVS, api: { showHandout } });
    const menu = within(screen.getByTestId('handout-row')).getByRole('group', {
      name: 'Show on…',
    });
    fireEvent.click(within(menu).getByRole('button', { name: 'Tablet' }));
    fireEvent.click(within(menu).getByRole('button', { name: 'TV R2XN' }));
    expect(showHandout.mock.calls).toEqual([
      ['interactive', 'h-1'],
      ['tv-b', 'h-1'],
    ]);
  });

  it('offers nothing for a draft or an archived handout', () => {
    open({
      handouts: {
        handouts: [handout({ id: 'd', status: 'DRAFT' }), handout({ id: 'a', status: 'ARCHIVED' })],
      },
      devices: TVS,
    });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show archived (1)' }));
    expect(screen.queryByRole('group', { name: 'Show on…' })).toBeNull();
  });

  it('offers the screens on a published picture too, and shows it by its id', () => {
    const showHandout = vi.fn(async () => undefined);
    open({
      handouts: {
        handouts: [
          published({
            id: 'p',
            contentType: 'IMAGE',
            document: null,
            image: { url: '/x?k=1', width: 10, height: 10 },
          }),
        ],
      },
      devices: TVS,
      api: { showHandout },
    });
    const menu = screen.getByRole('group', { name: 'Show on…' });
    fireEvent.click(within(menu).getByRole('button', { name: 'TV R2XN' }));
    expect(showHandout.mock.calls).toEqual([['tv-b', 'p']]);
  });

  it('leaves a waiting, revoked or non-display device out of the screens', () => {
    open({
      handouts: { handouts: [published()] },
      devices: devicesOf(
        device({ id: 'w', shortId: 'WAIT', status: 'WAITING', deviceClass: null }),
        device({ id: 'r', shortId: 'GONE', status: 'REVOKED', deviceClass: null }),
        device({ id: 'p', shortId: 'PHON', deviceClass: 'PLAYER' }),
        device({ id: 'i', shortId: 'TABL', deviceClass: 'INTERACTIVE' }),
        device({ id: 'tv', shortId: 'GOOD' }),
      ),
    });
    const menu = screen.getByRole('group', { name: 'Show on…' });
    expect(
      within(menu)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Tablet', 'TV GOOD']);
  });

  it('marks the screen that already shows it, and lists what each screen shows with Back to the map', () => {
    const showHandout = vi.fn(async () => undefined);
    open({
      handouts: { handouts: [published({ shownOn: ['tv-a', 'interactive'] })] },
      devices: TVS,
      api: { showHandout },
    });
    const menu = screen.getByRole('group', { name: 'Show on…' });
    expect(within(menu).getByRole('button', { name: 'Tablet' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(within(menu).getByRole('button', { name: 'TV R2XN' }).getAttribute('aria-pressed')).toBe(
      'false',
    );

    const rows = screen.getAllByTestId('screen-row');
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining('Tablet'),
      expect.stringContaining('TV Living room'),
      expect.stringContaining('TV R2XN'),
    ]);
    expect(rows[0]!.textContent).toContain('The ferryman');
    expect(rows[1]!.textContent).toContain('The ferryman');
    expect(rows[2]!.textContent).toContain('The map');

    // Only a screen that shows a handout has a way back, and it sends null for that screen alone.
    expect(within(rows[2]!).queryByRole('button')).toBeNull();
    fireEvent.click(within(rows[1]!).getByRole('button', { name: 'Back to the map' }));
    expect(showHandout).toHaveBeenCalledExactlyOnceWith('tv-a', null);
  });

  it('says what a screen shows as text, even when the title looks like markup', () => {
    const { container } = open({
      handouts: {
        handouts: [published({ title: '<b>bold</b><img src=x>', shownOn: ['interactive'] })],
      },
    });
    expect(screen.getAllByTestId('screen-row')[0]!.textContent).toContain('<b>bold</b><img src=x>');
    expect(container.querySelector('b, img')).toBeNull();
  });

  it('speaks Italian: Mostra su…, Torna alla mappa', () => {
    open({
      locale: 'it',
      handouts: { handouts: [published({ shownOn: ['tv-a'] })] },
      devices: TVS,
    });
    const menu = screen.getByRole('group', { name: 'Mostra su…' });
    expect(within(menu).getByRole('button', { name: 'TV Living room' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Torna alla mappa' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Schermi' })).toBeTruthy();
  });
});

describe('the studio’s handout board', () => {
  const library = {
    handouts: [
      handout({ id: 'd', title: 'A plan', status: 'DRAFT' }),
      handout({ id: 'p', title: 'A letter', status: 'PUBLISHED', grantedTo: ['c-1', 'c-2'] }),
      handout({ id: 'a', title: 'A notice', status: 'ARCHIVED' }),
    ],
  };
  const board = (props: Parameters<typeof open>[0] = {}) =>
    open({ handouts: library, layout: 'page', ...props });
  const column = (name: string) => within(screen.getByRole('region', { name }));
  const moves = (name: string) =>
    column(name)
      .getAllByRole('button')
      .map((button) => button.textContent)
      .filter((text) => text !== '');

  it('puts each handout in its status’s column, with only that column’s moves', () => {
    board();
    expect(column('Drafts').getByTestId('handout-card').textContent).toContain('A plan');
    expect(column('Published').getByTestId('handout-card').textContent).toContain('A letter');
    expect(column('Archived').getByTestId('handout-card').textContent).toContain('A notice');
    expect(moves('Drafts')).toEqual(['Publish']);
    expect(moves('Published')).toEqual(['Unpublish', 'Archive']);
    expect(moves('Archived')).toEqual(['Unarchive']);
  });

  it('moves with one tap; unpublish is archive then unarchive, as there is no direct way back', async () => {
    const setHandoutStatus = vi.fn(async () => undefined);
    board({ api: { setHandoutStatus } });
    const tap = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

    tap('Publish');
    tap('Archive');
    tap('Unarchive');
    await vi.waitFor(() => expect(setHandoutStatus).toHaveBeenCalledTimes(3));
    expect(setHandoutStatus.mock.calls).toEqual([
      ['d', 'publish'],
      ['p', 'archive'],
      ['a', 'unarchive'],
    ]);

    setHandoutStatus.mockClear();
    tap('Unpublish');
    await vi.waitFor(() => expect(setHandoutStatus).toHaveBeenCalledTimes(2));
    expect(setHandoutStatus.mock.calls).toEqual([
      ['p', 'archive'],
      ['p', 'unarchive'],
    ]);
  });

  it('does not unarchive what could not be archived: the refusal goes to the console as it is', async () => {
    const refused = new ApiError(422, 'BUSINESS_RULE_VIOLATION', [{ code: 'CANNOT_ARCHIVE' }]);
    const setHandoutStatus = vi.fn(async () => Promise.reject(refused));
    const act = vi.fn((action: () => Promise<unknown>) => action().then(() => undefined));
    render(
      withLocale(
        'en',
        <HandoutsScreen
          handouts={library}
          characters={CHARACTERS}
          devices={devicesOf()}
          api={fakeApi({ setHandoutStatus })}
          busy={false}
          act={(action) => act(action).catch(() => undefined)}
          error={null}
        />,
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Unpublish' }));
    await expect(act.mock.results[0]!.value).rejects.toBe(refused);
    expect(setHandoutStatus).toHaveBeenCalledExactlyOnceWith('p', 'archive');
  });

  it('shows a peek of the handout itself and who it is granted to, never the GM notes', () => {
    board();
    const card = column('Published').getByTestId('handout-card');
    expect(within(card).getByTestId('handout-document').textContent).toContain('Grey beard.');
    expect(card.textContent).not.toContain('He works for the smugglers.');
    expect(
      within(card)
        .getAllByTestId('grant-initial')
        .map((initial) => initial.textContent),
    ).toEqual(['M', 'B']);
    expect(card.textContent).toContain('Granted to Mira and Bran');
    expect(column('Drafts').queryAllByTestId('grant-initial')).toEqual([]);
  });

  it('peeks at a picture with the picture, and inserts every text as text', () => {
    const { container } = board({
      handouts: {
        handouts: [
          handout({
            title: '<i>x</i>',
            contentType: 'IMAGE',
            document: null,
            image: { url: '/x?k=1', width: 10, height: 10 },
          }),
        ],
      },
    });
    const card = screen.getByTestId('handout-card');
    expect(within(card).getByTestId('handout-picture')).toBeTruthy();
    expect(card.textContent).toContain('<i>x</i>');
    expect(container.querySelector('i')).toBeNull();
  });

  it('opens a card on the handout itself, and goes back to the board, also after deleting it', async () => {
    const deleteHandout = vi.fn(async () => undefined);
    board({ api: { deleteHandout } });
    fireEvent.click(screen.getByRole('button', { name: 'Open “A letter”' }));
    expect((field('Title') as HTMLTextAreaElement).value).toBe('A letter');
    expect(screen.queryByTestId('handout-card')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'All handouts' }));
    expect(screen.getAllByTestId('handout-card')).toHaveLength(3);

    fireEvent.click(screen.getByRole('button', { name: 'Open “A letter”' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, delete' }));
    await vi.waitFor(() => expect(screen.queryByTestId('handout-editor')).toBeNull());
    expect(deleteHandout).toHaveBeenCalledWith('p');
    expect(screen.getAllByTestId('handout-card')).toHaveLength(3);
  });

  it('starts a new document or picture from the top, and says when there is nothing yet', () => {
    board({ handouts: { handouts: [] } });
    expect(screen.getByTestId('handouts-empty').textContent).toBe('No handouts yet.');
    fireEvent.click(screen.getByRole('button', { name: 'New document' }));
    expect(screen.getByTestId('handout-editor')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'All handouts' }));
    fireEvent.click(screen.getByRole('button', { name: 'New picture' }));
    expect(screen.getByTestId('picture-upload')).toBeTruthy();
  });

  it('keeps a way back to the map on the board while a screen shows a handout', () => {
    board();
    expect(screen.queryByTestId('screen-row')).toBeNull();
    cleanup();
    board({
      handouts: { handouts: [handout({ status: 'PUBLISHED', shownOn: ['interactive'] })] },
    });
    expect(screen.getByRole('button', { name: 'Back to the map' })).toBeTruthy();
  });

  it('speaks Italian', () => {
    board({ locale: 'it' });
    expect(column('Bozze').getByRole('button', { name: 'Pubblica' })).toBeTruthy();
    expect(column('Pubblicati').getByRole('button', { name: 'Ritira' })).toBeTruthy();
    expect(column('Archiviati').getByRole('button', { name: 'Riattiva' })).toBeTruthy();
  });
});

describe('the studio’s handout board while something is on its way', () => {
  const screenAt = (busy: boolean) =>
    withLocale(
      'en',
      <HandoutsScreen
        handouts={{ handouts: [handout()] }}
        characters={CHARACTERS}
        devices={devicesOf()}
        api={fakeApi()}
        busy={busy}
        act={vi.fn()}
        error={null}
      />,
    );

  it('opens no card until it has arrived, so a new handout cannot land under another one’s text', () => {
    render(screenAt(true));
    fireEvent.click(screen.getByRole('button', { name: 'Open “The ferryman”' }));
    expect(screen.queryByTestId('handout-editor')).toBeNull();
  });

  it('keeps the keyboard’s place: on All handouts after opening, back on the card after leaving', () => {
    render(screenAt(false));
    fireEvent.click(screen.getByRole('button', { name: 'Open “The ferryman”' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'All handouts' }));
    fireEvent.click(screen.getByRole('button', { name: 'All handouts' }));
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Open “The ferryman”' }),
    );
  });
});
