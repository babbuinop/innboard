// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { CampaignLibraryEntry } from '@innboard/contracts';
import { App } from '../src/App.js';
import { fakeApi, fakeGmRealtime, gmModule, stubHealth, withLocale } from './support/testing.js';

/*
 * The console's campaign library and campaign page (ADR-030): the library, where the console starts with no campaign
 * open, and the page naming the open one with a way to close it. The server is played by the fake realtime and API.
 */

beforeEach(() => stubHealth((impl) => vi.stubGlobal('fetch', impl)));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const entry = (over: Partial<CampaignLibraryEntry> = {}): CampaignLibraryEntry => ({
  id: 'c-1',
  name: 'The Forgotten Keep',
  description: null,
  path: '/data/campaigns/The Forgotten Keep',
  open: false,
  lastOpenedAt: null,
  createdAt: '2026-11-27T10:00:00.000Z',
  availability: 'AVAILABLE',
  hasPack: false,
  packConfirmed: true,
  archived: false,
  ...over,
});

/** A campaign found open at start-up lands on the Campaign manager; these tests are about the campaign's own page. */
const toCampaignPage = () => fireEvent.click(screen.getByTestId('nav-campaign'));

function mount(api = fakeApi(), locale: 'en' | 'it' = 'en') {
  const rt = fakeGmRealtime();
  render(withLocale(locale, <App api={api} realtime={rt.realtime} />));
  return rt;
}

