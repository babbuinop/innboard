import type { Attrs, Floor, SvgNodeLike } from './primitives.js';

export type { Attrs, Floor };

/** A light: column, row, radius in squares, and an optional tint. */
export type Light = [number, number, number, ('cool' | 'day' | 'warm')?];

/** A room of a drawing: the unit a GM reveals or hides. */
export interface Region {
  id: string;
  floors: Floor[];
  merge?: boolean;
  parapet?: boolean;
  style?: 'stone' | 'plank' | 'tile' | 'deck';
  lights?: Light[];
  tx?: [number, number];
}

/** A door, gate or opening between regions. */
export interface Connection {
  regs: string[];
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: string;
  swing?: number;
  layerOpen?: string;
  brokenBy?: string;
}

/** An overlay: a drawn element that exists only while the GM switches it on (once called a reveal). */
export interface OverlayInfo {
  id: string;
  label: string;
}

/** What a campaign's `drawings({ draw })` returns for one drawing (the pack contract). */
export interface Drawing {
  regions: Region[];
  connections: Connection[];
  draw: Record<string, (g: SvgNodeLike) => void>;
  layers: (g: SvgNodeLike, mode: 'dm' | 'player') => void;
  seed: number;
  spawn: [number, number];
  reveals?: OverlayInfo[];
  labels?: Record<string, string>;
  voids?: Floor[];
  bg?: string;
  ambient?: number;
}

export interface DisplayOptions {
  grid: boolean;
  coords: boolean;
  lights: boolean;
}

/** What a render depends on besides the drawing: the state of one drawn map. */
export interface DrawnMapState {
  /** Region id → visible. A region absent from the object counts as visible. */
  areas: Record<string, boolean>;
  /** Overlay id → switched on. An overlay absent from the object counts as off. */
  overlays: Record<string, boolean>;
  options: DisplayOptions;
  /** The GM's name for the map (the GM rendering shows it) and the caption the table reads. */
  name: string;
  caption: string;
}

export type Viewer = 'gm' | 'table';

/** The texts the SVG itself carries. The caller supplies them in the campaign's language. */
export interface DrawingTexts {
  stairUp: string;
  stairDown: string;
  gridCaption: string;
  ariaLabel: string;
}

export interface RenderedDrawing {
  viewBox: string;
  /** The children of the svg element: what the parity hashes cover. */
  inner: string;
  /** The complete svg element. */
  svg: string;
}
