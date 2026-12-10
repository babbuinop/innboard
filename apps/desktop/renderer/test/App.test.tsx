// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ApiError } from '@innboard/client';
import { SLOW_ROUND_TRIP_MS, type GmDevicesModule } from '@innboard/contracts';
import { App } from '../src/App.js';
import { DevicesPanel } from '../src/DevicesPanel.js';
import {
  fakeApi,
  fakeGmRealtime,
  fakeMapEngine,
  gmDevice,
  gmDungeon,
  gmMap,
  gmMaps,
  gmModule,
  stubHealth,
  withLocale,
} from './support/testing.js';

beforeEach(() => stubHealth((impl) => vi.stubGlobal('fetch', impl)));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function mount(locale: 'en' | 'it' = 'en', api = fakeApi()) {
  const rt = fakeGmRealtime();
  render(withLocale(locale, <App api={api} realtime={rt.realtime} />));
  return { ...rt, api };
}

const goTo = (page: string) => fireEvent.click(screen.getByTestId(`nav-${page}`));
const startButton = () => screen.getByTestId('session-start') as HTMLButtonElement;
const SESSION = gmModule({
  mode: 'SESSION',
  lan: [{ address: '192.168.1.50', port: 47821, url: 'http://192.168.1.50:47821' }],
});

describe('the session', () => {
  it('starts closed, and says so', async () => {
    const { push } = mount();
    act(() => push(gmModule()));
    goTo('settings');
    await waitFor(() =>
      expect(screen.getByTestId('mode-status').textContent).toBe('Planning (this computer only)'),
    );
    expect(startButton().textContent).toBe('Start session');
    expect(screen.queryByTestId('lan-url')).toBeNull();
  });

  it('starts a session through the API, and goes to it once the server says it is open', async () => {
    const startSession = vi.fn().mockResolvedValue({ mode: 'SESSION', addresses: [] });
    const { push } = mount('en', fakeApi({ startSession }));
    act(() => push(gmModule()));
    await waitFor(() => expect(startButton().disabled).toBe(false));

    fireEvent.click(startButton());
    await waitFor(() => expect(startSession).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('lan-url')).toBeNull();

    act(() => push(SESSION, 2));
    expect(screen.getByTestId('lan-url').textContent).toBe(
      'The table is open at http://192.168.1.50:47821',
    );
    expect(screen.getByTestId('session-end').textContent).toBe('End session');
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    goTo('settings');
    await waitFor(() =>
      expect(screen.getByTestId('mode-status').textContent).toBe('Session (LAN open)'),
    );
  });

  it('ends it from the session, and returns to Planning', async () => {
    const stopSession = vi.fn().mockResolvedValue({ mode: 'PLANNING', addresses: [] });
    const { push } = mount(
      'en',
      fakeApi({ stopSession, genericQr: () => Promise.reject(new Error('x')) }),
    );
    act(() => push(SESSION));
    fireEvent.click(screen.getByTestId('session-back'));
    fireEvent.click(screen.getByTestId('session-end'));
    await waitFor(() => expect(stopSession).toHaveBeenCalledTimes(1));
    act(() => push(gmModule(), 2));
    expect(screen.queryByTestId('lan-url')).toBeNull();
    expect(screen.getByTestId('console-mode').textContent).toBe('Planning');
    expect(startButton()).toBeTruthy();
  });

  it('says why it could not start, in the chosen language, and lets the GM dismiss it', async () => {
    const startSession = vi.fn().mockRejectedValue(new ApiError(503, 'SERVICE_UNAVAILABLE'));
    const { push } = mount('it', fakeApi({ startSession }));
    act(() => push(gmModule()));
    await waitFor(() => expect(startButton().disabled).toBe(false));
    fireEvent.click(startButton());
    await waitFor(() =>
      expect(screen.getByTestId('gm-error').textContent).toContain(
        'Il servizio non è disponibile.',
      ),
    );
    fireEvent.click(within(screen.getByTestId('gm-error')).getByRole('button'));
    expect(screen.queryByTestId('gm-error')).toBeNull();
  });
});

/** Opens the Devices pane of a running session, as the server describes its devices. */
function openDevices(mounted: ReturnType<typeof mount>, module: GmDevicesModule) {
  act(() => mounted.push({ ...module, mode: 'SESSION' }));
  fireEvent.click(screen.getByTestId('session-back'));
  fireEvent.click(screen.getByTestId('dock-devices'));
}

