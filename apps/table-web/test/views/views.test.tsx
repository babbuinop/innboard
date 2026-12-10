// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { ApiError } from '@innboard/client';
import { fakeApi, fakeRealtime, waitingSelf, withLocale } from '../support/testing.js';
import { JoinView } from '../../src/views/JoinView.js';
import { TableViewScreen } from '../../src/views/TableViewScreen.js';

afterEach(cleanup);

describe('the join view', () => {
  it('shows the device short id once it has joined, and nothing of the game', async () => {
    const { realtime } = fakeRealtime();
    const { container } = render(
      withLocale(
        'en',
        <JoinView
          api={fakeApi({ join: async () => waitingSelf('K7P2') })}
          realtime={realtime}
          navigate={vi.fn()}
        />,
      ),
    );
    expect(screen.getByTestId('device-id').textContent).toBe('····');
    await waitFor(() => expect(screen.getByTestId('device-id').textContent).toBe('K7P2'));
    expect(container.textContent).toContain('Waiting for the GM');
    expect(container.textContent).not.toMatch(/map|handout|campaign/i);
  });

  it('is fully translated: the same page in Italian', async () => {
    const { realtime } = fakeRealtime();
    const { container } = render(
      withLocale('it', <JoinView api={fakeApi()} realtime={realtime} navigate={vi.fn()} />),
    );
    await waitFor(() => expect(screen.getByTestId('device-id').textContent).toBe('K7P2'));
    expect(container.textContent).toContain('In attesa del GM');
    expect(container.textContent).toContain('ID del dispositivo');
  });

  it('moves straight to its view when the device was already assigned', async () => {
    const navigate = vi.fn();
    const assigned = {
      shortId: 'K7P2',
      status: 'ASSIGNED',
      deviceClass: 'DISPLAY',
      view: 'display',
    } as const;
    render(
      withLocale(
        'en',
        <JoinView
          api={fakeApi({ join: async () => assigned })}
          realtime={fakeRealtime().realtime}
          navigate={navigate}
        />,
      ),
    );
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/display'));
  });

  it('moves on by itself when the GM assigns it, with no click', async () => {
    const navigate = vi.fn();
    const { realtime, state } = fakeRealtime();
    render(withLocale('en', <JoinView api={fakeApi()} realtime={realtime} navigate={navigate} />));
    await waitFor(() => expect(state.options).not.toBeNull());
    expect(state.options!.view).toBe('join');
    act(() => state.options!.onAssigned('player'));
    expect(navigate).toHaveBeenCalledWith('/player');
  });

  it('joins again, as a new device, when the GM disconnects it', async () => {
    const join = vi
      .fn()
      .mockResolvedValueOnce(waitingSelf('K7P2'))
      .mockResolvedValueOnce(waitingSelf('M4N9'));
    const { realtime, state } = fakeRealtime();
    render(
      withLocale('en', <JoinView api={fakeApi({ join })} realtime={realtime} navigate={vi.fn()} />),
    );
    await waitFor(() => expect(screen.getByTestId('device-id').textContent).toBe('K7P2'));
    // The connection opens in an effect after K7P2 renders; a slow runner can get here first.
    await waitFor(() => expect(state.connections).toBe(1));
    act(() => state.options!.onDisconnected());
    await waitFor(() => expect(screen.getByTestId('device-id').textContent).toBe('M4N9'));
    expect(join).toHaveBeenCalledTimes(2);
  });

  it('draws the join QR code when there is one, and none when there is not', async () => {
    const qr = { url: 'http://192.168.1.50:47821/join', qr: { size: 21, path: 'M0 0h1v1h-1z' } };
    const withQr = render(
      withLocale(
        'en',
        <JoinView
          api={fakeApi({ genericQr: async () => qr })}
          realtime={fakeRealtime().realtime}
          navigate={vi.fn()}
        />,
      ),
    );
    await waitFor(() =>
      expect(withQr.container.querySelector('svg[role="img"] path')?.getAttribute('d')).toBe(
        'M0 0h1v1h-1z',
      ),
    );
    withQr.unmount();

    const without = render(
      withLocale(
        'en',
        <JoinView api={fakeApi()} realtime={fakeRealtime().realtime} navigate={vi.fn()} />,
      ),
    );
    await waitFor(() => expect(screen.getByTestId('device-id').textContent).toBe('K7P2'));
    expect(without.container.querySelector('svg')).toBeNull();
  });
});

describe('the join page and its realtime connection (a race the real browser found)', () => {
  it('does not connect until the device has joined: the server refuses a connection with no cookie, for good', async () => {
    let finishJoin!: (value: ReturnType<typeof waitingSelf>) => void;
    const join = () =>
      new Promise<ReturnType<typeof waitingSelf>>((resolve) => (finishJoin = resolve));
    const { realtime, state } = fakeRealtime();
    render(
      withLocale('en', <JoinView api={fakeApi({ join })} realtime={realtime} navigate={vi.fn()} />),
    );
    await Promise.resolve();
    expect(state.connections).toBe(0);

    await act(async () => finishJoin(waitingSelf('K7P2')));
    await waitFor(() => expect(state.connections).toBe(1));
    expect(state.options!.view).toBe('join');
  });

  it('after a refusal it joins again and opens a NEW connection (the old one ended for good)', async () => {
    const join = vi
      .fn()
      .mockResolvedValueOnce(waitingSelf('K7P2'))
      .mockResolvedValueOnce(waitingSelf('M4N9'));
    const { realtime, state } = fakeRealtime();
    render(
      withLocale('en', <JoinView api={fakeApi({ join })} realtime={realtime} navigate={vi.fn()} />),
    );
    await waitFor(() => expect(state.connections).toBe(1));

    act(() => state.options!.onDenied('join', 'UNAUTHORIZED'));
    await waitFor(() => expect(screen.getByTestId('device-id').textContent).toBe('M4N9'));
    // The connection opens in an effect after the render that shows the new id: wait for it.
    await waitFor(() => expect(state.connections).toBe(2));
    expect(state.closed).toBeGreaterThanOrEqual(1);
  });

  it('after the GM disconnects it, it shows nothing stale, then joins again and reconnects', async () => {
    const join = vi
      .fn()
      .mockResolvedValueOnce(waitingSelf('K7P2'))
      .mockResolvedValueOnce(waitingSelf('M4N9'));
    const { realtime, state } = fakeRealtime();
    render(
      withLocale('en', <JoinView api={fakeApi({ join })} realtime={realtime} navigate={vi.fn()} />),
    );
    await waitFor(() => expect(state.connections).toBe(1));
    act(() => state.options!.onDisconnected());
    expect(screen.getByTestId('device-id').textContent).toBe('····');
    await waitFor(() => expect(state.connections).toBe(2));
    expect(screen.getByTestId('device-id').textContent).toBe('M4N9');
  });
});

