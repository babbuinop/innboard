import { useCallback, useEffect, useRef, useState } from 'react';
import {
  defaultPaneLayout,
  parseStoredLayout,
  serializeLayout,
  type PaneLayout,
  type WindowSize,
} from './pane-layout.js';

const readWindow = (): WindowSize => ({ width: window.innerWidth, height: window.innerHeight });

/** Where the layout is kept between evenings: the application's own file, through the preload bridge (§9.4.1). */
export interface PaneStore {
  load(): Promise<string | null>;
  save(text: string): Promise<void>;
}

/** The bridge's store, or `null` in a plain browser, where nothing is kept. */
export function bridgePaneStore(): PaneStore | null {
  return (typeof window === 'undefined' ? undefined : window.innBoard?.paneLayout) ?? null;
}

/** A drag changes the layout on every move: it is written once the GM stops for this long. */
const SAVE_AFTER_MS = 250;

export interface PaneLayoutState {
  layout: PaneLayout;
  view: WindowSize;
  change(next: (layout: PaneLayout) => PaneLayout): void;
}

/**
 * The session's panes: kept for as long as the console runs, so that they are where the GM left them after a visit to
 * Planning, and kept in `store` between evenings. Until the GM touches one, they are where the last evening left them,
 * or, if nothing was kept or it cannot be read, where this window's size puts them. A failing store is not an error.
 */
export function usePaneLayout(store: PaneStore | null): PaneLayoutState {
  const [view, setView] = useState(readWindow);
  const [kept, setKept] = useState<PaneLayout | null>(null);
  /** What the store holds as far as this page knows, and what is waiting to be written. */
  const written = useRef<string | null>(null);
  const pending = useRef<string | null>(null);

  useEffect(() => {
    const onResize = () => setView(readWindow());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!store) return;
    let current = true;
    store
      .load()
      .then((text) => {
        const earlier = parseStoredLayout(text);
        if (!current || !earlier) return;
        written.current = serializeLayout(earlier);
        // What the GM has already done this evening wins over what was kept.
        setKept((now) => now ?? earlier);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [store]);

  const flush = useCallback(() => {
    const text = pending.current;
    if (text === null || !store) return;
    pending.current = null;
    written.current = text;
    store.save(text).catch(() => undefined);
  }, [store]);

  useEffect(() => {
    if (!kept || !store) return;
    const text = serializeLayout(kept);
    // Back to what the store holds: nothing is waiting any more.
    pending.current = text === written.current ? null : text;
    if (pending.current === null) return;
    const timer = setTimeout(flush, SAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [kept, store, flush]);

  // Closing the window or leaving the console writes what is waiting at once.
  useEffect(() => {
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [flush]);

  return {
    layout: kept ?? defaultPaneLayout(view),
    view,
    change: (next) =>
      setKept((current) => {
        const before = current ?? defaultPaneLayout(view);
        const after = next(before);
        // Nothing moved: the panes stay free to follow the window.
        return after === before ? current : after;
      }),
  };
}
