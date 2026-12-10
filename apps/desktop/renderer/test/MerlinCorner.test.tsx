// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App.js';
import {
  fakeApi,
  fakeGmRealtime,
  gmModule,
  OPEN_CAMPAIGN,
  stubHealth,
  withLocale,
} from './support/testing.js';

/* Merlin's corner hat and his card (E20-US06, docs/specs/1.0-lamplight-tour.md). */

beforeEach(() => stubHealth((impl) => vi.stubGlobal('fetch', impl)));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function mount(locale: 'en' | 'it' = 'en', api = fakeApi()) {
  const rt = fakeGmRealtime();
  render(withLocale(locale, <App api={api} realtime={rt.realtime} />));
  return { ...rt, api };
}

const hat = () => screen.getByRole('button', { name: 'Merlin' });
// The pages this fake API can draw; the hat sits in the frame, outside every page.
const PAGES = ['library', 'campaign', 'maps', 'charactersTokens', 'handouts', 'settings'];

describe("Merlin's hat", () => {
  it('is on every Planning page and in Session mode, as a button named Merlin', async () => {
    const { pushCampaign } = mount();
    act(() => pushCampaign(OPEN_CAMPAIGN));
    for (const page of PAGES) {
      fireEvent.click(screen.getByTestId(`nav-${page}`));
      expect(hat(), `the hat on ${page}`).toBeTruthy();
    }
    act(() => pushCampaign(OPEN_CAMPAIGN, 2, gmModule({ mode: 'SESSION' })));
    fireEvent.click(screen.getByTestId('nav-session'));
    await waitFor(() => expect(screen.getByTestId('session-mode')).toBeTruthy());
    expect(hat(), 'the hat in Session mode').toBeTruthy();
  });

  it('is there with no campaign open too', () => {
    const { pushCampaign } = mount();
    act(() => pushCampaign(null));
    expect(hat()).toBeTruthy();
  });

  it('opens a card with Merlin’s line, closed by Escape, its close button and a tap outside', async () => {
    const { pushCampaign } = mount();
    act(() => pushCampaign(OPEN_CAMPAIGN));
    const card = () => screen.queryByTestId('merlin-card');

    fireEvent.click(hat());
    expect(card()?.textContent).toContain('From the next release');
    fireEvent.keyDown(card()!, { key: 'Escape' });
    await waitFor(() => expect(card()).toBeNull());

    fireEvent.click(hat());
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(card()).toBeNull());

    fireEvent.click(hat());
    expect(card()).toBeTruthy();
    // Radix listens for a tap outside from the next tick after opening, and acts on the click that ends it.
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    const outside = screen.getByTestId('console-topbar');
    fireEvent.pointerDown(outside);
    fireEvent.click(outside);
    await waitFor(() => expect(card()).toBeNull());
  });

  it('speaks Italian on an Italian console', () => {
    const { pushCampaign } = mount('it');
    act(() => pushCampaign(OPEN_CAMPAIGN));
    fireEvent.click(hat());
    expect(screen.getByTestId('merlin-card').textContent).toContain('Dalla prossima versione');
  });

  it('Replay the tour makes the next demo copy, in the console’s language, and closes the card', async () => {
    const tryDemo = vi.fn().mockResolvedValue('demo-2');
    const { pushCampaign } = mount('it', fakeApi({ demoTried: async () => true, tryDemo }));
    act(() => pushCampaign(OPEN_CAMPAIGN));
    fireEvent.click(hat());
    fireEvent.click(await screen.findByRole('button', { name: 'Rivedi il tour' }));
    await waitFor(() => expect(tryDemo).toHaveBeenCalledWith('it'));
    await waitFor(() => expect(screen.queryByTestId('merlin-card')).toBeNull());
  });

  it('hides Replay where the console cannot make a demo copy (over the LAN)', async () => {
    const demoTried = vi.fn().mockRejectedValue(new Error('refused'));
    const { pushCampaign } = mount('en', fakeApi({ demoTried }));
    act(() => pushCampaign(OPEN_CAMPAIGN));
    expect(demoTried, 'asked only when the card opens').not.toHaveBeenCalled();
    fireEvent.click(hat());
    await waitFor(() => expect(demoTried).toHaveBeenCalled());
    expect(screen.getByTestId('merlin-card')).toBeTruthy();
    expect(screen.queryByTestId('merlin-replay')).toBeNull();
  });

  it('cannot replay during a session, which keeps its campaign', async () => {
    const { pushCampaign } = mount();
    act(() => pushCampaign(OPEN_CAMPAIGN, 1, gmModule({ mode: 'SESSION' })));
    fireEvent.click(hat());
    expect(((await screen.findByTestId('merlin-replay')) as HTMLButtonElement).disabled).toBe(true);
  });
});
