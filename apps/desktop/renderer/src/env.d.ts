/// <reference types="vite/client" />
import type { AppInfo, OpenTvWindowRequest, UpdateState } from '../../electron/ipc.js';

declare global {
  interface Window {
    /** The restricted API exposed by the preload script. Absent when the page runs in a plain browser. */
    innBoard?: {
      getInfo(): Promise<AppInfo>;
      pickFolder(): Promise<string | null>;
      paneLayout: {
        load(): Promise<string | null>;
        save(text: string): Promise<void>;
      };
      openTvWindow(request: OpenTvWindowRequest): Promise<'opened' | 'focused'>;
      updates?: {
        state(): Promise<UpdateState>;
        onChange(listener: () => void): () => void;
        setEnabled(enabled: boolean): Promise<void>;
        restart(): Promise<void>;
        openDownloadPage(): Promise<void>;
      };
    };
  }
}
