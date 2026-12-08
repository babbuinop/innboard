// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Api } from '@innboard/client';
import { App } from '../src/App.js';
import {
  fakeApi,
  fakeGmRealtime,
  fakeMapEngine,
  gmDungeon,
  gmMap,
  gmMaps,
  gmModule,
  OPEN_CAMPAIGN,
  stubHealth,
  withLocale,
} from './support/testing.js';

/*
 * The Script, Note and Session notes panes of Session mode (release 0.9, ticket 08). The server is played by the fake
 * API; the notes and the marks are GM HTTP routes, not snapshots.
 */

beforeEach(() => stubHealth((impl) => vi.stubGlobal('fetch', impl)));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const LIVE = gmModule({
  mode: 'SESSION',
  lan: [{ address: '192.168.1.50', port: 47821, url: 'http://192.168.1.50:47821' }],
});
const MAPS = gmMaps({
  activeMapId: 'm-1',
  dungeons: [
    gmDungeon({
      maps: [gmMap({ id: 'm-1', name: 'Gate hall' }), gmMap({ id: 'm-2', name: 'Cellar' })],
    }),
  ],
});

const SCRIPT = [
  '---',
  'kind: session-script',
  '---',
  '# Evening',
  '## Arrival',
  'Go down to the [[Cellar]] and ask [[Brann]] about the [[Letter]].',
  '## Departure',
  'They leave.',
  '',
].join('\n');
const entry = (name: string, kind: string, links: unknown[] = []) => ({
  name,
  folder: '',
  kind,
  aliases: [],
  tags: [],
  links,
  backlinks: [],
});
const link = (target: string, type: string) => ({ target, resolved: { type, name: target } });
const INDEX = [
  entry('Evening', 'session-script', [
    link('Cellar', 'map'),
    link('Brann', 'note'),
    link('Letter', 'handout'),
  ]),
  entry('Brann', 'npc'),
];

function api(extra: Record<string, unknown> = {}) {
  const calls = {
    showMap: vi.fn(() => Promise.resolve()),
    setSceneMark: vi.fn(() => Promise.resolve()),
    updateSessionRecord: vi.fn(() => Promise.resolve()),
  };
  const marks = { current: null as string | null, marks: [] as unknown[] };
  const fake = fakeApi({
    notes: (q?: string) =>
      Promise.resolve(q ? INDEX.filter((note) => note.name.includes(q)) : INDEX),
    readNote: (name: string) =>
      Promise.resolve({
        name,
        folder: '',
        kind: name === 'Evening' ? 'session-script' : 'npc',
        content: name === 'Evening' ? SCRIPT : '# Brann\nA dwarf who keeps the keys.\n',
      }),
    sceneMarks: () => Promise.resolve({ ...marks }),
    setSceneMark: (change: { script: string; scene: string; played: boolean }) => {
      marks.marks = change.played ? [{ ...change, sessionId: 's-1' }] : [];
      return calls.setSceneMark();
    },
    showMap: calls.showMap,
    sessionRecords: () => Promise.resolve([{ id: 's-1', status: 'ACTIVE' }]),
    sessionRecord: () => Promise.resolve({ id: 's-1', notes: 'Earlier' }),
    updateSessionRecord: calls.updateSessionRecord,
    ...extra,
  });
  return { fake, calls };
}

function inSession(fake: Api) {
  const rt = fakeGmRealtime();
  render(
    withLocale(
      'en',
      <App
        api={fake}
        realtime={rt.realtime}
        createMapView={fakeMapEngine().create}
        paneStore={null}
      />,
    ),
  );
  act(() =>
    rt.state.options!.onSnapshot({
      revision: 1,
      view: 'gm',
      modules: { devices: LIVE, campaign: OPEN_CAMPAIGN, maps: MAPS },
    }),
  );
  fireEvent.click(screen.getByTestId('session-back'));
}

describe('the Script pane', () => {
  it('shows the scenes in written order, and marks one played', async () => {
    const { fake, calls } = api();
    inSession(fake);
    fireEvent.click(screen.getByTestId('dock-script'));
    const pane = await screen.findByTestId('script-pane');
    const boxes = await within(pane).findAllByRole('checkbox');
    expect(boxes.map((box) => box.closest('label')?.textContent)).toEqual(['Arrival', 'Departure']);
    expect(boxes[0]!.closest('label')!.className).toContain('min-h-11');

    fireEvent.click(boxes[0]!);
    await waitFor(() => expect(calls.setSceneMark).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect((within(pane).getAllByRole('checkbox')[0] as HTMLInputElement).checked).toBe(true),
    );
  });

  it('opens a map link for editing without showing it on the table', async () => {
    const { fake, calls } = api();
    inSession(fake);
    fireEvent.click(screen.getByTestId('dock-script'));
    const pane = await screen.findByTestId('script-pane');
    const table = screen.getByTestId('pane-table');
    expect(
      within(table)
        .getByRole('button', { name: /Gate hall/ })
        .getAttribute('aria-pressed'),
    ).toBe('true');

    fireEvent.click(await within(pane).findByRole('button', { name: 'Cellar' }));
    await waitFor(() =>
      expect(
        within(table)
          .getByRole('button', { name: /Cellar/ })
          .getAttribute('aria-pressed'),
      ).toBe('true'),
    );
    expect(screen.getByTestId('table-badge').textContent).toContain('On the table: Gate hall');
    expect(calls.showMap).not.toHaveBeenCalled();
  });

  it('opens a note link in the Note pane, and a handout link in the Handouts pane', async () => {
    const { fake } = api();
    inSession(fake);
    fireEvent.click(screen.getByTestId('dock-script'));
    const pane = await screen.findByTestId('script-pane');
    expect(screen.queryByTestId('pane-note')).toBeNull();

    fireEvent.click(await within(pane).findByRole('button', { name: 'Brann' }));
    const note = await screen.findByTestId('pane-note');
    expect(await within(note).findByText(/keeps the keys/)).toBeTruthy();

    expect(screen.queryByTestId('pane-handouts')).toBeNull();
    fireEvent.click(within(pane).getByRole('button', { name: 'Letter' }));
    expect(await screen.findByTestId('pane-handouts')).toBeTruthy();
  });
});

describe('the Note pane', () => {
  it('opens a note found by search', async () => {
    const { fake } = api();
    inSession(fake);
    fireEvent.click(screen.getByTestId('dock-note'));
    const pane = await screen.findByTestId('note-pane');
    fireEvent.change(within(pane).getByRole('searchbox'), { target: { value: 'Bra' } });
    fireEvent.click(await within(pane).findByRole('button', { name: 'Brann' }));
    expect(await within(pane).findByText(/keeps the keys/)).toBeTruthy();
  });
});

describe('the Session notes pane', () => {
  it('shows the running session’s notes and saves what is typed', async () => {
    const { fake, calls } = api();
    inSession(fake);
    fireEvent.click(screen.getByTestId('dock-sessionNotes'));
    const text = await screen.findByLabelText('Notes of this evening');
    expect((text as HTMLTextAreaElement).value).toBe('Earlier');
    fireEvent.change(text, { target: { value: 'Earlier, and the dwarf lied' } });
    await waitFor(
      () =>
        expect(calls.updateSessionRecord).toHaveBeenCalledWith('s-1', {
          notes: 'Earlier, and the dwarf lied',
        }),
      { timeout: 3000 },
    );
    expect(await screen.findByText('Saved.')).toBeTruthy();
  });
});
