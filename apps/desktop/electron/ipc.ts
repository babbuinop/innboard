/** The explicit IPC channels between the renderer and the main process. Nothing else is exposed. */
export const IPC = {
  getInfo: 'app:get-info',
  pickFolder: 'app:pick-folder',
  loadPaneLayout: 'app:load-pane-layout',
  savePaneLayout: 'app:save-pane-layout',
  openTvWindow: 'app:open-tv-window',
  updateState: 'app:update-state',
  updateChanged: 'app:update-changed',
  setUpdateCheck: 'app:set-update-check',
  restartToUpdate: 'app:restart-to-update',
  openDownloadPage: 'app:open-download-page',
} as const;

export interface UpdateState {
  /** The GM's "Check for updates" setting. */
  enabled: boolean;
  /** `ready`: downloaded, installs on quit. `available`: to be downloaded by hand (macOS). */
  found: 'ready' | 'available' | null;
}

/** What the console hands the main process to open the TV window (ADR-033). The code is single use and never in a URL. */
export interface OpenTvWindowRequest {
  code: string;
  label: string | null;
}

export interface AppInfo {
  version: string;
  platform: string;
  mode: 'PLANNING' | 'SESSION';
}
