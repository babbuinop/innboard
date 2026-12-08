// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type * as Client from '@innboard/client';

// The console's own default connection (no `realtime` prop), with the real `connect` replaced by a counter.
const connectSpy = vi.hoisted(() => vi.fn());
vi.mock('@innboard/client', async (importOriginal) => ({
  ...(await importOriginal<typeof Client>()),
  connect: connectSpy,
}));

import { App } from '../src/App.js';
import { fakeApi, stubHealth, withLocale } from './support/testing.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  connectSpy.mockReset();
});

describe('the console with its default realtime connection', () => {
  it('opens ONE connection and keeps it across re-renders (a new default object every render reconnected forever)', async () => {
    connectSpy.mockReturnValue({ retryNow() {}, close() {} });
    stubHealth((impl) => vi.stubGlobal('fetch', impl));
    render(withLocale('en', <App api={fakeApi()} />));
    fireEvent.click(screen.getByTestId('nav-settings'));
    await waitFor(() => expect(screen.getByTestId('status').dataset.state).toBe('ready'));

    // Force several more renders: language changes, covering the screen.
    fireEvent.click(screen.getByRole('button', { name: 'Italiano' }));
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.click(screen.getByTestId('curtain'));
    await waitFor(() => expect(document.documentElement.lang).toBe('it'));

    expect(connectSpy).toHaveBeenCalledTimes(1);
    expect(connectSpy.mock.calls[0]![0]).toMatchObject({ view: 'gm' });
  });
});