describe('with no campaign open', () => {
  it('shows the library with each campaign, and no studio screens', async () => {
    const campaigns = vi
      .fn()
      .mockResolvedValue([
        entry(),
        entry({ id: 'c-2', name: 'Moved away', availability: 'MISSING' }),
      ]);
    const rt = mount(fakeApi({ campaigns }));
    act(() => rt.pushCampaign(null));

    const library = await screen.findByTestId('campaign-library');
    await waitFor(() => expect(within(library).getByText('The Forgotten Keep')).toBeTruthy());
    // A campaign whose folder is missing says so and cannot be opened.
    const missing = within(library).getByTestId('campaign-c-2');
    expect(within(missing).getByText('Moved away')).toBeTruthy();
    expect(within(missing).getByText('Folder missing')).toBeTruthy();
    // Where each campaign lives (story 7).
    expect(
      within(within(library).getByTestId('campaign-c-1')).getByTestId('campaign-path').textContent,
    ).toBe('/data/campaigns/The Forgotten Keep');
    expect(
      (within(missing).getByRole('button', { name: 'Open' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(screen.queryByTestId('nav-campaign')).toBeNull();
    expect(screen.queryByTestId('nav-maps')).toBeNull();
    expect(screen.queryByTestId('nav-handouts')).toBeNull();
    expect(screen.queryByTestId('nav-charactersTokens')).toBeNull();
  });

  it('disables Start session, and says why', async () => {
    const rt = mount(fakeApi({ campaigns: vi.fn().mockResolvedValue([]) }));
    act(() => rt.pushCampaign(null));
    // Once the library has loaded, nothing is busy: the button is disabled for the campaign alone.
    expect(await screen.findByText('No campaigns yet. Create the first one.')).toBeTruthy();
    await waitFor(() =>
      expect((screen.getByLabelText('Campaign name') as HTMLInputElement).disabled).toBe(false),
    );
    expect((screen.getByTestId('session-start') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('session-needs-campaign').textContent).toBe(
      'Open a campaign to start a session.',
    );
  });

  it('opens a campaign with one tap', async () => {
    const openCampaign = vi.fn().mockResolvedValue(undefined);
    const rt = mount(fakeApi({ campaigns: vi.fn().mockResolvedValue([entry()]), openCampaign }));
    act(() => rt.pushCampaign(null));
    const row = await screen.findByTestId('campaign-c-1');
    fireEvent.click(within(row).getByRole('button', { name: 'Open' }));
    await waitFor(() => expect(openCampaign).toHaveBeenCalledWith('c-1'));
  });

  it('creates a campaign by name and opens it', async () => {
    const createCampaign = vi.fn().mockResolvedValue('c-new');
    const openCampaign = vi.fn().mockResolvedValue(undefined);
    const rt = mount(
      fakeApi({ campaigns: vi.fn().mockResolvedValue([]), createCampaign, openCampaign }),
    );
    act(() => rt.pushCampaign(null));
    expect(await screen.findByText('No campaigns yet. Create the first one.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Campaign name'), {
      target: { value: 'Ashes of Varn' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create and open' }));
    await waitFor(() => expect(openCampaign).toHaveBeenCalledWith('c-new'));
    expect(createCampaign).toHaveBeenCalledWith('Ashes of Varn');
  });

  it('speaks Italian', async () => {
    const rt = mount(fakeApi({ campaigns: vi.fn().mockResolvedValue([]) }), 'it');
    act(() => rt.pushCampaign(null));
    expect(await screen.findByText('Libreria campagne')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Crea e apri' })).toBeTruthy();
  });

  it('gives every library control a touch target of at least 44 px', async () => {
    const rt = mount(fakeApi({ campaigns: vi.fn().mockResolvedValue([entry()]) }));
    act(() => rt.pushCampaign(null));
    const library = await screen.findByTestId('campaign-library');
    await within(library).findByTestId('campaign-c-1');
    for (const button of within(library).getAllByRole('button')) {
      expect(button.className, button.textContent ?? '').toMatch(/min-h-11|size-11/);
    }
    expect(within(library).getByLabelText('Campaign name').className).toMatch(/\bh-11\b/);
  });
});

describe('availability, Add from folder, Locate… and Remove', () => {
  it('says why a campaign cannot be opened', async () => {
    const campaigns = vi
      .fn()
      .mockResolvedValue([
        entry({ id: 'c-1', availability: 'MISSING' }),
        entry({ id: 'c-2', name: 'Future', availability: 'TOO_NEW' }),
        entry({ id: 'c-3', name: 'Busy', availability: 'LOCKED' }),
      ]);
    const rt = mount(fakeApi({ campaigns }));
    act(() => rt.pushCampaign(null));
    await screen.findByTestId('campaign-c-1');
    expect(within(screen.getByTestId('campaign-c-1')).getByText('Folder missing')).toBeTruthy();
    expect(
      within(screen.getByTestId('campaign-c-2')).getByText('Needs a newer InnBoard'),
    ).toBeTruthy();
    expect(
      within(screen.getByTestId('campaign-c-3')).getByText('Open in another InnBoard'),
    ).toBeTruthy();
    // Only a missing folder can be located.
    expect(within(screen.getByTestId('campaign-c-1')).getByTestId('campaign-locate')).toBeTruthy();
    expect(within(screen.getByTestId('campaign-c-2')).queryByTestId('campaign-locate')).toBeNull();
  });

  it('adds a folder by typing its path in a browser, then reads the library again', async () => {
    const campaigns = vi.fn().mockResolvedValueOnce([]).mockResolvedValue([entry()]);
    const addCampaignFolder = vi.fn().mockResolvedValue('c-1');
    const rt = mount(fakeApi({ campaigns, addCampaignFolder }));
    act(() => rt.pushCampaign(null));
    expect(await screen.findByText('No campaigns yet. Create the first one.')).toBeTruthy();
    await waitFor(() =>
      expect((screen.getByLabelText('Folder path') as HTMLInputElement).disabled).toBe(false),
    );

    fireEvent.change(screen.getByLabelText('Folder path'), { target: { value: '/packs/Keep' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(addCampaignFolder).toHaveBeenCalledWith('/packs/Keep'));
    expect(await screen.findByTestId('campaign-c-1')).toBeTruthy();
  });

  it('uses the system folder picker in the desktop app', async () => {
    const pickFolder = vi.fn().mockResolvedValue('/picked/Keep');
    vi.stubGlobal('innBoard', { getInfo: vi.fn(), pickFolder });
    const addCampaignFolder = vi.fn().mockResolvedValue('c-1');
    const rt = mount(fakeApi({ campaigns: vi.fn().mockResolvedValue([]), addCampaignFolder }));
    act(() => rt.pushCampaign(null));
    expect(await screen.findByText('No campaigns yet. Create the first one.')).toBeTruthy();
    expect(screen.queryByLabelText('Folder path')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Choose folder…' }));
    await waitFor(() => expect(addCampaignFolder).toHaveBeenCalledWith('/picked/Keep'));
  });

  it('locates a moved campaign by typing its new path', async () => {
    const locateCampaign = vi.fn().mockResolvedValue(undefined);
    const campaigns = vi.fn().mockResolvedValue([entry({ availability: 'MISSING' })]);
    const rt = mount(fakeApi({ campaigns, locateCampaign }));
    act(() => rt.pushCampaign(null));
    const row = await screen.findByTestId('campaign-c-1');
    fireEvent.click(within(row).getByTestId('campaign-locate'));
    fireEvent.change(within(row).getByLabelText('New folder path'), {
      target: { value: '/new/home' },
    });
    fireEvent.click(within(row).getByRole('button', { name: 'Locate' }));
    await waitFor(() => expect(locateCampaign).toHaveBeenCalledWith('c-1', '/new/home'));
  });

  it('removes a campaign only after saying that nothing is deleted', async () => {
    const forgetCampaign = vi.fn().mockResolvedValue(undefined);
    const rt = mount(fakeApi({ campaigns: vi.fn().mockResolvedValue([entry()]), forgetCampaign }));
    act(() => rt.pushCampaign(null));
    const row = await screen.findByTestId('campaign-c-1');
    fireEvent.click(within(row).getByTestId('campaign-remove'));
    expect(forgetCampaign).not.toHaveBeenCalled();
    expect(within(row).getByTestId('campaign-remove-confirm').textContent).toContain(
      'Nothing is deleted',
    );
    fireEvent.click(within(row).getByTestId('campaign-remove-yes'));
    await waitFor(() => expect(forgetCampaign).toHaveBeenCalledWith('c-1'));
  });

  it('archives a closed campaign, and lists archived ones collapsed with Unarchive as their only action', async () => {
    const archiveCampaign = vi.fn().mockResolvedValue(undefined);
    const unarchiveCampaign = vi.fn().mockResolvedValue(undefined);
    const campaigns = vi
      .fn()
      .mockResolvedValueOnce([entry(), entry({ id: 'c-2', name: 'Old saga' })])
      .mockResolvedValueOnce([entry(), entry({ id: 'c-2', name: 'Old saga', archived: true })])
      .mockResolvedValue([entry(), entry({ id: 'c-2', name: 'Old saga' })]);
    const rt = mount(fakeApi({ campaigns, archiveCampaign, unarchiveCampaign }));
    act(() => rt.pushCampaign(null));
    const row = await screen.findByTestId('campaign-c-2');
    fireEvent.click(within(row).getByTestId('campaign-archive'));
    await waitFor(() => expect(archiveCampaign).toHaveBeenCalledWith('c-2'));

    // Out of the everyday list; the Archived list is there but collapsed.
    await waitFor(() => expect(screen.queryByTestId('campaign-c-2')).toBeNull());
    expect(screen.queryByTestId('campaign-unarchive')).toBeNull();
    fireEvent.click(screen.getByTestId('campaign-archived-toggle'));
    const archived = within(screen.getByTestId('campaign-archived')).getByTestId('campaign-c-2');
    expect(
      within(archived)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Unarchive']);

    fireEvent.click(within(archived).getByTestId('campaign-unarchive'));
    await waitFor(() => expect(unarchiveCampaign).toHaveBeenCalledWith('c-2'));
    await waitFor(() => expect(screen.queryByTestId('campaign-archived')).toBeNull());
  });
});

describe('renaming the open campaign', () => {
  it('renames it from the header', async () => {
    const renameCampaign = vi.fn().mockResolvedValue(undefined);
    const rt = mount(fakeApi({ renameCampaign }));
    act(() => rt.pushCampaign({ id: 'c-1', name: 'Old name' }));
    toCampaignPage();
    await screen.findByTestId('open-campaign');
    fireEvent.click(screen.getByTestId('campaign-rename'));
    fireEvent.change(screen.getByLabelText('Campaign name'), { target: { value: ' New name ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(renameCampaign).toHaveBeenCalledWith('c-1', 'New name'));
  });
});

describe('describing the open campaign', () => {
  it('shows it on the page, and saves the trimmed text from the header; blank clears it', async () => {
    const describeCampaign = vi.fn().mockResolvedValue(undefined);
    const rt = mount(fakeApi({ describeCampaign }));
    act(() => rt.pushCampaign({ id: 'c-1', name: 'Keep', description: 'A siege' }));
    toCampaignPage();
    expect((await screen.findByTestId('campaign-description')).textContent).toBe('A siege');

    fireEvent.click(screen.getByTestId('campaign-describe'));
    const field = screen.getByLabelText('Short description') as HTMLTextAreaElement;
    expect(field.value).toBe('A siege');
    fireEvent.change(field, { target: { value: '  A long siege  ' } });
    fireEvent.click(
      within(screen.getByTestId('campaign-describe-form')).getByRole('button', { name: 'Save' }),
    );
    await waitFor(() => expect(describeCampaign).toHaveBeenLastCalledWith('c-1', 'A long siege'));

    fireEvent.click(screen.getByTestId('campaign-describe'));
    fireEvent.change(screen.getByLabelText('Short description'), { target: { value: '   ' } });
    fireEvent.click(
      within(screen.getByTestId('campaign-describe-form')).getByRole('button', { name: 'Save' }),
    );
    await waitFor(() => expect(describeCampaign).toHaveBeenLastCalledWith('c-1', null));
  });

  it('shows no description line for a campaign with none, and shows it in the library under the name', async () => {
    const campaigns = vi
      .fn()
      .mockResolvedValue([
        entry({ description: 'The siege of the keep' }),
        entry({ id: 'c-2', name: 'Plain' }),
      ]);
    const rt = mount(fakeApi({ campaigns }));
    act(() => rt.pushCampaign(null));
    const library = await screen.findByTestId('campaign-library');
    const first = await within(library).findByTestId('campaign-c-1');
    expect(within(first).getByTestId('campaign-description').textContent).toBe(
      'The siege of the keep',
    );
    expect(
      within(screen.getByTestId('campaign-c-2')).queryByTestId('campaign-description'),
    ).toBeNull();
  });
});

describe('a campaign whose pack code waits for the GM', () => {
  it('asks once, confirms through the API, and stops asking', async () => {
    const campaigns = vi
      .fn()
      .mockResolvedValueOnce([entry({ open: true, hasPack: true, packConfirmed: false })])
      .mockResolvedValue([entry({ open: true, hasPack: true, packConfirmed: true })]);
    const confirmCampaignPack = vi.fn().mockResolvedValue(undefined);
    const rt = mount(fakeApi({ campaigns, confirmCampaignPack }));
    act(() => rt.pushCampaign({ id: 'c-1', name: 'The Forgotten Keep' }));
    toCampaignPage();

    const ask = await screen.findByTestId('pack-confirm');
    fireEvent.click(within(ask).getByTestId('pack-confirm-yes'));
    await waitFor(() => expect(confirmCampaignPack).toHaveBeenCalledWith('c-1'));
    await waitFor(() => expect(screen.queryByTestId('pack-confirm')).toBeNull());
  });

  it('lets the GM decline and carry on, and does not ask a campaign without a pack', async () => {
    const campaigns = vi
      .fn()
      .mockResolvedValue([entry({ open: true, hasPack: true, packConfirmed: false })]);
    const rt = mount(fakeApi({ campaigns }));
    act(() => rt.pushCampaign({ id: 'c-1', name: 'The Forgotten Keep' }));
    toCampaignPage();
    fireEvent.click(within(await screen.findByTestId('pack-confirm')).getByText('Not now'));
    expect(screen.queryByTestId('pack-confirm')).toBeNull();
    expect(screen.getByTestId('open-campaign')).toBeTruthy();
  });

  it('does not ask the library from a console off the GM’s computer, which would only be refused', async () => {
    vi.stubGlobal('location', { ...window.location, hostname: '192.168.1.11' });
    const campaigns = vi
      .fn()
      .mockResolvedValue([entry({ open: true, hasPack: true, packConfirmed: false })]);
    const rt = mount(fakeApi({ campaigns }));
    act(() => rt.pushCampaign({ id: 'c-1', name: 'The Forgotten Keep' }));
    toCampaignPage();
    await screen.findByTestId('open-campaign');
    expect(campaigns).not.toHaveBeenCalled();
    expect(screen.queryByTestId('pack-confirm')).toBeNull();
  });

  it('shows nothing for a campaign with no pack', async () => {
    const campaigns = vi.fn().mockResolvedValue([entry({ open: true })]);
    const rt = mount(fakeApi({ campaigns }));
    act(() => rt.pushCampaign({ id: 'c-1', name: 'The Forgotten Keep' }));
    toCampaignPage();
    await screen.findByTestId('open-campaign');
    await waitFor(() => expect(campaigns).toHaveBeenCalled());
    expect(screen.queryByTestId('pack-confirm')).toBeNull();
  });
});

describe('with a campaign open', () => {
  const studio = (name: string) => within(screen.getByRole('group', { name }));

  it('groups the preparation screens as the Studio, and keeps them while a session runs', async () => {
    const rt = mount();
    act(() => rt.pushCampaign({ id: 'c-1', name: 'The Forgotten Keep' }));

    await screen.findByRole('group', { name: 'Studio' });
    for (const name of ['Maps', 'Characters and tokens', 'Handouts'])
      expect(studio('Studio').getByRole('button', { name })).toBeTruthy();

    // Story 30: preparing stays possible during a session.
    act(() =>
      rt.pushCampaign({ id: 'c-1', name: 'The Forgotten Keep' }, 2, gmModule({ mode: 'SESSION' })),
    );
    expect(screen.getByTestId('session-back')).toBeTruthy();
    for (const button of studio('Studio').getAllByRole('button'))
      expect((button as HTMLButtonElement).disabled).toBe(false);
  });

  it('has no Studio with no campaign open, and names it in Italian', async () => {
    const rt = mount(fakeApi({ campaigns: vi.fn().mockResolvedValue([]) }), 'it');
    act(() => rt.pushCampaign(null));
    await screen.findByTestId('campaign-library');
    expect(screen.queryByRole('group', { name: 'Studio' })).toBeNull();
    act(() => rt.pushCampaign({ id: 'c-1', name: 'La Fortezza' }, 2));
    await screen.findByRole('group', { name: 'Studio' });
    for (const name of ['Mappe', 'Personaggi e pedine', 'Handout'])
      expect(studio('Studio').getByRole('button', { name })).toBeTruthy();
  });

  it('names it on its page, and goes back to the library by closing it', async () => {
    const closeCampaign = vi.fn().mockResolvedValue(undefined);
    const rt = mount(fakeApi({ closeCampaign }));
    act(() => rt.pushCampaign({ id: 'c-1', name: 'The Forgotten Keep' }));
    toCampaignPage();

    expect((await screen.findByTestId('open-campaign')).textContent).toContain(
      'The Forgotten Keep',
    );
    expect(screen.queryByTestId('campaign-library')).toBeNull();
    expect(screen.getByTestId('nav-maps')).toBeTruthy();
    expect((screen.getByTestId('session-start') as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByTestId('session-needs-campaign')).toBeNull();

    fireEvent.click(screen.getByTestId('campaign-close'));
    await waitFor(() => expect(closeCampaign).toHaveBeenCalledTimes(1));
    act(() => rt.pushCampaign(null, 2));
    expect(await screen.findByTestId('campaign-library')).toBeTruthy();
  });

  it('cannot go back to the library while a session runs, and says why; renaming still works', async () => {
    const closeCampaign = vi.fn().mockResolvedValue(undefined);
    const renameCampaign = vi.fn().mockResolvedValue(undefined);
    const rt = mount(fakeApi({ closeCampaign, renameCampaign }));
    act(() =>
      rt.pushCampaign({ id: 'c-1', name: 'The Forgotten Keep' }, 1, gmModule({ mode: 'SESSION' })),
    );
    toCampaignPage();

    const back = (await screen.findByTestId('campaign-close')) as HTMLButtonElement;
    expect(back.disabled).toBe(true);
    const reason = screen.getByTestId('campaign-locked');
    expect(reason.textContent).toBe('End the session to change campaign.');
    expect(back.getAttribute('aria-describedby')).toBe(reason.id);
    fireEvent.click(back);
    expect(closeCampaign).not.toHaveBeenCalled();

    expect((screen.getByTestId('campaign-rename') as HTMLButtonElement).disabled).toBe(false);

    // The session ends: the way back returns and the reason goes.
    act(() => rt.pushCampaign({ id: 'c-1', name: 'The Forgotten Keep' }, 2));
    await waitFor(() =>
      expect((screen.getByTestId('campaign-close') as HTMLButtonElement).disabled).toBe(false),
    );
    expect(screen.queryByTestId('campaign-locked')).toBeNull();
  });
});

describe('the library with a campaign open', () => {
  const two = () =>
    vi
      .fn()
      .mockResolvedValue([entry({ open: true }), entry({ id: 'c-2', name: 'The Other Tale' })]);

  it('marks the open one, and opens another from there, landing on its page', async () => {
    const openCampaign = vi.fn().mockResolvedValue(undefined);
    const rt = mount(fakeApi({ campaigns: two(), openCampaign }));
    act(() => rt.pushCampaign({ id: 'c-1', name: 'The Forgotten Keep' }));
    fireEvent.click(screen.getByTestId('nav-library'));

    const open = await screen.findByTestId('campaign-c-1');
    expect(within(open).getByTestId('campaign-open-now').textContent).toBe('Open now');
    expect(within(open).queryByRole('button', { name: 'Open' })).toBeNull();
    const other = within(screen.getByTestId('campaign-c-2')).getByRole('button', { name: 'Open' });
    await waitFor(() => expect((other as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(other);
    await waitFor(() => expect(openCampaign).toHaveBeenCalledWith('c-2'));

    act(() => rt.pushCampaign({ id: 'c-2', name: 'The Other Tale' }, 2));
    expect(screen.getByRole('heading', { level: 1, name: 'The Other Tale' })).toBeTruthy();
    expect(screen.queryByTestId('campaign-library')).toBeNull();
  });

  it('offers neither to move nor to remove the open one: closing it comes first', async () => {
    const campaigns = vi
      .fn()
      .mockResolvedValue([
        entry({ open: true, availability: 'MISSING' }),
        entry({ id: 'c-2', name: 'The Other Tale', availability: 'MISSING' }),
      ]);
    const rt = mount(fakeApi({ campaigns }));
    act(() => rt.pushCampaign({ id: 'c-1', name: 'The Forgotten Keep' }));
    fireEvent.click(screen.getByTestId('nav-library'));

    const open = await screen.findByTestId('campaign-c-1');
    expect(within(open).queryByTestId('campaign-remove')).toBeNull();
    expect(within(open).queryByTestId('campaign-locate')).toBeNull();
    const other = screen.getByTestId('campaign-c-2');
    expect(within(other).getByTestId('campaign-remove')).toBeTruthy();
    expect(within(other).getByTestId('campaign-locate')).toBeTruthy();
  });

  it('can be read while a session runs, and nothing in it changed, with the reason', async () => {
    const rt = mount(fakeApi({ campaigns: two() }));
    act(() =>
      rt.pushCampaign({ id: 'c-1', name: 'The Forgotten Keep' }, 1, gmModule({ mode: 'SESSION' })),
    );
    fireEvent.click(screen.getByTestId('nav-library'));

    const library = await screen.findByTestId('campaign-library');
    await waitFor(() => expect(within(library).getByText('The Other Tale')).toBeTruthy());
    expect(within(library).getByTestId('library-locked').textContent).toBe(
      'End the session to change campaign.',
    );
    for (const control of [
      ...within(library).getAllByRole('button'),
      ...within(library).getAllByRole('textbox'),
    ])
      expect((control as HTMLButtonElement).disabled, control.textContent ?? '').toBe(true);
  });
});
