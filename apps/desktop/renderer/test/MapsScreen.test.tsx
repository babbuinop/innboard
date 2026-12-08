// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { GmDrawn, GmMapsModule, GmTokensModule } from '@innboard/contracts';
import { MapsScreen } from '../src/MapsScreen.js';
import {
  fakeApi,
  fakeMapEngine,
  gmArea,
  gmDungeon,
  gmMap,
  gmMaps,
  withLocale,
} from './support/testing.js';

afterEach(cleanup);

const png = (name = 'map.png') =>
  new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], name, { type: 'image/png' });

function mount(
  maps: GmMapsModule | null,
  overrides: Parameters<typeof fakeApi>[0] = {},
  options: { locale?: 'en' | 'it'; busy?: boolean; tokens?: GmTokensModule } = {},
) {
  const api = fakeApi(overrides);
  const engine = fakeMapEngine();
  const failures: unknown[] = [];
  const run = async (action: () => Promise<unknown>) => {
    try {
      await action();
    } catch (failure) {
      failures.push(failure);
    }
  };
  const view = (next: GmMapsModule | null) =>
    withLocale(
      options.locale ?? 'en',
      <MapsScreen
        maps={next}
        tokens={options.tokens}
        api={api}
        busy={options.busy ?? false}
        act={run}
        createMapView={engine.create}
      />,
    );
  const page = render(view(maps));
  return {
    ...page,
    api,
    engine,
    failures,
    update: (next: GmMapsModule | null) => page.rerender(view(next)),
  };
}

const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const choose = (input: HTMLElement, file: File) =>
  fireEvent.change(input, { target: { files: [file] } });
const open = async (name = 'Vault of the lich') => {
  fireEvent.click(screen.getByRole('button', { name }));
  return screen.findByRole('region', { name: 'Map' });
};

/** Opens a tab of the editor's inspector; Radix tabs answer to the press, not to the click. */
const tab = (name: string) =>
  fireEvent.mouseDown(screen.getByRole('tab', { name: new RegExp('^' + name) }));
const openOn = async (name: string) => {
  await open();
  tab(name);
};

