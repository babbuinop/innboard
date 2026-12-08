/**
 * Where Session mode's floating panes are (DESIGN_SYSTEM §9.4.1): which are open, which is in front, and each one's
 * position and size in screen pixels. Plain data and pure rules, so that it can be kept and checked.
 */

export const PANE_IDS = ['table', 'tokens', 'handouts', 'devices', 'script', 'note', 'sessionNotes'] as const;
export type PaneId = (typeof PANE_IDS)[number];

export interface WindowSize {
  width: number;
  height: number;
}

/** `height` is absent until the pane is given one: it is then as tall as what it holds, within the space. */
export interface PaneRect {
  x: number;
  y: number;
  width: number;
  height?: number;
}

export interface PaneLayout {
  open: readonly PaneId[];
  /** Every pane, the one touched last at the end: it is in front. */
  order: readonly PaneId[];
  rects: Readonly<Record<PaneId, PaneRect>>;
}

export const PANE_MIN = { width: 280, height: 160 } as const;

/** The strips no pane enters: the session controls and the menu button above, the dock below. */
export const PANE_MARGINS = { top: 80, bottom: 88 } as const;

/** Within `low` and `high`; `low` wins when there is no room between them. */
const within = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/** The pane as it can be shown in this window: wholly on screen, clear of the controls and of the dock. */
export function fitPane(rect: PaneRect, view: WindowSize): PaneRect {
  const floor = view.height - PANE_MARGINS.bottom;
  const space = Math.max(0, floor - PANE_MARGINS.top);
  const width = Math.min(view.width, Math.max(PANE_MIN.width, rect.width));
  const height =
    rect.height === undefined ? undefined : Math.min(space, Math.max(PANE_MIN.height, rect.height));
  return {
    x: within(rect.x, 0, view.width - width),
    y: within(rect.y, PANE_MARGINS.top, floor - (height ?? Math.min(space, PANE_MIN.height))),
    width,
    ...(height === undefined ? {} : { height }),
  };
}

/** The pane after its corner is dragged by `by`: its position holds, its size stops where the space ends. */
export function resizePane(
  start: Required<PaneRect>,
  by: { x: number; y: number },
  view: WindowSize,
): Required<PaneRect> {
  return {
    x: start.x,
    y: start.y,
    width: within(start.width + by.x, PANE_MIN.width, view.width - start.x),
    height: within(
      start.height + by.y,
      PANE_MIN.height,
      view.height - PANE_MARGINS.bottom - start.y,
    ),
  };
}

export function frontPane(layout: PaneLayout, id: PaneId): PaneLayout {
  if (layout.order.at(-1) === id) return layout;
  return { ...layout, order: [...layout.order.filter((other) => other !== id), id] };
}

/** Shows a pane, in front, or hides it. */
export function togglePane(layout: PaneLayout, id: PaneId): PaneLayout {
  if (layout.open.includes(id))
    return { ...layout, open: layout.open.filter((other) => other !== id) };
  return frontPane({ ...layout, open: [...layout.open, id] }, id);
}

export function placePane(layout: PaneLayout, id: PaneId, rect: PaneRect): PaneLayout {
  return { ...layout, rects: { ...layout.rects, [id]: rect } };
}

/** The first evening: Table above Tokens on the left, Handouts, Devices and the notes panes waiting on the right. */
export function defaultPaneLayout(view: WindowSize): PaneLayout {
  const gap = 8;
  const top = PANE_MARGINS.top;
  const space = Math.max(0, view.height - PANE_MARGINS.bottom - top);
  const tableHeight = Math.floor((space - gap) * 0.55);
  const right = view.width - 376;
  const fit = (rect: PaneRect) => fitPane(rect, view);
  return {
    open: ['table', 'tokens'],
    order: ['sessionNotes', 'note', 'script', 'devices', 'handouts', 'tokens', 'table'],
    rects: {
      table: fit({ x: 16, y: top, width: 360, height: tableHeight }),
      tokens: fit({
        x: 16,
        y: top + tableHeight + gap,
        width: 360,
        height: space - gap - tableHeight,
      }),
      handouts: fit({ x: right, y: top, width: 360 }),
      devices: fit({ x: right - 40, y: top + 40, width: 360 }),
      script: fit({ x: right - 80, y: top + 80, width: 360 }),
      note: fit({ x: right - 120, y: top + 120, width: 360 }),
      sessionNotes: fit({ x: right - 160, y: top + 160, width: 360 }),
    },
  };
}

const STORED_VERSION = 1;

/** What is written to disk: the layout, with a version so that a later shape can tell this one apart. */
export function serializeLayout(layout: PaneLayout): string {
  return JSON.stringify({ version: STORED_VERSION, layout });
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isPaneId = (value: unknown): value is PaneId => PANE_IDS.some((id) => id === value);
const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/** Each pane at most once (and every pane, when `complete`), or `null`. */
function paneIds(value: unknown, complete: boolean): PaneId[] | null {
  if (!Array.isArray(value)) return null;
  const ids: PaneId[] = [];
  for (const entry of value) {
    if (!isPaneId(entry) || ids.includes(entry)) return null;
    ids.push(entry);
  }
  return complete && ids.length !== PANE_IDS.length ? null : ids;
}

function paneRect(value: unknown): PaneRect | null {
  if (!isRecord(value) || !isNumber(value.x) || !isNumber(value.y) || !isNumber(value.width))
    return null;
  if (value.height === undefined) return { x: value.x, y: value.y, width: value.width };
  return isNumber(value.height)
    ? { x: value.x, y: value.y, width: value.width, height: value.height }
    : null;
}

/**
 * The layout read back from what was kept, or `null` if there is none or any of it is not right: the caller then uses
 * the default, without an error. It does not fit the panes to a window; showing them does (`fitPane`).
 */
export function parseStoredLayout(text: string | null): PaneLayout | null {
  if (!text) return null;
  let stored: unknown;
  try {
    stored = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(stored) || stored.version !== STORED_VERSION || !isRecord(stored.layout))
    return null;
  const open = paneIds(stored.layout.open, false);
  const order = paneIds(stored.layout.order, true);
  const kept = stored.layout.rects;
  if (!open || !order || !isRecord(kept)) return null;
  const rects: Partial<Record<PaneId, PaneRect>> = {};
  for (const id of PANE_IDS) {
    const rect = paneRect(kept[id]);
    if (!rect) return null;
    rects[id] = rect;
  }
  return { open, order, rects: rects as Record<PaneId, PaneRect> };
}
