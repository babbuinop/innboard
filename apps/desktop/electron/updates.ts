import { readLayoutFile, writeLayoutFile } from './layout-file.js';
import type { UpdateState } from './ipc.js';

/** What an update may do here (ADR-040): nothing, a link (macOS, unsigned), a restart offer, or wait for the quit. */
export function updateAction(
  platform: string,
  sessionRunning: boolean,
  enabled: boolean,
): 'none' | 'link' | 'restart' | 'on-quit' {
  if (!enabled) return 'none';
  if (platform === 'darwin') return 'link';
  return sessionRunning ? 'on-quit' : 'restart';
}

/** The part of electron-updater's `autoUpdater` used here. */
export interface Updater {
  allowPrerelease: boolean;
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  logger: unknown;
  on(event: 'update-available' | 'update-downloaded' | 'error', listener: () => void): unknown;
  checkForUpdates(): Promise<unknown>;
  quitAndInstall(): void;
}

/** The one check per start, and the GM's "Check for updates" setting, kept in the application's folder. */
export class Updates {
  private enabled: boolean;
  private found: UpdateState['found'] = null;
  private checked = false;
  private readonly changed: () => void;

  constructor(
    private readonly updater: Updater,
    private readonly platform: string,
    private readonly settingFile: string,
    changed: () => void,
  ) {
    this.enabled = readLayoutFile(settingFile) !== 'off';
    const mac = platform === 'darwin';
    // The updater turns this on for a -beta.n version, and then reads the release tags as versions: `public-v…` is not one.
    updater.allowPrerelease = false;
    updater.logger = null;
    updater.autoDownload = !mac;
    // Left on while running: electron-updater registers its install-on-quit only when this is on as a download ends.
    updater.autoInstallOnAppQuit = !mac;
    this.changed = changed;
    const report = (found: UpdateState['found']) => {
      this.found = found;
      changed();
    };
    if (mac) updater.on('update-available', () => report('available'));
    else updater.on('update-downloaded', () => report('ready'));
    // A network failure is silent; without a listener the event would crash the app.
    updater.on('error', () => undefined);
  }

  state(): UpdateState {
    return { enabled: this.enabled, found: this.enabled ? this.found : null };
  }

  check(): void {
    if (this.checked || updateAction(this.platform, false, this.enabled) === 'none') return;
    this.checked = true;
    // The download is its own promise: a network lost half-way is as silent as one missing.
    void this.updater
      .checkForUpdates()
      .then((result) => (result as { downloadPromise?: Promise<unknown> } | null)?.downloadPromise)
      .catch(() => undefined);
  }

  setEnabled(enabled: boolean): void {
    writeLayoutFile(this.settingFile, enabled ? 'on' : 'off');
    this.enabled = enabled;
    this.changed();
  }

  /** Called as the app quits: the setting as it is now decides whether a downloaded update is installed. */
  beforeQuit(): void {
    this.updater.autoInstallOnAppQuit = this.enabled && this.platform !== 'darwin';
  }

  mayRestart(sessionRunning: boolean): boolean {
    return (
      this.found === 'ready' &&
      updateAction(this.platform, sessionRunning, this.enabled) === 'restart'
    );
  }

  restart(): void {
    this.updater.quitAndInstall();
  }
}
