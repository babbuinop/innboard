import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Updates, updateAction, type Updater } from '../../electron/updates.js';

describe('updateAction', () => {
  it.each<[string, boolean, boolean, string, boolean?]>([
    ['win32', false, true, 'restart'],
    ['win32', true, true, 'on-quit'],
    ['linux', false, true, 'restart'],
    ['linux', true, true, 'on-quit'],
    ['darwin', false, true, 'restart'],
    ['darwin', true, true, 'on-quit'],
    ['darwin', false, true, 'link', false],
    ['darwin', true, true, 'link', false],
    ['win32', false, false, 'none'],
    ['linux', true, false, 'none'],
    ['darwin', false, false, 'none'],
    ['darwin', false, false, 'none', false],
  ])(
    '%s, session running %s, setting %s, replaceable %s: %s',
    (platform, running, enabled, action, replaceable = true) => {
      expect(updateAction(platform, running, enabled, replaceable)).toBe(action);
    },
  );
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

  describe('macOS replacing its own bundle', () => {
    function installer(downloads: Promise<boolean>) {
      return { download: vi.fn(() => downloads), installOnQuit: vi.fn(), restart: vi.fn() };
    }
    const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

    it('downloads at start, offers a restart, installs on quit and restarts through the installer', async () => {
      const { updater } = fake();
      const mac = installer(Promise.resolve(true));
      const changed = vi.fn();
      const updates = new Updates(updater, 'darwin', join(folder, 'update-check'), changed, mac);
      updates.check();
      updates.check();
      await flush();
      expect(mac.download).toHaveBeenCalledTimes(1);
      expect(updater.checkForUpdates).not.toHaveBeenCalled();
      expect(updates.state().found).toBe('ready');
      expect(updates.mayRestart(false)).toBe(true);
      expect(updates.mayRestart(true)).toBe(false);
      updates.beforeQuit();
      expect(mac.installOnQuit).not.toHaveBeenCalled();
      updates.willQuit();
      expect(mac.installOnQuit).toHaveBeenCalledTimes(1);
      updates.restart();
      expect(mac.restart).toHaveBeenCalledTimes(1);
      expect(updater.quitAndInstall).not.toHaveBeenCalled();
    });

    it('stays silent and installs nothing when the download fails or finds nothing', async () => {
      for (const downloads of [Promise.reject(new Error('offline')), Promise.resolve(false)]) {
        const mac = installer(downloads);
        const updates = new Updates(
          fake().updater,
          'darwin',
          join(folder, 'update-check'),
          () => {},
          mac,
        );
        updates.check();
        await flush();
        updates.willQuit();
        expect(updates.state().found).toBeNull();
        expect(mac.installOnQuit).not.toHaveBeenCalled();
      }
    });

    it('makes no request and installs nothing with the setting off', async () => {
      make('darwin', fake().updater).setEnabled(false);
      const mac = installer(Promise.resolve(true));
      const updates = new Updates(
        fake().updater,
        'darwin',
        join(folder, 'update-check'),
        () => {},
        mac,
      );
      updates.check();
      updates.willQuit();
      expect(mac.download).not.toHaveBeenCalled();
      expect(mac.installOnQuit).not.toHaveBeenCalled();
    });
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
