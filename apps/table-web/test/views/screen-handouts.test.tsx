// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { SnapshotMessage } from '@innboard/contracts';
import {
  fakeApi,
  fakeMapEngine,
  fakeRealtime,
  tableMapExample,
  withLocale,
} from '../support/testing.js';
import { TableViewScreen } from '../../src/views/TableViewScreen.js';

afterEach(cleanup);

const handout = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  title: `Title ${id}`,
  description: '',
  contentType: 'DOCUMENT',
  document: {
    heading: `Heading ${id}`,
    subtitle: '',
    sections: [{ label: 'Reward', text: '50 gp' }],
    quote: '',
  },
  updatedAt: '2026-11-25T10:00:00.000Z',
  ...over,
});

function open(
  view: 'interactive' | 'display',
  { closeShownHandout = vi.fn(async () => undefined), locale = 'en' as 'en' | 'it' } = {},
) {
  const realtime = fakeRealtime();
  const engine = fakeMapEngine();
  const page = render(
    withLocale(
      locale,
      <TableViewScreen
        view={view}
        api={fakeApi({ closeShownHandout })}
        realtime={realtime.realtime}
        navigate={vi.fn()}
        createMapView={engine.create}
      />,
    ),
  );
  let revision = 0;
  const send = (handouts: unknown, map: unknown = tableMapExample) =>
    act(() =>
      realtime.state.options!.onSnapshot({
        revision: (revision += 1),
        view,
        modules: { maps: { map }, ...(handouts === undefined ? {} : { handouts }) },
      } as SnapshotMessage),
    );
  return { ...page, engine, send, closeShownHandout };
}

/** The only control a screen may have over a handout: the tablet's, and never the TV's (ADR-034). */
const controls = (view: 'interactive' | 'display') =>
  expect(screen.queryAllByRole('button').map((button) => button.textContent)).toEqual(
    view === 'interactive' ? ['Back to the map'] : [],
  );

/** On both screens the map stays behind the card (stage.test.tsx). */
const mapIsThere = () => expect(screen.getByRole('region', { name: 'Map' })).toBeTruthy();

describe.each(['display', 'interactive'] as const)('the %s screen and a shown handout', (view) => {
  it('shows it over the map, and returns to the map when the GM clears it', async () => {
    const { send, engine } = open(view);
    send({ shown: null });
    expect(screen.getByRole('region', { name: 'Map' })).toBeTruthy();
    await waitFor(() => expect(engine.state.maps).toHaveLength(1));

    send({ shown: handout('a') });
    const shown = screen.getByTestId('shown-handout');
    expect(shown.textContent).toContain('Heading a');
    expect(shown.textContent).toContain('50 gp');
    mapIsThere();

    send({ shown: null });
    expect(screen.queryByTestId('shown-handout')).toBeNull();
    expect(screen.getByRole('region', { name: 'Map' })).toBeTruthy();
  });

  it('shows another handout in place of the previous one', () => {
    const { send } = open(view);
    send({ shown: handout('a') });
    send({ shown: handout('b') });
    expect(screen.getByTestId('shown-handout').textContent).toContain('Heading b');
    expect(screen.queryByText('Heading a')).toBeNull();
  });

  it('shows it even while no map is on the table', () => {
    const { send } = open(view);
    send({ shown: handout('a') }, null);
    expect(screen.getByTestId('shown-handout').textContent).toContain('Heading a');
  });

  it('inserts what looks like markup as text', () => {
    const { send, container } = open(view);
    send({
      shown: handout('a', {
        document: {
          heading: '<img src=x onerror=alert(1)>',
          subtitle: '',
          sections: [],
          quote: '',
        },
      }),
    });
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByTestId('shown-handout').textContent).toContain(
      '<img src=x onerror=alert(1)>',
    );
  });

  it('draws a payload that carries more than the contract allows as the map, not as a handout', () => {
    const { send } = open(view);
    send({ shown: { ...handout('a'), status: 'PUBLISHED', gmNotes: 'secret' } });
    expect(screen.queryByTestId('shown-handout')).toBeNull();
    expect(screen.getByRole('region', { name: 'Map' })).toBeTruthy();
  });

  it('has no control but the tablet’s Back to the map: a TV cannot be touched', () => {
    const { send } = open(view);
    send({ shown: handout('a') });
    controls(view);
    expect(screen.getByTestId(`view-${view}`)).toBeTruthy();
  });
});