describe('the Devices panel', () => {
  async function openPanel(module = gmModule({ devices: [gmDevice()] }), api = fakeApi()) {
    const mounted = mount('en', api);
    openDevices(mounted, module);
    return mounted;
  }

  it('counts the waiting devices on the dock', () => {
    const mounted = mount();
    openDevices(
      mounted,
      gmModule({
        devices: [
          gmDevice({ id: 'a' }),
          gmDevice({ id: 'b', shortId: 'M4N9' }),
          gmDevice({ id: 'c', status: 'ASSIGNED', deviceClass: 'DISPLAY' }),
        ],
      }),
    );
    expect(screen.getByTestId('waiting-count').textContent).toBe('2');
  });

  it('shows each waiting device with its ID, the hint, and the three classes', async () => {
    await openPanel();
    const row = screen.getByTestId('waiting-device');
    expect(within(row).getByTestId('waiting-id').textContent).toBe('K7P2');
    expect(row.textContent).toContain('iPad · Safari');
    for (const name of ['Tablet', 'TV', 'Phone'])
      expect(within(row).getByRole('button', { name: new RegExp(name) })).toBeTruthy();
  });

  it('assigns a class with one tap, using the shared contract class names', async () => {
    const assign = vi
      .fn()
      .mockResolvedValue(gmDevice({ status: 'ASSIGNED', deviceClass: 'DISPLAY' }));
    await openPanel(undefined, fakeApi({ assign }));
    fireEvent.click(
      within(screen.getByTestId('waiting-device')).getByRole('button', { name: 'Set up as TV' }),
    );
    await waitFor(() => expect(assign).toHaveBeenCalledWith('id-1', 'DISPLAY'));
  });

  it('lists set-up devices with their class and whether they are online, and disconnects one', async () => {
    const revoke = vi.fn().mockResolvedValue(gmDevice());
    await openPanel(
      gmModule({
        devices: [gmDevice({ status: 'ASSIGNED', deviceClass: 'PLAYER', online: true })],
      }),
      fakeApi({ revoke }),
    );
    const row = screen.getByTestId('set-up-device');
    expect(row.textContent).toContain('Phone');
    expect(row.textContent).toContain('Online');
    fireEvent.click(within(row).getByRole('button', { name: 'Disconnect' }));
    await waitFor(() => expect(revoke).toHaveBeenCalledWith('id-1'));
  });

  it('shows the round trip of each online device, and says "Slow link" in words above the threshold', async () => {
    await openPanel(
      gmModule({
        devices: [
          gmDevice({
            id: 'f',
            status: 'ASSIGNED',
            deviceClass: 'PLAYER',
            online: true,
            roundTripMs: 42,
          }),
          gmDevice({
            id: 's',
            shortId: 'M4N9',
            status: 'ASSIGNED',
            deviceClass: 'DISPLAY',
            online: true,
            roundTripMs: SLOW_ROUND_TRIP_MS + 1,
          }),
          gmDevice({ id: 'o', shortId: 'Q2R3', status: 'ASSIGNED', deviceClass: 'PLAYER' }),
        ],
      }),
    );
    const [fast, slow, offline] = screen.getAllByTestId('set-up-device');
    expect(within(fast!).getByTestId('device-round-trip').textContent).toBe('42 ms');
    expect(within(slow!).getByTestId('device-round-trip').textContent).toContain('Slow link');
    expect(within(offline!).queryByTestId('device-round-trip')).toBeNull();
  });

  it('shows a label next to the short ID in both lists, and nothing when there is none', async () => {
    await openPanel(
      gmModule({
        devices: [
          gmDevice({ id: 'w', label: 'Garage iPad' }),
          gmDevice({
            id: 's',
            shortId: 'M4N9',
            status: 'ASSIGNED',
            deviceClass: 'DISPLAY',
            label: 'Living room TV',
          }),
          gmDevice({ id: 'n', shortId: 'Q2R3', status: 'ASSIGNED', deviceClass: 'PLAYER' }),
        ],
      }),
    );
    expect(screen.getByTestId('waiting-device').textContent).toContain('Garage iPad');
    const [tv, plain] = screen.getAllByTestId('set-up-device');
    expect(within(tv!).getByTestId('device-label').textContent).toBe('Living room TV');
    expect(within(plain!).queryByTestId('device-label')).toBeNull();
  });

  it('edits a label and saves it with the device id', async () => {
    const labelDevice = vi.fn().mockResolvedValue(gmDevice());
    await openPanel(
      gmModule({ devices: [gmDevice({ status: 'ASSIGNED', deviceClass: 'DISPLAY' })] }),
      fakeApi({ labelDevice }),
    );
    const row = screen.getByTestId('set-up-device');
    fireEvent.change(within(row).getByLabelText('Label'), { target: { value: '  Kitchen TV ' } });
    fireEvent.click(within(row).getByRole('button', { name: 'Save label' }));
    await waitFor(() => expect(labelDevice).toHaveBeenCalledWith('id-1', 'Kitchen TV'));
  });

  it('clears a label with the Clear button, and an emptied field saves null', async () => {
    const labelDevice = vi.fn().mockResolvedValue(gmDevice());
    await openPanel(
      gmModule({
        devices: [gmDevice({ status: 'ASSIGNED', deviceClass: 'DISPLAY', label: 'Old' })],
      }),
      fakeApi({ labelDevice }),
    );
    const row = screen.getByTestId('set-up-device');
    expect((within(row).getByLabelText('Label') as HTMLInputElement).value).toBe('Old');
    fireEvent.click(within(row).getByRole('button', { name: 'Clear label' }));
    await waitFor(() => expect(labelDevice).toHaveBeenLastCalledWith('id-1', null));
    fireEvent.change(within(row).getByLabelText('Label'), { target: { value: '   ' } });
    fireEvent.click(within(row).getByRole('button', { name: 'Save label' }));
    await waitFor(() => expect(labelDevice).toHaveBeenCalledTimes(2));
    expect(labelDevice).toHaveBeenLastCalledWith('id-1', null);
  });

  it('refuses a label longer than 40 characters before sending it', async () => {
    const labelDevice = vi.fn();
    await openPanel(undefined, fakeApi({ labelDevice }));
    const input = within(screen.getByTestId('waiting-device')).getByLabelText(
      'Label',
    ) as HTMLInputElement;
    expect(input.maxLength).toBe(40);
  });

  it('disables the button of the class a device already has', async () => {
    await openPanel(
      gmModule({ devices: [gmDevice({ status: 'ASSIGNED', deviceClass: 'INTERACTIVE' })] }),
    );
    const row = screen.getByTestId('set-up-device');
    expect(
      (within(row).getByRole('button', { name: 'Set up as Tablet' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (within(row).getByRole('button', { name: 'Set up as TV' }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('explains the empty states', async () => {
    await openPanel(gmModule());
    expect(screen.getByTestId('waiting-empty').textContent).toContain('No device is waiting');
    expect(screen.getByTestId('setup-empty').textContent).toContain(
      'No device has been set up yet',
    );
  });

  it('gives every action a touch target of at least 44 px', async () => {
    await openPanel(
      gmModule({
        devices: [
          gmDevice(),
          gmDevice({ id: 'b', shortId: 'M4N9', status: 'ASSIGNED', deviceClass: 'DISPLAY' }),
        ],
      }),
    );
    const panel = within(screen.getByTestId('pane-devices'));
    for (const button of panel.getAllByRole('button')) {
      expect(button.className, button.textContent ?? '').toMatch(/min-h-11|size-11/);
    }
  });
});

describe('the QR codes', () => {
  const sessionModule = gmModule({
    mode: 'SESSION',
    lan: [{ address: '192.168.1.50', port: 47821, url: 'http://192.168.1.50:47821' }],
  });
  const qr = { url: 'http://x/y', qr: { size: 21, path: 'M0 0h1v1h-1z' } };

  async function openQr(api: ReturnType<typeof fakeApi>) {
    const mounted = mount('en', api);
    openDevices(mounted, sessionModule);
    return mounted;
  }

  it('asks to start the session first when it is closed, and shows no code', () => {
    render(
      withLocale(
        'en',
        <DevicesPanel
          devices={gmModule()}
          api={fakeApi()}
          busy={false}
          onAssign={() => undefined}
          onLabel={() => undefined}
          onRevoke={() => undefined}
          onError={() => undefined}
        />,
      ),
    );
    expect(screen.getByTestId('qr-needs-session')).toBeTruthy();
    expect(document.querySelector('svg[role="img"]')).toBeNull();
  });

  it('shows the join code by itself, but keeps the two secret codes hidden until asked', async () => {
    const gmQr = vi.fn().mockResolvedValue(qr);
    const tabletQr = vi.fn();
    await openQr(fakeApi({ genericQr: async () => qr, gmQr, tabletQr }));
    await waitFor(() => expect(document.querySelectorAll('svg[role="img"]')).toHaveLength(1));
    expect(gmQr).not.toHaveBeenCalled();
    expect(tabletQr).not.toHaveBeenCalled();
  });

  it('reveals the GM-screen code on request, and hides it again', async () => {
    const gmQr = vi.fn().mockResolvedValue(qr);
    await openQr(fakeApi({ genericQr: async () => qr, gmQr }));
    fireEvent.click(await screen.findByRole('button', { name: 'Show' }));
    await waitFor(() => expect(document.querySelectorAll('svg[role="img"]')).toHaveLength(2));
    fireEvent.click(screen.getByRole('button', { name: 'Hide' }));
    await waitFor(() => expect(document.querySelectorAll('svg[role="img"]')).toHaveLength(1));
  });

  it('makes a tablet code with a countdown, then says it expired and removes it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const intervals = vi.spyOn(globalThis, 'setInterval');
    const expiresAt = new Date(Date.now() + 299_000).toISOString();
    await openQr(
      fakeApi({ genericQr: async () => qr, tabletQr: async () => ({ ...qr, expiresAt }) }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'New tablet QR' }));
    await waitFor(() =>
      expect(screen.getByTestId('tablet-countdown').textContent).toMatch(/Expires in 4:5\d/),
    );

    // The countdown is on screen before the effect that starts its ticker has run: advance only once it ticks.
    await waitFor(() => expect(intervals).toHaveBeenCalledWith(expect.any(Function), 1000));

    await act(async () => {
      vi.advanceTimersByTime(300_000);
    });
    await waitFor(() => expect(screen.getByTestId('tablet-expired')).toBeTruthy());
    expect(screen.queryByTestId('tablet-countdown')).toBeNull();
  });

  it('labels every code for screen readers, in the chosen language', async () => {
    await openQr(fakeApi({ genericQr: async () => qr }));
    await waitFor(() =>
      expect(screen.getByRole('img', { name: 'QR code: Join page' })).toBeTruthy(),
    );
  });
});

describe('the Curtain', () => {
  it('covers the console from the Cover button of Session mode, and uncovers it with a click', () => {
    const { push } = mount();
    act(() => push(SESSION));
    fireEvent.click(screen.getByTestId('session-back'));
    expect(screen.queryByTestId('curtain')).toBeNull();
    fireEvent.click(screen.getByTestId('curtain-button'));
    expect(screen.getByTestId('curtain')).toBeTruthy();
    fireEvent.click(screen.getByTestId('curtain'));
    expect(screen.queryByTestId('curtain')).toBeNull();
  });

  it('covers it when Esc is pressed twice, and not for a single press', () => {
    mount();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('curtain')).toBeNull();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByTestId('curtain')).toBeTruthy();
  });

  it('is announced in the chosen language', () => {
    mount('it');
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByTestId('curtain').getAttribute('aria-label')).toBe(
      'La console è coperta. Clicca per scoprirla.',
    );
  });
});

describe('the language', () => {
  it('switches the whole console without a restart', async () => {
    const { push } = mount('en');
    act(() => push(gmModule()));
    await waitFor(() => expect(startButton().textContent).toBe('Start session'));
    goTo('settings');
    fireEvent.click(screen.getByRole('button', { name: 'Italiano' }));
    await waitFor(() => expect(startButton().textContent).toBe('Avvia la sessione'));
    expect(screen.getByRole('heading', { level: 1, name: 'Impostazioni' })).toBeTruthy();
    expect(document.documentElement.lang).toBe('it');
  });
});

describe('the theme', () => {
  it('switches to light from Settings at once, and the chosen button says so', async () => {
    const { push } = mount('en');
    act(() => push(gmModule()));
    goTo('settings');
    fireEvent.click(screen.getByRole('button', { name: 'Light' }));
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(screen.getByTestId('theme-light').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Dark' }));
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(screen.getByTestId('theme-dark').getAttribute('aria-pressed')).toBe('true');
  });
});

describe('the realtime connection', () => {
  it('connects as the GM view and closes with the console', () => {
    const rt = fakeGmRealtime();
    const { unmount } = render(withLocale('en', <App api={fakeApi()} realtime={rt.realtime} />));
    expect(rt.state.options!.view).toBe('gm');
    unmount();
    expect(rt.state.closed).toBe(1);
  });

  it('ignores a snapshot slice that does not match the contract instead of crashing', () => {
    const rt = fakeGmRealtime();
    render(withLocale('en', <App api={fakeApi()} realtime={rt.realtime} />));
    expect(() =>
      act(() =>
        rt.state.options!.onSnapshot({
          revision: 1,
          view: 'gm',
          modules: { devices: { shortId: 'X' } },
        }),
      ),
    ).not.toThrow();
    expect(startButton().disabled).toBe(true);
  });
});

describe('the maps screen', () => {
  function mountWithMaps(api = fakeApi(), locale: 'en' | 'it' = 'en') {
    const rt = fakeGmRealtime();
    const engine = fakeMapEngine();
    render(
      withLocale(locale, <App api={api} realtime={rt.realtime} createMapView={engine.create} />),
    );
    return { ...rt, engine };
  }

  it('opens from the rail, shows the maps that arrived live, and is left through it', async () => {
    const { pushMaps } = mountWithMaps();
    act(() => pushMaps(gmMaps({ activeMapId: 'm-1' })));
    goTo('maps');

    expect(screen.getByRole('heading', { name: 'Maps' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Lich crypt' })).toBeTruthy();
    expect(screen.getByText('On the table')).toBeTruthy();

    goTo('campaign');
    expect(screen.getByRole('heading', { name: 'The Forgotten Keep' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Maps' })).toBeNull();
  });

  it('follows the table while it is open: a map put on the table by another window shows up', async () => {
    const { pushMaps } = mountWithMaps();
    act(() => pushMaps(gmMaps({ activeMapId: null }), 1));
    goTo('maps');
    expect(screen.queryByText('On the table')).toBeNull();
    act(() => pushMaps(gmMaps({ activeMapId: 'm-1' }), 2));
    expect(screen.getByText('On the table')).toBeTruthy();
  });

  it("explains why the server refused, in the GM's language, on the maps screen itself", async () => {
    const deleteMap = vi
      .fn()
      .mockRejectedValue(new ApiError(409, 'CONFLICT', [{ code: 'IS_ACTIVE' }]));
    const { pushMaps } = mountWithMaps(fakeApi({ deleteMap }), 'it');
    act(() => pushMaps(gmMaps({ activeMapId: 'm-1', dungeons: [gmDungeon({ maps: [gmMap()] })] })));
    goTo('maps');
    fireEvent.click(screen.getByRole('button', { name: 'Vault of the lich' }));
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Mappa' }));
    fireEvent.click(screen.getByRole('button', { name: 'Elimina' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sì, elimina' }));
    const banner = await screen.findByTestId('gm-error');
    expect(banner.textContent).toContain(
      "Questa mappa è sul tavolo. Mostra prima un'altra mappa (o nessuna).",
    );
  });

  it('adds the reason of a refused calibration to the banner', async () => {
    const patchMap = vi
      .fn()
      .mockRejectedValue(
        new ApiError(422, 'BUSINESS_RULE_VIOLATION', [
          { field: 'grid', code: 'GRID_RANGE', params: { columns: 250, rows: 37, max: 200 } },
        ]),
      );
    const { pushMaps } = mountWithMaps(fakeApi({ patchMap }));
    act(() => pushMaps(gmMaps()));
    goTo('maps');
    fireEvent.click(screen.getByRole('button', { name: 'Vault of the lich' }));
    fireEvent.mouseDown(screen.getByRole('tab', { name: /^Grid/ }));
    fireEvent.change(screen.getByLabelText('Square size (pixels)'), { target: { value: '70' } });
    fireEvent.change(screen.getByLabelText('Starts from the left (pixels)'), {
      target: { value: '5' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Apply the grid' }));
    const banner = await screen.findByTestId('gm-error');
    expect(banner.textContent).toContain('That would make 250 × 37 squares');
  });

  it('keeps the curtain available while maps are open', () => {
    const { pushMaps } = mountWithMaps();
    act(() => pushMaps(gmMaps()));
    goTo('maps');
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByTestId('curtain')).toBeTruthy();
  });
});
