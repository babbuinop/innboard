import type { DrawnSettings } from '@innboard/domain';
import { DomainError } from '@innboard/domain';

/** Which of the two renderings of a drawn map is asked for: the GM's, or the one every table device shares (ADR-032). */
export type DrawingClass = 'gm' | 'table';

/** A room or an overlay of a drawing, as the GM's panels name it. GM only: labels can spoil. */
export interface DrawingPart {
  id: string;
  label: string;
}

/** A room of a drawing, with where it is in the picture (drawing units). GM only: a hidden room's place is a secret. */
export interface DrawingRoom extends DrawingPart {
  rects: Array<{ x: number; y: number; width: number; height: number }>;
}

/** What the application needs to know about a drawing without drawing it. */
export interface DrawingGeometry {
  /** The picture's size, in drawing units: also the size of the map. */
  width: number;
  height: number;
  /** The squares of the grid the drawing proposes, and the side of one in drawing units. */
  columns: number;
  rows: number;
  squareSize: number;
  /** The square new tokens appear on: column, row. */
  spawn: [number, number];
  rooms: DrawingRoom[];
  overlays: DrawingPart[];
}

/** What one drawn map hands to its drawing: the drawing, the names the SVG may carry, and what the GM has set. */
export interface DrawnMapInput {
  drawingRef: string;
  name: string;
  caption: string;
  settings: DrawnSettings;
}

/**
 * The open campaign's pack code, as the application sees it (ADR-032). The server implements it over the
 * server-only drawing package; the application never imports pack code. Both calls throw a
 * `DRAWING_UNAVAILABLE` error for a pack that did not load, a drawing the pack does not have, or one that throws.
 */
export interface DrawingSource {
  describe(drawingRef: string): DrawingGeometry;
  /** The ids of the drawings the pack provides, in the order it lists them. Throws `DRAWING_UNAVAILABLE` for a pack that did not load. */
  drawingIds(): string[];
  /** Whether the drawing can be described and drawn, for the GM and for the table. Never throws: a failure is `false`. */
  isAvailable(drawingRef: string): boolean;
  /** The complete SVG element of one map, drawn for one class of viewer. */
  render(map: DrawnMapInput, viewer: DrawingClass): string;
}

/** The source of a campaign that has no pack: every drawing is unavailable. */
export const noDrawings: DrawingSource = {
  describe() {
    throw new DomainError('DRAWING_UNAVAILABLE');
  },
  drawingIds() {
    throw new DomainError('DRAWING_UNAVAILABLE');
  },
  isAvailable() {
    return false;
  },
  render() {
    throw new DomainError('DRAWING_UNAVAILABLE');
  },
};