describe('the gallery of dungeons and maps', () => {
  const calibrated = { enabled: true, cellSize: 50, offsetX: 0, offsetY: 0 };
  // initialGrid(700, 500): the grid a picture map starts from.
  const starting = { enabled: true, cellSize: 70, offsetX: 0, offsetY: 0 };
  const instance = (id: string, mapId: string) => ({
    id,
    definitionId: 't-1',
    mapId,
    label: id,
    column: 0,
    row: 0,
    hidden: true,
  });
  const archive = () =>
    gmMaps({
      activeMapId: 'm-1',
      dungeons: [
        gmDungeon({
          maps: [
            gmMap({ caption: 'The hall', grid: calibrated, areas: [gmArea()] }),
            gmMap({ id: 'm-2', name: 'Reading room', caption: '', grid: starting, position: 1 }),
          ],
        }),
        gmDungeon({ id: 'd-2', name: 'Catacombs', position: 1, maps: [] }),
      ],
    });
  const tokens = {
    definitions: [],
    instances: [instance('i-1', 'm-1'), instance('i-2', 'm-1')],
  } as unknown as GmTokensModule;

  const card = (name: string) => screen.getByRole('button', { name }).closest('li')!;
  const badges = (name: string) =>
    within(card(name))
      .getAllByTestId('map-badge')
      .map((b) => b.textContent);

  it('shows a section per dungeon and a card per map, with counts and what is still missing', () => {
    mount(archive(), {}, { tokens });
    expect(screen.getByRole('region', { name: 'Lich crypt' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Catacombs' })).toBeTruthy();
    expect(badges('Vault of the lich')).toEqual(['On the table', 'Picture', '1 room', '2 tokens']);
    expect(badges('Reading room')).toEqual([
      'Picture',
      'Calibrate the grid',
      'No rooms',
      'No caption',
    ]);
    expect(card('Vault of the lich').querySelector('img')!.getAttribute('src')).toBe(
      gmMap().originalUrl,
    );
    // No map is open yet.
    expect(screen.queryByTestId('map-editor')).toBeNull();
  });

  it('marks a drawn map, counts its rooms, and never asks to calibrate it', () => {
    const drawn = {
      rooms: [
        { id: 'a', label: 'A', revealed: true, rects: [] },
        { id: 'b', label: 'B', revealed: false, rects: [] },
      ],
      overlays: [],
      options: { grid: true, coords: true, lights: true },
    };
    const map = gmMap({ source: 'DRAWING', caption: 'Below', grid: starting, areas: [], drawn });
    mount(gmMaps({ dungeons: [gmDungeon({ maps: [map] })] }));
    expect(badges('Vault of the lich')).toEqual(['Drawn', '2 rooms']);
  });

  it('still counts the tokens on a map that cannot be drawn', () => {
    const map = gmMap({ source: 'DRAWING', caption: 'x', error: 'DRAWING_UNAVAILABLE' });
    mount(gmMaps({ dungeons: [gmDungeon({ maps: [map] })] }), {}, { tokens });
    expect(badges('Vault of the lich')).toEqual(['Drawn', 'Cannot be drawn', '2 tokens']);
  });

  it('does not ask to calibrate a picture whose grid was switched off', () => {
    const map = gmMap({ caption: 'x', grid: { ...starting, enabled: false }, areas: [gmArea()] });
    mount(gmMaps({ dungeons: [gmDungeon({ maps: [map] })] }));
    expect(badges('Vault of the lich')).toEqual(['Picture', '1 room']);
  });

  it('opens a card in the editor, and goes back to all maps', async () => {
    mount(archive());
    await open();
    expect(screen.getByTestId('map-editor')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Catacombs' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'All maps' }));
    expect(screen.getByRole('region', { name: 'Catacombs' })).toBeTruthy();
    expect(screen.queryByTestId('map-editor')).toBeNull();
  });

  it('makes a new dungeon with a name in the language of the console', async () => {
    const createDungeon = vi.fn().mockResolvedValue('d-new');
    mount(gmMaps({ dungeons: [] }), { createDungeon });
    expect(screen.getByText(/No dungeons yet/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'New dungeon' }));
    await waitFor(() => expect(createDungeon).toHaveBeenCalledWith('Dungeon'));
  });

  it('renames a dungeon in place, when the typing is over and only if the name changed', async () => {
    const renameDungeon = vi.fn().mockResolvedValue(undefined);
    mount(gmMaps(), { renameDungeon });
    const input = field('Dungeon name');
    expect(input.value).toBe('Lich crypt');
    fireEvent.blur(input);
    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.blur(input);
    expect(input.value).toBe('Lich crypt');
    expect(renameDungeon).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: '  The Keep ' } });
    expect(renameDungeon).not.toHaveBeenCalled();
    fireEvent.submit(input.closest('form')!);
    // Enter saves; leaving the field before the new name has arrived must not send it again.
    fireEvent.blur(input);
    await waitFor(() => expect(renameDungeon).toHaveBeenCalledWith('d-1', 'The Keep'));
    expect(renameDungeon).toHaveBeenCalledTimes(1);
  });

  it('saves a name again after the dungeon was renamed from elsewhere', async () => {
    const renameDungeon = vi.fn().mockResolvedValue(undefined);
    const { update } = mount(gmMaps(), { renameDungeon });
    const rename = () => {
      fireEvent.change(field('Dungeon name'), { target: { value: 'The Keep' } });
      fireEvent.blur(field('Dungeon name'));
    };
    rename();
    update(gmMaps({ dungeons: [gmDungeon({ name: 'The Keep' })] }));
    update(gmMaps({ dungeons: [gmDungeon({ name: 'The Tower' })] }));
    rename();
    await waitFor(() => expect(renameDungeon).toHaveBeenCalledTimes(2));
  });

  it('does not hold up the console while a name is saved, so the tap that ended the typing counts', () => {
    const renameDungeon = vi.fn().mockResolvedValue(undefined);
    const act = vi.fn();
    render(
      withLocale(
        'en',
        <MapsScreen maps={gmMaps()} api={fakeApi({ renameDungeon })} busy={false} act={act} />,
      ),
    );
    fireEvent.change(field('Dungeon name'), { target: { value: 'The Keep' } });
    fireEvent.blur(field('Dungeon name'));
    expect(renameDungeon).toHaveBeenCalledTimes(1);
    expect(act).not.toHaveBeenCalled();
  });

  it('goes back to the old name when the new one is refused', async () => {
    const renameDungeon = vi.fn().mockRejectedValue(new Error('refused'));
    const { failures } = mount(gmMaps(), { renameDungeon });
    const input = field('Dungeon name');
    fireEvent.change(input, { target: { value: 'Too long' } });
    fireEvent.submit(input.closest('form')!);
    await waitFor(() => expect(failures).toHaveLength(1));
    await waitFor(() => expect(input.value).toBe('Lich crypt'));
  });

  it('puts the open map on the table, and takes it off again', async () => {
    const showMap = vi.fn().mockResolvedValue(undefined);
    const { update } = mount(gmMaps(), { showMap });
    await openOn('Map');
    expect(screen.queryByRole('button', { name: 'Show nothing' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show on table' }));
    await waitFor(() => expect(showMap).toHaveBeenCalledWith('m-1'));

    update(gmMaps({ activeMapId: 'm-1' }));
    expect(screen.getByText('On the table')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Show on table' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show nothing' }));
    await waitFor(() => expect(showMap).toHaveBeenLastCalledWith(null));
  });

  it('deletes the open map only after asking twice, and can be called off', async () => {
    const deleteMap = vi.fn().mockResolvedValue(undefined);
    mount(gmMaps(), { deleteMap });
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    await openOn('Map');
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(screen.getByText('Delete the map “Vault of the lich”?')).toBeTruthy();
    expect(deleteMap).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(screen.queryByText('Delete the map “Vault of the lich”?')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, delete' }));
    await waitFor(() => expect(deleteMap).toHaveBeenCalledWith('m-1'));
  });

  it('deletes a dungeon the same careful way', async () => {
    const deleteDungeon = vi.fn().mockResolvedValue(undefined);
    mount(gmMaps({ dungeons: [gmDungeon({ maps: [] })] }), { deleteDungeon });
    fireEvent.click(screen.getByRole('button', { name: 'Delete dungeon' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, delete' }));
    await waitFor(() => expect(deleteDungeon).toHaveBeenCalledWith('d-1'));
  });
});

describe('adding a map', () => {
  const form = () => fireEvent.click(screen.getByRole('button', { name: 'Upload a picture map' }));

  it('uploads the chosen picture with its name, title and dungeon', async () => {
    const uploadMap = vi.fn().mockResolvedValue('m-9');
    mount(gmMaps(), { uploadMap });
    form();
    const file = png();
    fireEvent.change(field('Map name'), { target: { value: 'Cellar' } });
    fireEvent.change(field('Title for the players (optional)'), {
      target: { value: 'Down below' },
    });
    choose(field('Picture (PNG or JPEG)'), file);
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    await waitFor(() => expect(uploadMap).toHaveBeenCalledTimes(1));
    expect(uploadMap).toHaveBeenCalledWith({
      bytes: file,
      name: 'Cellar',
      dungeonId: 'd-1',
      caption: 'Down below',
    });
  });

  it('asks for a picture before doing anything', () => {
    const uploadMap = vi.fn();
    mount(gmMaps(), { uploadMap });
    form();
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    expect(screen.getByRole('alert').textContent).toBe('Choose a picture first.');
    expect(uploadMap).not.toHaveBeenCalled();
  });

  it('names the map after the file when no name was typed, and sends no title when there is none', async () => {
    const uploadMap = vi.fn().mockResolvedValue('m-9');
    mount(gmMaps(), { uploadMap });
    form();
    const file = png('Goblin cave.final.png');
    choose(field('Picture (PNG or JPEG)'), file);
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    await waitFor(() =>
      expect(uploadMap).toHaveBeenCalledWith({
        bytes: file,
        name: 'Goblin cave.final',
        dungeonId: 'd-1',
        caption: undefined,
      }),
    );
  });

  it('closes the form after an upload, and opens it empty the next time', async () => {
    const uploadMap = vi.fn().mockResolvedValue('m-9');
    mount(gmMaps(), { uploadMap });
    form();
    fireEvent.change(field('Map name'), { target: { value: 'Cellar' } });
    choose(field('Picture (PNG or JPEG)'), png());
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    await waitFor(() => expect(screen.queryByLabelText('Map name')).toBeNull());
    form();
    expect(field('Map name').value).toBe('');
    expect(field('Picture (PNG or JPEG)').value).toBe('');
  });

  it('keeps what was typed when the upload fails, so it can be tried again', async () => {
    const uploadMap = vi.fn().mockRejectedValue(new Error('refused'));
    const { failures } = mount(gmMaps(), { uploadMap });
    form();
    fireEvent.change(field('Map name'), { target: { value: 'Cellar' } });
    choose(field('Picture (PNG or JPEG)'), png());
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    await waitFor(() => expect(failures).toHaveLength(1));
    expect(field('Map name').value).toBe('Cellar');
  });

  it('refuses a file over the limit before sending it, saying how big is allowed', () => {
    const uploadMap = vi.fn();
    mount(gmMaps(), { uploadMap });
    form();
    const huge = png('huge.png');
    Object.defineProperty(huge, 'size', { value: 31 * 1024 * 1024 });
    fireEvent.change(field('Map name'), { target: { value: 'Cellar' } });
    choose(field('Picture (PNG or JPEG)'), huge);
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    expect(screen.getByRole('alert').textContent).toBe('That file is over 30 MB.');
    expect(uploadMap).not.toHaveBeenCalled();
  });

  it('adds to the dungeon whose card was tapped', async () => {
    const uploadMap = vi.fn().mockResolvedValue('m-9');
    mount(
      gmMaps({
        dungeons: [gmDungeon(), gmDungeon({ id: 'd-2', name: 'Catacombs', position: 1, maps: [] })],
      }),
      { uploadMap },
    );
    const catacombs = screen.getByRole('region', { name: 'Catacombs' });
    fireEvent.click(within(catacombs).getByRole('button', { name: 'Upload a picture map' }));
    expect(screen.getAllByLabelText('Map name')).toHaveLength(1);
    choose(field('Picture (PNG or JPEG)'), png());
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    await waitFor(() =>
      expect(uploadMap).toHaveBeenCalledWith(expect.objectContaining({ dungeonId: 'd-2' })),
    );
  });

  it('opens the new map in the editor once it has arrived', async () => {
    const uploadMap = vi.fn().mockResolvedValue('m-9');
    const { update } = mount(gmMaps(), { uploadMap });
    form();
    choose(field('Picture (PNG or JPEG)'), png());
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    await waitFor(() => expect(screen.queryByLabelText('Map name')).toBeNull());
    update(
      gmMaps({
        dungeons: [gmDungeon({ maps: [gmMap(), gmMap({ id: 'm-9', name: 'Cellar' })] })],
      }),
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Cellar' })).toBeTruthy();
  });

  it('is put away by tapping its card again', () => {
    mount(gmMaps());
    form();
    form();
    expect(screen.queryByLabelText('Map name')).toBeNull();
  });

  it('can be put away without adding anything', () => {
    mount(gmMaps());
    form();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText('Map name')).toBeNull();
  });
});

describe('editing a map', () => {
  it('shows the picture in a map view', async () => {
    const { engine } = mount(
      gmMaps({ dungeons: [gmDungeon({ maps: [gmMap({ areas: [gmArea()] })] })] }),
    );
    await open();
    await waitFor(() => expect(engine.lastMap()).not.toBeNull());
    expect(engine.state.options?.mode).toBe('gm');
    expect(engine.lastMap()).toMatchObject({
      imageUrl: '/api/v1/maps/m-1/image?variant=original&k=aaaaaaaaaaaa',
      width: 700,
      areas: [{ id: 'a-1', name: 'Treasure behind the false wall', hidden: true }],
    });
  });

  it('renames a map and changes its title, only when something changed', async () => {
    const patchMap = vi.fn().mockResolvedValue(undefined);
    mount(gmMaps(), { patchMap });
    await openOn('Map');
    const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(field('Name (only you see it)'), { target: { value: 'Lich vault' } });
    fireEvent.change(field('Title for the players'), { target: { value: '' } });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() =>
      expect(patchMap).toHaveBeenCalledWith('m-1', { name: 'Lich vault', caption: '' }),
    );
  });

  it("opens a drawn map by its drawing, and offers none of a picture's tools", async () => {
    const drawingUrl = '/api/v1/campaigns/c-1/maps/m-1/drawing.svg?k=0123456789abcdef';
    const { engine } = mount(
      gmMaps({
        dungeons: [
          gmDungeon({ maps: [gmMap({ source: 'DRAWING', originalUrl: drawingUrl, areas: [] })] }),
        ],
      }),
    );
    await open();
    await waitFor(() => expect(engine.lastMap()?.imageUrl).toBe(drawingUrl));
    // The rooms of a drawing are not areas drawn on a picture, and there is no picture to replace or paint over.
    expect(screen.queryByRole('button', { name: 'Draw an area' })).toBeNull();
    expect(screen.queryByRole('tab', { name: /^Grid/ })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Players' })).toBeNull();
    // What a map of either kind has: its names and the calibration.
    tab('Map');
    expect(screen.queryByLabelText('Replace the picture')).toBeNull();
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    tab('Display');
    expect(screen.getByRole('button', { name: 'Apply the grid' })).toBeTruthy();
  });

  it('replaces the picture', async () => {
    const replaceImage = vi.fn().mockResolvedValue(undefined);
    mount(gmMaps(), { replaceImage });
    await openOn('Map');
    const file = png('better.png');
    choose(field('Replace the picture'), file);
    await waitFor(() => expect(replaceImage).toHaveBeenCalledWith('m-1', file));
  });

  it('says how big the picture is', async () => {
    mount(gmMaps());
    await openOn('Map');
    expect(screen.getByText('700 × 420 pixels')).toBeTruthy();
  });
});

describe('calibrating the grid', () => {
  it('previews what is typed on the map at once, before anything is saved', async () => {
    const patchMap = vi.fn();
    const { engine } = mount(gmMaps(), { patchMap });
    await openOn('Grid');
    await waitFor(() => expect(engine.lastMap()).not.toBeNull());
    expect(screen.getByText('10 × 6 squares')).toBeTruthy();

    fireEvent.change(field('Square size (pixels)'), { target: { value: '100' } });
    fireEvent.change(field('Starts from the left (pixels)'), { target: { value: '50' } });
    expect(screen.getByText('6 × 4 squares')).toBeTruthy();
    await waitFor(() =>
      expect(engine.lastMap()?.grid).toMatchObject({ cellSize: 100, offsetX: 50 }),
    );
    expect(engine.lastMap()).toMatchObject({ columns: 6, rows: 4 });
    expect(patchMap).not.toHaveBeenCalled();
  });

  it('saves the whole grid when applied, and undoes the typing on request', async () => {
    const patchMap = vi.fn().mockResolvedValue(undefined);
    mount(gmMaps(), { patchMap });
    await openOn('Grid');
    const apply = screen.getByRole('button', { name: 'Apply the grid' }) as HTMLButtonElement;
    expect(apply.disabled).toBe(true);

    fireEvent.change(field('Square size (pixels)'), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: 'Undo changes' }));
    expect(field('Square size (pixels)').value).toBe('70');
    expect(apply.disabled).toBe(true);

    fireEvent.change(field('Square size (pixels)'), { target: { value: '100' } });
    fireEvent.change(field('Starts from the top (pixels)'), { target: { value: '20' } });
    fireEvent.click(screen.getByLabelText('This map has a grid'));
    fireEvent.click(apply);
    await waitFor(() =>
      expect(patchMap).toHaveBeenCalledWith('m-1', {
        grid: { enabled: false, cellSize: 100, offsetX: 0, offsetY: 20 },
      }),
    );
  });

  it('explains a calibration that cannot work, and will not apply it', async () => {
    const patchMap = vi.fn();
    const { engine } = mount(gmMaps(), { patchMap });
    await openOn('Grid');
    await waitFor(() => expect(engine.lastMap()).not.toBeNull());
    const before = engine.lastMap();

    fireEvent.change(field('Square size (pixels)'), { target: { value: '3' } });
    expect(screen.getByRole('alert').textContent).toBe(
      'A square must be between 8 and 420 pixels wide.',
    );
    expect(
      (screen.getByRole('button', { name: 'Apply the grid' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(engine.lastMap()).toBe(before); // the map keeps showing the last grid that made sense

    fireEvent.change(field('Square size (pixels)'), { target: { value: 'big' } });
    expect(screen.getByRole('alert').textContent).toBe('Use whole numbers only.');
    expect(patchMap).not.toHaveBeenCalled();
  });

  it('warns that areas which no longer fit are cut or removed', async () => {
    mount(gmMaps({ dungeons: [gmDungeon({ maps: [gmMap({ areas: [gmArea()] })] })] }));
    await openOn('Grid');
    expect(screen.getByText('Areas that no longer fit are cut or removed.')).toBeTruthy();
  });

  it('can hide the grid lines for a moment without changing the map', async () => {
    const { engine } = mount(gmMaps());
    await openOn('Grid');
    await waitFor(() => expect(engine.state.created).toBe(1));
    fireEvent.click(screen.getByLabelText('Show the grid'));
    await waitFor(() => expect(engine.state.grid).toBe(false));
  });
});

describe('areas', () => {
  const withArea = () =>
    gmMaps({
      dungeons: [
        gmDungeon({
          maps: [
            gmMap({
              areas: [
                gmArea(),
                gmArea({
                  id: 'a-2',
                  name: 'Entrance hall',
                  hidden: false,
                  column: 0,
                  row: 0,
                  width: 2,
                  height: 2,
                }),
              ],
            }),
          ],
        }),
      ],
    });

  const row = (name: string) => screen.getByRole('button', { name: new RegExp('^' + name) });
  const card = () => screen.getByRole('group', { name: 'Chosen area' });
  const hiddenBox = () => within(card()).getByLabelText('Hidden at start') as HTMLInputElement;
  const nameField = () =>
    within(card()).getByLabelText('Area name (only you see it)') as HTMLInputElement;

  it('lists them, hidden or revealed, with their size', async () => {
    mount(withArea());
    await open();
    expect(row('Treasure behind the false wall').textContent).toContain('4 × 3 squares');
    expect(screen.getAllByText('Hidden')).toHaveLength(1);
    expect(screen.getAllByText('Revealed')).toHaveLength(1);
    expect(screen.queryByRole('group', { name: 'Chosen area' })).toBeNull();
  });

  it('chooses the area tapped on the map, from any tab', async () => {
    const { engine } = mount(withArea());
    await openOn('Map');
    await waitFor(() => expect(engine.state.created).toBe(1));
    act(() => engine.state.options!.onAreaTap!('a-2'));
    expect(nameField().value).toBe('Entrance hall');
    await waitFor(() => expect(engine.state.selected).toBe('a-2'));
  });

  it('sets a chosen area hidden at start, or not', async () => {
    const patchArea = vi.fn().mockResolvedValue(undefined);
    mount(withArea(), { patchArea });
    await open();
    fireEvent.click(row('Treasure behind the false wall'));
    expect(hiddenBox().checked).toBe(true);
    fireEvent.click(hiddenBox());
    await waitFor(() => expect(patchArea).toHaveBeenCalledWith('a-1', { hidden: false }));
    fireEvent.click(row('Entrance hall'));
    expect(hiddenBox().checked).toBe(false);
    fireEvent.click(hiddenBox());
    await waitFor(() => expect(patchArea).toHaveBeenCalledWith('a-2', { hidden: true }));
  });

  it('renames an area when the field is left, once, and only if it changed', async () => {
    const patchArea = vi.fn().mockResolvedValue(undefined);
    mount(withArea(), { patchArea });
    await open();
    fireEvent.click(row('Entrance hall'));
    fireEvent.blur(nameField());
    expect(patchArea).not.toHaveBeenCalled();
    fireEvent.change(nameField(), { target: { value: 'Great hall' } });
    fireEvent.submit(nameField().closest('form')!);
    fireEvent.blur(nameField());
    await waitFor(() => expect(patchArea).toHaveBeenCalledWith('a-2', { name: 'Great hall' }));
    expect(patchArea).toHaveBeenCalledTimes(1);
  });

  it('goes back to the old name when the new one is refused', async () => {
    const patchArea = vi.fn().mockRejectedValue(new Error('refused'));
    const { failures } = mount(withArea(), { patchArea });
    await open();
    fireEvent.click(row('Entrance hall'));
    fireEvent.change(nameField(), { target: { value: 'Too long' } });
    fireEvent.blur(nameField());
    await waitFor(() => expect(failures).toHaveLength(1));
    await waitFor(() => expect(nameField().value).toBe('Entrance hall'));
  });

  it('keeps a name still being typed when another area is tapped or drawn on the map', async () => {
    // A touch on the map chooses on lift, before the browser takes the focus off the field.
    const patchArea = vi.fn().mockResolvedValue(undefined);
    const createArea = vi.fn().mockResolvedValue('a-3');
    const { engine } = mount(withArea(), { patchArea, createArea });
    await open();
    await waitFor(() => expect(engine.state.created).toBe(1));
    fireEvent.click(row('Entrance hall'));
    nameField().focus();
    fireEvent.change(nameField(), { target: { value: 'Great hall' } });
    act(() => engine.state.options!.onAreaTap!('a-1'));
    await waitFor(() => expect(patchArea).toHaveBeenCalledWith('a-2', { name: 'Great hall' }));

    nameField().focus();
    fireEvent.change(nameField(), { target: { value: 'Strongroom' } });
    await act(async () =>
      engine.state.options!.onAreaDrawn!({ column: 1, row: 2, width: 3, height: 1 }),
    );
    expect(patchArea).toHaveBeenCalledWith('a-1', { name: 'Strongroom' });
  });

  it('does not draw while the map is shown as the players see it', async () => {
    const { engine } = mount(withArea());
    await open();
    await waitFor(() => expect(engine.state.created).toBe(1));
    const button = (name: string) => screen.getByRole('button', { name });
    const pressed = (name: string) => button(name).getAttribute('aria-pressed');
    fireEvent.click(button('Draw an area'));
    fireEvent.click(button('Players’ view'));
    await waitFor(() => expect(engine.state.drawing).toBe(false));
    expect(pressed('Select')).toBe('true');
    fireEvent.click(button('Draw an area'));
    await waitFor(() => expect(engine.state.drawing).toBe(true));
    expect(pressed('Players’ view')).toBe('false');
  });

  it('deletes an area after asking', async () => {
    const deleteArea = vi.fn().mockResolvedValue(undefined);
    mount(withArea(), { deleteArea });
    await open();
    fireEvent.click(row('Entrance hall'));
    fireEvent.click(within(card()).getByRole('button', { name: 'Delete area' }));
    expect(deleteArea).not.toHaveBeenCalled();
    fireEvent.click(within(card()).getByRole('button', { name: 'Yes, delete' }));
    await waitFor(() => expect(deleteArea).toHaveBeenCalledWith('a-2'));
  });

  it('draws a new area on the map: the rectangle becomes a hidden area with a numbered name', async () => {
    const createArea = vi.fn().mockResolvedValue('a-3');
    const { engine } = mount(withArea(), { createArea });
    await open();
    await waitFor(() => expect(engine.state.created).toBe(1));

    fireEvent.click(screen.getByRole('button', { name: 'Draw an area' }));
    expect(screen.getByText('Drag on the map to choose the squares.')).toBeTruthy();
    await waitFor(() => expect(engine.state.drawing).toBe(true));

    act(() => engine.state.options!.onAreaDrawn!({ column: 1, row: 2, width: 3, height: 1 }));
    await waitFor(() =>
      expect(createArea).toHaveBeenCalledWith('m-1', {
        name: 'Area 3',
        column: 1,
        row: 2,
        width: 3,
        height: 1,
        hidden: true,
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Draw an area' }));
    await waitFor(() => expect(engine.state.drawing).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: 'Select' }));
    await waitFor(() => expect(engine.state.drawing).toBe(false));
  });

  it('highlights an area on the map when it is chosen in the list', async () => {
    const { engine } = mount(withArea());
    await open();
    fireEvent.click(screen.getByRole('button', { name: /^Entrance hall/ }));
    await waitFor(() => expect(engine.state.selected).toBe('a-2'));
  });

  it('says the areas have nothing yet, and explains what hidden means', async () => {
    mount(gmMaps());
    await open();
    expect(screen.getByText('No areas yet.')).toBeTruthy();
    expect(
      screen.getByText('A hidden area is covered for the players until you reveal it.'),
    ).toBeTruthy();
  });
});

describe('the full-screen editor', () => {
  it('draws an area, names it, sets it hidden at start, and shows it striped to the GM and blank to the players', async () => {
    const createArea = vi.fn().mockResolvedValue('a-9');
    const patchArea = vi.fn().mockResolvedValue(undefined);
    const maps = (areas: ReturnType<typeof gmArea>[]) =>
      gmMaps({ dungeons: [gmDungeon({ maps: [gmMap({ areas })] })] });
    const { engine, update } = mount(maps([]), { createArea, patchArea });
    await open();
    await waitFor(() => expect(engine.state.created).toBe(1));

    fireEvent.click(screen.getByRole('button', { name: 'Draw an area' }));
    await waitFor(() => expect(engine.state.drawing).toBe(true));
    await act(async () =>
      engine.state.options!.onAreaDrawn!({ column: 1, row: 2, width: 3, height: 1 }),
    );
    // One drag, one area: the tool goes back to Select, with the new area chosen.
    await waitFor(() => expect(engine.state.drawing).toBe(false));
    const area = gmArea({
      id: 'a-9',
      name: 'Area 1',
      column: 1,
      row: 2,
      width: 3,
      height: 1,
      hidden: false,
    });
    update(maps([area]));
    await waitFor(() => expect(engine.state.selected).toBe('a-9'));
    const chosen = screen.getByRole('group', { name: 'Chosen area' });

    const name = within(chosen).getByLabelText('Area name (only you see it)');
    fireEvent.change(name, { target: { value: 'Vault' } });
    fireEvent.blur(name);
    await waitFor(() => expect(patchArea).toHaveBeenCalledWith('a-9', { name: 'Vault' }));

    fireEvent.click(within(chosen).getByLabelText('Hidden at start'));
    await waitFor(() => expect(patchArea).toHaveBeenCalledWith('a-9', { hidden: true }));
    update(maps([{ ...area, name: 'Vault', hidden: true }]));

    // The GM's map has it as a hidden area, which is drawn striped; nothing covers it.
    await waitFor(() =>
      expect(engine.lastMap()?.areas).toMatchObject([{ id: 'a-9', hidden: true }]),
    );
    expect(engine.lastMap()?.covers).toBeUndefined();

    const players = screen.getByRole('button', { name: 'Players’ view' });
    fireEvent.click(players);
    expect(players.getAttribute('aria-pressed')).toBe('true');
    // The players get no outline and no name, only a blank over the squares.
    await waitFor(() => expect(engine.lastMap()?.areas).toEqual([]));
    expect(engine.lastMap()?.covers).toEqual([{ column: 1, row: 2, width: 3, height: 1 }]);
  });
});

describe('the chosen area while its saved name arrives', () => {
  // The name comes back from the server a moment after the typing: a tap on the card that is under way then
  // (pressed on one element, released on another) would be lost if the card were built again.
  it('keeps the same "Hidden at start" and shows the saved name', async () => {
    const maps = (name: string) =>
      gmMaps({
        dungeons: [gmDungeon({ maps: [gmMap({ areas: [gmArea({ id: 'a-9', name })] })] })],
      });
    const { update } = mount(maps('Area 1'));
    await openOn('Areas');
    fireEvent.click(screen.getByRole('button', { name: /^Area 1/ }));
    const chosen = () => within(screen.getByRole('group', { name: 'Chosen area' }));
    const hidden = chosen().getByLabelText('Hidden at start');

    update(maps('Vault'));

    expect((chosen().getByLabelText('Area name (only you see it)') as HTMLInputElement).value).toBe(
      'Vault',
    );
    expect(chosen().getByLabelText('Hidden at start')).toBe(hidden);
  });
});

describe('the editor around the map', () => {
  const two = () => [gmMap(), gmMap({ id: 'm-2', name: 'Reading room', position: 1 })];
  const archive = (maps = two()) =>
    gmMaps({
      dungeons: [
        gmDungeon({ maps }),
        gmDungeon({ id: 'd-2', name: 'Catacombs', position: 1, maps: [] }),
      ],
    });
  const strip = () => within(screen.getByRole('navigation', { name: 'Every map' }));
  const title = () => screen.getByRole('heading', { level: 2 }).textContent;

  it('jumps between maps from the strip, grouped by dungeon', async () => {
    mount(archive());
    await open();
    expect(strip().getByRole('group', { name: 'Catacombs' })).toBeTruthy();
    const current = (name: string) =>
      strip().getByRole('button', { name }).getAttribute('aria-current');
    expect(current('Vault of the lich')).toBe('page');
    fireEvent.click(strip().getByRole('button', { name: 'Reading room' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Reading room' })).toBeTruthy();
    expect(current('Reading room')).toBe('page');
    expect(current('Vault of the lich')).toBeNull();
  });

  it('adds a map from the strip, keeping the open one until the new one arrives', async () => {
    const uploadMap = vi.fn().mockResolvedValue('m-9');
    const { update } = mount(archive(), { uploadMap });
    await open();
    const catacombs = within(strip().getByRole('group', { name: 'Catacombs' }));
    fireEvent.click(catacombs.getByRole('button', { name: '+ Picture' }));
    choose(field('Picture (PNG or JPEG)'), png());
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    await waitFor(() => expect(screen.queryByLabelText('Map name')).toBeNull());
    expect(uploadMap).toHaveBeenCalledWith(expect.objectContaining({ dungeonId: 'd-2' }));
    expect(title()).toBe('Vault of the lich');
    update(archive([...two(), gmMap({ id: 'm-9', name: 'Cellar', position: 2 })]));
    expect(screen.getByRole('heading', { level: 2, name: 'Cellar' })).toBeTruthy();
    // Deleted from elsewhere, it leaves the editor and does not bring back the one left for it.
    update(archive());
    expect(screen.queryByTestId('map-editor')).toBeNull();
  });

  it('offers a drawn map and a new dungeon from the strip', async () => {
    const createDungeon = vi.fn().mockResolvedValue('d-9');
    mount(archive(), { createDungeon, drawings: vi.fn().mockResolvedValue([]) });
    await open();
    fireEvent.click(strip().getAllByRole('button', { name: '+ Drawn' })[0]!);
    expect(await screen.findByRole('form', { name: 'Add a drawn map' })).toBeTruthy();
    fireEvent.click(strip().getByRole('button', { name: '+ Dungeon' }));
    await waitFor(() => expect(createDungeon).toHaveBeenCalledWith('Dungeon'));
  });

  it('marks the Grid tab while the grid is still the one the map started with', async () => {
    const withCell = (cellSize: number) =>
      gmMaps({
        dungeons: [
          gmDungeon({
            maps: [gmMap({ grid: { enabled: true, cellSize, offsetX: 0, offsetY: 0 } })],
          }),
        ],
      });
    const { update } = mount(withCell(70));
    await open();
    const grid = () => screen.getByRole('tab', { name: /^Grid/ }).textContent;
    expect(grid()).toContain('Calibrate the grid');
    update(withCell(50));
    expect(grid()).toBe('Grid');
  });
});

describe('the player version', () => {
  it('warns plainly that without one the players receive the original', async () => {
    mount(gmMaps());
    await openOn('Players');
    expect(
      screen.getByText(
        'No player version: the players receive the original, including anything you meant to keep hidden.',
      ),
    ).toBeTruthy();
    expect(screen.queryByText('Remove the player version')).toBeNull();
  });

  it('uploads one, and reports when the players have it', async () => {
    const setPlayerImage = vi.fn().mockResolvedValue(undefined);
    mount(gmMaps(), { setPlayerImage });
    await openOn('Players');
    const file = png('player.png');
    choose(field('Upload the player version'), file);
    await waitFor(() => expect(setPlayerImage).toHaveBeenCalledWith('m-1', file));
  });

  it('removes it after asking, and Players’ view shows their picture while it exists', async () => {
    const removePlayerImage = vi.fn().mockResolvedValue(undefined);
    const maps = gmMaps({
      dungeons: [
        gmDungeon({
          maps: [
            gmMap({
              hasPlayerVersion: true,
              playerUrl: '/api/v1/maps/m-1/image?variant=player&k=bbbbbbbbbbbb',
            }),
          ],
        }),
      ],
    });
    const { engine } = mount(maps, { removePlayerImage });
    await openOn('Players');
    expect(screen.getByText('The players receive the player version.')).toBeTruthy();
    expect(screen.queryByText(/No player version/)).toBeNull();

    const players = screen.getByRole('button', { name: 'Players’ view' });
    await waitFor(() => expect(engine.lastMap()?.imageUrl).toContain('variant=original'));
    fireEvent.click(players);
    await waitFor(() => expect(engine.lastMap()?.imageUrl).toContain('variant=player'));
    fireEvent.click(players);
    await waitFor(() => expect(engine.lastMap()?.imageUrl).toContain('variant=original'));

    fireEvent.click(screen.getByRole('button', { name: 'Remove the player version' }));
    expect(removePlayerImage).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Yes, delete' }));
    await waitFor(() => expect(removePlayerImage).toHaveBeenCalledWith('m-1'));
  });

  it('warns about a picture that is too large for an iPad or iPhone', async () => {
    mount(gmMaps({ dungeons: [gmDungeon({ maps: [gmMap({ large: true })] })] }));
    await openOn('Players');
    expect(screen.getByText(/very large \(over 16 megapixels\)/)).toBeTruthy();
  });
});

describe('the screen as a whole', () => {
  it('copes with no data yet, and with the open map being deleted from elsewhere', async () => {
    const { update } = mount(null);
    expect(screen.queryByRole('region', { name: 'Lich crypt' })).toBeNull();
    update(gmMaps());
    await open();
    update(gmMaps({ dungeons: [gmDungeon({ maps: [] })] }));
    expect(screen.queryByTestId('map-editor')).toBeNull();
    expect(screen.getByRole('region', { name: 'Lich crypt' })).toBeTruthy();
  });

  it('turns every action off while one is running', async () => {
    const disabled = (name: string) =>
      (screen.getByRole('button', { name }) as HTMLButtonElement).disabled;
    const options = { busy: false };
    const maps = gmMaps({ activeMapId: 'm-1' });
    const { update } = mount(maps, {}, options);
    fireEvent.click(screen.getByRole('button', { name: 'Upload a picture map' }));
    options.busy = true;
    update(maps);
    expect(field('Dungeon name').disabled).toBe(true);
    for (const name of [
      'New dungeon',
      'Delete dungeon',
      'Upload',
      'Upload a picture map',
      'Add a drawn map',
    ])
      expect(disabled(name), name).toBe(true);
    await openOn('Map');
    for (const name of ['Show nothing', 'Delete']) expect(disabled(name), name).toBe(true);
  });

  it('keeps a heading for each dungeon, and one for the page while a map is open', async () => {
    mount(gmMaps());
    expect(screen.getByRole('heading', { level: 2, name: 'Lich crypt' })).toBeTruthy();
    await open();
    expect(screen.getByRole('heading', { level: 1, name: 'Maps' })).toBeTruthy();
  });

  it('speaks Italian', async () => {
    mount(gmMaps(), {}, { locale: 'it' });
    expect(screen.getByRole('heading', { name: 'Mappe' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Vault of the lich' }));
    expect(await screen.findByRole('region', { name: 'Mappa' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Vista dei giocatori' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /^Griglia/ })).toBeTruthy();
    tab('Giocatori');
    expect(screen.getByText(/Nessuna versione per i giocatori/)).toBeTruthy();
  });
});

describe('adding a drawn map', () => {
  const pack = [
    { drawingRef: 'fictional/rooms', used: true },
    { drawingRef: 'fictional/annex', used: false },
  ];

  const drawnForm = () => fireEvent.click(screen.getByRole('button', { name: 'Add a drawn map' }));

  it('offers only the drawings no map uses, and creates the map from the one chosen', async () => {
    const drawings = vi.fn().mockResolvedValue(pack);
    const createDrawnMap = vi.fn().mockResolvedValue('m-9');
    mount(gmMaps(), { drawings, createDrawnMap });
    drawnForm();
    const choice = (await screen.findByLabelText('Drawing')) as HTMLSelectElement;
    expect([...choice.options].map((option) => option.value)).toEqual(['fictional/annex']);
    fireEvent.change(screen.getByLabelText('Name of the drawn map'), {
      target: { value: 'The annex' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add drawn map' }));
    await waitFor(() => expect(createDrawnMap).toHaveBeenCalledTimes(1));
    expect(createDrawnMap).toHaveBeenCalledWith({
      drawingRef: 'fictional/annex',
      name: 'The annex',
      dungeonId: 'd-1',
      caption: undefined,
    });
    await waitFor(() => expect(screen.queryByLabelText('Drawing')).toBeNull());
  });

  it('keeps the form and what was typed when the server refuses', async () => {
    const createDrawnMap = vi.fn().mockRejectedValue(new Error('refused'));
    const { failures } = mount(gmMaps(), {
      drawings: vi.fn().mockResolvedValue(pack),
      createDrawnMap,
    });
    drawnForm();
    fireEvent.change(await screen.findByLabelText('Name of the drawn map'), {
      target: { value: 'The annex' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add drawn map' }));
    await waitFor(() => expect(failures).toHaveLength(1));
    expect(field('Name of the drawn map').value).toBe('The annex');
  });

  it('says so when every drawing already has a map, and when the pack cannot be read', async () => {
    const drawings = vi.fn().mockResolvedValue([{ drawingRef: 'fictional/rooms', used: true }]);
    const first = mount(gmMaps(), { drawings });
    drawnForm();
    expect(await screen.findByText('Every drawing of the pack already has a map.')).toBeTruthy();
    first.unmount();
    mount(gmMaps(), { drawings: vi.fn().mockResolvedValue([]) });
    drawnForm();
    expect(await screen.findByText(/pack is missing or could not be loaded/)).toBeTruthy();
  });

  it('marks a map that cannot be drawn, and tells the GM why in their language', async () => {
    const broken = gmMap({
      id: 'm-2',
      name: 'Broken floor',
      source: 'DRAWING',
      error: 'DRAWING_UNAVAILABLE',
    });
    const maps = gmMaps({ dungeons: [gmDungeon({ maps: [gmMap(), broken] })] });
    mount(maps, { drawings: vi.fn().mockResolvedValue([]) }, { locale: 'it' });
    expect(screen.getByText('Non si può disegnare')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Broken floor' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Controlla il pack');
    expect(screen.queryByRole('region', { name: 'Mappa' })).toBeNull();
  });
});

describe('rooms, overlays and display options of a drawn map', () => {
  const drawnMap = (over: Partial<GmDrawn> = {}) =>
    gmMaps({
      dungeons: [
        gmDungeon({
          maps: [
            gmMap({
              source: 'DRAWING',
              originalUrl: '/api/v1/campaigns/c-1/maps/m-1/drawing.svg?k=0123456789abcdef',
              drawn: {
                rooms: [
                  { id: 'hall', label: 'Entrance hall', revealed: true, rects: [] },
                  { id: 'vault', label: 'Hidden vault', revealed: false, rects: [] },
                ],
                overlays: [
                  { id: 'barricade', label: 'Barricade in the annex', on: false },
                  { id: 'gate', label: 'Opened gate', on: true },
                ],
                options: { grid: true, coords: false, lights: true },
                ...over,
              },
            }),
          ],
        }),
      ],
    });

  it('shows the rooms in their tab, and the overlays and display options under Display', async () => {
    mount(drawnMap());
    await open();
    expect(screen.getByRole('heading', { name: 'Rooms' })).toBeTruthy();
    expect(screen.getByText('Entrance hall')).toBeTruthy();
    expect(screen.getByText('Hidden vault')).toBeTruthy();
    expect(screen.getAllByText('Revealed')).toHaveLength(1);
    expect(screen.getAllByText('Hidden')).toHaveLength(1);
    tab('Display');
    expect(screen.getByRole('heading', { name: 'Overlays' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Display options' })).toBeTruthy();
    expect(screen.getByText('Barricade in the annex')).toBeTruthy();
    expect((screen.getByLabelText('Draw the grid') as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText('Draw the coordinates') as HTMLInputElement).checked).toBe(false);
    expect((screen.getByLabelText('Draw the lighting') as HTMLInputElement).checked).toBe(true);
  });

  it('sets a chosen room hidden at start or not, and offers neither a new name nor deletion', async () => {
    const patchDrawn = vi.fn().mockResolvedValue(undefined);
    mount(drawnMap(), { patchDrawn });
    await open();
    const card = () => screen.getByRole('group', { name: 'Chosen room' });
    fireEvent.click(screen.getByRole('button', { name: /^Hidden vault/ }));
    expect(within(card()).queryByRole('textbox')).toBeNull();
    expect(within(card()).queryByRole('button')).toBeNull();
    fireEvent.click(within(card()).getByLabelText('Hidden at start'));
    await waitFor(() =>
      expect(patchDrawn).toHaveBeenCalledWith('m-1', { revealed: { vault: true } }),
    );
    fireEvent.click(screen.getByRole('button', { name: /^Entrance hall/ }));
    fireEvent.click(within(card()).getByLabelText('Hidden at start'));
    await waitFor(() =>
      expect(patchDrawn).toHaveBeenCalledWith('m-1', { revealed: { hall: false } }),
    );
  });

  it('switches an overlay on and another off', async () => {
    const patchDrawn = vi.fn().mockResolvedValue(undefined);
    mount(drawnMap(), { patchDrawn });
    await openOn('Display');
    fireEvent.click(screen.getByRole('button', { name: 'Switch on' }));
    await waitFor(() =>
      expect(patchDrawn).toHaveBeenCalledWith('m-1', { overlays: { barricade: true } }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Switch off' }));
    await waitFor(() =>
      expect(patchDrawn).toHaveBeenCalledWith('m-1', { overlays: { gate: false } }),
    );
  });

  it('switches a display option', async () => {
    const patchDrawn = vi.fn().mockResolvedValue(undefined);
    mount(drawnMap(), { patchDrawn });
    await openOn('Display');
    fireEvent.click(screen.getByLabelText('Draw the coordinates'));
    await waitFor(() =>
      expect(patchDrawn).toHaveBeenCalledWith('m-1', { options: { coords: true } }),
    );
    fireEvent.click(screen.getByLabelText('Draw the grid'));
    await waitFor(() =>
      expect(patchDrawn).toHaveBeenCalledWith('m-1', { options: { grid: false } }),
    );
  });

  it('says so when the drawing has no rooms or overlays to list, and still offers the options', async () => {
    mount(drawnMap({ rooms: [], overlays: [] }));
    await openOn('Display');
    expect(screen.getAllByText('The drawing has none.')).toHaveLength(1);
    tab('Rooms');
    expect(screen.getByText('The drawing has none.')).toBeTruthy();
    tab('Display');
    expect(screen.getByLabelText('Draw the grid')).toBeTruthy();
  });

  it('offers none of it on an image map', async () => {
    mount(gmMaps());
    await open();
    expect(screen.queryByRole('heading', { name: 'Overlays' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Display options' })).toBeNull();
    expect(screen.queryByLabelText('Draw the lighting')).toBeNull();
  });
});
