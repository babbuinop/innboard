import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Updates, updateAction, type Updater } from '../../electron/updates.js';

describe('updateAction', () => {
  it.each([
    ['win32', false, true, 'restart'],
    ['win32', true, true, 'on-quit'],
    ['linux', false, true, 'restart'],
    ['linux', true, true, 'on-quit'],
    ['darwin', false, true, 'link'],
    ['darwin', true, true, 'link'],
    ['win32', false, false, 'none'],
    ['linux', true, false, 'none'],
    ['darwin', false, false, 'none'],
  ] as const)('%s, session running %s, setting %s: %s', (platform, running, enabled, action) => {
    expect(updateAction(platform, running, enabled)).toBe(action);
  });
});

describe('Updates', () => {
  let folder: string;
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'updates-'));
  });
  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  function fake() {
    const heard: Record<string, () => void> = {};
    const updater = {
      allowPrerelease: true,
      autoDownload: true,
      autoInstallOnAppQuit: true,
      logger: console as unknown,
      on: vi.fn((event: string, listener: () => void) => {
        heard[event] = listener;
      }),
      checkForUpdates: vi.fn((): Promise<unknown> => Promise.resolve(null)),
      quitAndInstall: vi.fn(),
    } satisfies Updater;
    return { updater, heard };
  }
  const make = (platform: string, updater: Updater, changed = () => {}) =>
    new Updates(updater, platform, join(folder, 'update-check'), changed);

  it('checks once at start, by default, never on a prerelease channel', () => {
    const { updater } = fake();
    const updates = make('win32', updater);
    updates.check();
    updates.check();
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
    expect(updater.allowPrerelease).toBe(false);
    expect(updater.autoDownload).toBe(true);
    expect(updates.state()).toEqual({ enabled: true, found: null });
  });

  it('makes no request with the setting off, which is kept for the next start', () => {
    make('win32', fake().updater).setEnabled(false);
    const { updater } = fake();
    const updates = make('win32', updater);
    updates.check();
    expect(updater.checkForUpdates).not.toHaveBeenCalled();
    updates.beforeQuit();
    expect(updater.autoInstallOnAppQuit).toBe(false);
    expect(updates.state().enabled).toBe(false);
  });

  it('on Windows and Linux offers a restart once downloaded, never during a session', () => {
    const { updater, heard } = fake();
    const changed = vi.fn();
    const updates = make('linux', updater, changed);
    expect(updates.mayRestart(false)).toBe(false);
    heard['update-downloaded']!();
    expect(updates.state().found).toBe('ready');
    expect(changed).toHaveBeenCalled();
    expect(updates.mayRestart(false)).toBe(true);
    expect(updates.mayRestart(true)).toBe(false);
  });

  it('on macOS downloads nothing and reports an update as available', () => {
    const { updater, heard } = fake();
    const updates = make('darwin', updater);
    expect(updater.autoDownload).toBe(false);
    expect(updater.autoInstallOnAppQuit).toBe(false);
    heard['update-available']!();
    expect(updates.state().found).toBe('available');
  });

  it('tells the page when the setting changes, and installs on quit by what it says then', () => {
    const { updater } = fake();
    const changed = vi.fn();
    const updates = make('win32', updater, changed);
    updates.setEnabled(false);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(updater.autoInstallOnAppQuit).toBe(true);
    updates.setEnabled(true);
    updates.beforeQuit();
    expect(updater.autoInstallOnAppQuit).toBe(true);
  });

  it('keeps a network failure silent', async () => {
    const { updater, heard } = fake();
    updater.checkForUpdates.mockRejectedValue(new Error('offline'));
    make('win32', updater).check();
    await Promise.resolve();
    expect(heard['error']).toBeDefined();
    expect(updater.logger).toBeNull();
  });
});