const picture = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  title: `Title ${id}`,
  description: `Caption ${id}`,
  contentType: 'IMAGE',
  image: { url: `/api/v1/handouts/${id}/image?k=abc`, width: 210, height: 140 },
  updatedAt: '2026-11-25T10:00:00.000Z',
  ...over,
});

describe.each(['display', 'interactive'] as const)('the %s screen and a shown picture', (view) => {
  it('shows the picture large, with no controls, and returns to the map', () => {
    const { send } = open(view);
    send({ shown: picture('p') });
    const img = screen.getByRole('img', { name: 'Title p' }) as HTMLImageElement;
    expect(img.getAttribute('src')).toBe('/api/v1/handouts/p/image?k=abc');
    expect(img.className).toMatch(/object-contain/);
    expect(screen.getByTestId('shown-handout').textContent).toContain('Caption p');
    mapIsThere();
    controls(view);

    send({ shown: null });
    expect(screen.queryByTestId('shown-handout')).toBeNull();
    expect(screen.getByRole('region', { name: 'Map' })).toBeTruthy();
  });

  it('switches from a document to a picture, and updates in place when the picture is replaced', () => {
    const { send } = open(view);
    send({ shown: handout('a') });
    send({ shown: picture('a') });
    expect(screen.getByRole('img').getAttribute('src')).toBe('/api/v1/handouts/a/image?k=abc');
    expect(screen.queryByText('Heading a')).toBeNull();

    send({
      shown: picture('a', {
        image: { url: '/api/v1/handouts/a/image?k=new', width: 140, height: 210 },
      }),
    });
    expect(screen.getAllByRole('img')).toHaveLength(1);
    expect(screen.getByRole('img').getAttribute('src')).toBe('/api/v1/handouts/a/image?k=new');
  });

  it('draws a picture payload that carries an asset id or a file name as the map', () => {
    const { send } = open(view);
    send({ shown: picture('p', { image: { url: '/x', width: 1, height: 1, assetId: 'secret' } }) });
    expect(screen.queryByTestId('shown-handout')).toBeNull();
    expect(screen.getByRole('region', { name: 'Map' })).toBeTruthy();
  });
});

describe('the table closing the handout shown on the tablet', () => {
  const back = () => screen.getByRole('button', { name: 'Back to the map' });

  it('asks the server, 56 px at the bottom right, and leaves only when the server says so', async () => {
    const t = open('interactive');
    t.send({ shown: handout('a') });
    expect(back().className).toMatch(/(^| )h-14( |$)/);
    expect(back().className).toMatch(/bottom-/);
    expect(back().className).toMatch(/right-/);

    await act(async () => void fireEvent.click(back()));
    expect(t.closeShownHandout).toHaveBeenCalledOnce();
    // The screen draws what the snapshot says, never what it hopes happened.
    expect(screen.getByTestId('shown-handout')).toBeTruthy();
    t.send({ shown: null });
    expect(screen.queryByTestId('shown-handout')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Back to the map' })).toBeNull();
  });

  it('is there while no map is on the table too', () => {
    const t = open('interactive');
    t.send({ shown: handout('a') }, null);
    expect(back()).toBeTruthy();
  });

  it('says so, over the card, when the server cannot be reached', async () => {
    const t = open('interactive', {
      closeShownHandout: vi.fn(async () => Promise.reject(new Error('offline'))),
    });
    t.send({ shown: handout('a') });
    await act(async () => void fireEvent.click(back()));
    const notice = screen.getByText('Not connected. Try again in a moment.');
    // Later in the page than the card, so the card does not cover it.
    expect(
      screen.getByTestId('shown-handout').compareDocumentPosition(notice) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByTestId('shown-handout')).toBeTruthy();
  });

  it('is named in Italian', () => {
    const t = open('interactive', { locale: 'it' });
    t.send({ shown: handout('a') });
    expect(screen.getByRole('button', { name: 'Torna alla mappa' })).toBeTruthy();
  });
});