describe('the tablet QR token on the join page', () => {
  it('redeems it, removes it from the address bar, and goes to the tablet view', async () => {
    const navigate = vi.fn();
    const onTokenUsed = vi.fn();
    const redeem = vi.fn().mockResolvedValue({
      shortId: 'K7P2',
      status: 'ASSIGNED',
      deviceClass: 'INTERACTIVE',
      view: 'interactive',
    });
    render(
      withLocale(
        'en',
        <JoinView
          api={fakeApi({ redeem })}
          realtime={fakeRealtime().realtime}
          navigate={navigate}
          token="the-token"
          onTokenUsed={onTokenUsed}
        />,
      ),
    );
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/interactive'));
    expect(redeem).toHaveBeenCalledWith('the-token');
    expect(onTokenUsed).toHaveBeenCalledTimes(1);
  });

  it('says so, in words, when the token cannot be used, and still removes it from the address bar', async () => {
    const onTokenUsed = vi.fn();
    const redeem = vi.fn().mockRejectedValue(new ApiError(400, 'JOIN_TOKEN_INVALID'));
    render(
      withLocale(
        'it',
        <JoinView
          api={fakeApi({ redeem })}
          realtime={fakeRealtime().realtime}
          navigate={vi.fn()}
          token="used"
          onTokenUsed={onTokenUsed}
        />,
      ),
    );
    await waitFor(() =>
      expect(screen.getByTestId('join-problem').textContent).toContain(
        'già stato usato o è scaduto',
      ),
    );
    expect(onTokenUsed).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('device-id').textContent).toBe('K7P2');
  });

  it('does nothing with a token on a device that is already set up', async () => {
    const redeem = vi.fn();
    const assigned = {
      shortId: 'K7P2',
      status: 'ASSIGNED',
      deviceClass: 'PLAYER',
      view: 'player',
    } as const;
    const navigate = vi.fn();
    render(
      withLocale(
        'en',
        <JoinView
          api={fakeApi({ join: async () => assigned, redeem })}
          realtime={fakeRealtime().realtime}
          navigate={navigate}
          token="x"
        />,
      ),
    );
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/player'));
    expect(redeem).not.toHaveBeenCalled();
  });
});

describe('the table views', () => {
  it.each([
    ['interactive', 'Scan to join'],
    ['display', 'Scan to join'],
    ['player', 'Player'],
  ] as const)('the %s view is a shell that says what it is waiting for', (view, title) => {
    const { realtime, state } = fakeRealtime();
    render(
      withLocale('en', <TableViewScreen view={view} realtime={realtime} navigate={vi.fn()} />),
    );
    expect(screen.getByRole('heading').textContent).toBe(title);
    expect(state.options!.view).toBe(view);
  });

  it('is translated', () => {
    render(
      withLocale(
        'it',
        <TableViewScreen view="display" realtime={fakeRealtime().realtime} navigate={vi.fn()} />,
      ),
    );
    expect(screen.getByRole('heading').textContent).toBe('Inquadra per entrare');
  });

  it('goes back to /join when the server denies it, disconnects it, or assigns another class', () => {
    const navigate = vi.fn();
    const { realtime, state } = fakeRealtime();
    render(
      withLocale('en', <TableViewScreen view="player" realtime={realtime} navigate={navigate} />),
    );
    act(() => state.options!.onDenied('join', 'DEVICE_NOT_ASSIGNED'));
    act(() => state.options!.onDisconnected());
    act(() => state.options!.onAssigned('display'));
    expect(navigate.mock.calls.map((c) => c[0])).toEqual(['/join', '/join', '/display']);
  });

  it('shows the connection state in words, and hides it when all is well', () => {
    const { realtime, state } = fakeRealtime();
    render(
      withLocale('en', <TableViewScreen view="display" realtime={realtime} navigate={vi.fn()} />),
    );
    expect(screen.getByTestId('connection-status').textContent).toBe('Connecting…');
    act(() => state.options!.onStatus('connected'));
    expect(screen.queryByTestId('connection-status')).toBeNull();
    act(() => state.options!.onStatus('reconnecting'));
    expect(screen.getByTestId('connection-status').textContent).toBe('Reconnecting…');
  });

  it('closes its connection when it leaves the screen', () => {
    const { realtime, state } = fakeRealtime();
    const { unmount } = render(
      withLocale('en', <TableViewScreen view="display" realtime={realtime} navigate={vi.fn()} />),
    );
    unmount();
    expect(state.closed).toBe(1);
  });
});
