// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { UpdateBanner, UpdateSetting } from '../src/Updates.js';
import { withLocale } from './support/testing.js';

afterEach(() => {
  cleanup();
  delete window.innBoard;
});

function bridge(found: 'ready' | 'available') {
  const updates = {
    state: () => Promise.resolve({ enabled: true, found }),
    onChange: () => () => {},
    setEnabled: vi.fn(() => Promise.resolve()),
    restart: vi.fn(() => Promise.resolve()),
    openDownloadPage: vi.fn(() => Promise.resolve()),
  };
  window.innBoard = { updates } as unknown as NonNullable<Window['innBoard']>;
  return updates;
}

describe('the update banner', () => {
  it('offers Restart now only when no session runs', async () => {
    const updates = bridge('ready');
    const view = render(withLocale('en', <UpdateBanner sessionLive />));
    await screen.findByTestId('update-banner');
    expect(screen.queryByRole('button', { name: 'Restart now' })).toBeNull();
    view.rerender(withLocale('en', <UpdateBanner sessionLive={false} />));
    fireEvent.click(screen.getByRole('button', { name: 'Restart now' }));
    expect(updates.restart).toHaveBeenCalled();
  });

  it('links to the download page when the app cannot install by itself', async () => {
    const updates = bridge('available');
    render(withLocale('it', <UpdateBanner sessionLive={false} />));
    fireEvent.click(await screen.findByRole('button', { name: 'Scarica' }));
    expect(updates.openDownloadPage).toHaveBeenCalled();
  });

  it('lets the GM turn the check off', async () => {
    const updates = bridge('ready');
    render(withLocale('en', <UpdateSetting />));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Check for updates' }));
    expect(updates.setEnabled).toHaveBeenCalledWith(false);
  });
});
