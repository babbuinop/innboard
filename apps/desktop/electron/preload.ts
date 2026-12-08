import { contextBridge, ipcRenderer } from 'electron';
import { IPC, type AppInfo, type OpenTvWindowRequest, type UpdateState } from './ipc.js';

/**
 * The restricted API the page can use (ARCHITECTURE §9). The renderer has no Node.js access: it can
 * only call these functions, and the main process validates who is asking.
 */
const api = {
  getInfo: (): Promise<AppInfo> => ipcRenderer.invoke(IPC.getInfo),
  /** The system's folder picker (Add from folder, Locate…): the chosen folder's path, or `null` if cancelled. */
  pickFolder: (): Promise<string | null> => ipcRenderer.invoke(IPC.pickFolder),
  /** The GM's pane layout, kept by the application between evenings (DESIGN_SYSTEM §9.4.1): opaque text to the bridge. */
  paneLayout: {
    load: (): Promise<string | null> => ipcRenderer.invoke(IPC.loadPaneLayout),
    save: (text: string): Promise<void> => ipcRenderer.invoke(IPC.savePaneLayout, text),
  },
  /** Open TV window (ADR-033): opens the window on this computer, or brings the open one to the front. */
  openTvWindow: (request: OpenTvWindowRequest): Promise<'opened' | 'focused'> =>
    ipcRenderer.invoke(IPC.openTvWindow, request),
  /** Updates (ADR-040). The page chooses no address and no file: the main process owns both. */
  updates: {
    state: (): Promise<UpdateState> => ipcRenderer.invoke(IPC.updateState),
    onChange: (listener: () => void): (() => void) => {
      const heard = () => listener();
      ipcRenderer.on(IPC.updateChanged, heard);
      return () => void ipcRenderer.removeListener(IPC.updateChanged, heard);
    },
    setEnabled: (enabled: boolean): Promise<void> =>
      ipcRenderer.invoke(IPC.setUpdateCheck, enabled),
    restart: (): Promise<void> => ipcRenderer.invoke(IPC.restartToUpdate),
    openDownloadPage: (): Promise<void> => ipcRenderer.invoke(IPC.openDownloadPage),
  },
};

contextBridge.exposeInMainWorld('innBoard', api);

export type InnBoardApi = typeof api;
