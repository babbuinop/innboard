import { z } from 'zod';
import { singleResponse } from './http.js';

const whole = z.number().int();

export const mapGridSchema = z.object({
  enabled: z.boolean(),
  cellSize: whole,
  offsetX: whole,
  offsetY: whole,
});

// ---- requests (API §14) -----------------------------------------------------------------------

export const createDungeonRequestSchema = z.object({ name: z.string().max(200) }).strict();
export const patchDungeonRequestSchema = z
  .object({ name: z.string().max(200).optional(), position: whole.optional() })
  .strict();

/** The query of `POST /api/v1/maps`: the image itself is the raw request body. */
export const createMapQuerySchema = z
  .object({
    name: z.string().max(200),
    dungeonId: z.string().min(1).max(64),
    caption: z.string().max(200).optional(),
  })
  .strict();

export const patchMapRequestSchema = z
  .object({
    name: z.string().max(200).optional(),
    caption: z.string().max(200).optional(),
    dungeonId: z.string().min(1).max(64).optional(),
    position: whole.optional(),
    grid: mapGridSchema.partial().strict().optional(),
  })
  .strict();

export const createAreaRequestSchema = z
  .object({
    name: z.string().max(200),
    column: whole,
    row: whole,
    width: whole,
    height: whole,
    hidden: z.boolean().optional(),
  })
  .strict();
export const patchAreaRequestSchema = createAreaRequestSchema.partial().strict();

const drawnFlagsSchema = z.record(z.string().min(1).max(100), z.boolean());

/** What a drawn map is created with (ADR-032): the drawing, the names, and (for fixtures) what is already set. */
export const createDrawnMapRequestSchema = z
  .object({
    name: z.string().max(200),
    caption: z.string().max(200).optional(),
    dungeonId: z.string().min(1).max(64),
    drawingRef: z.string().min(1).max(200),
    settings: z
      .object({
        revealed: drawnFlagsSchema.optional(),
        overlays: drawnFlagsSchema.optional(),
        options: z
          .object({ grid: z.boolean(), coords: z.boolean(), lights: z.boolean() })
          .strict()
          .optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

/** One drawing of the open campaign's pack, and whether a map already uses it. GM only. */
export const packDrawingSchema = z.object({ drawingRef: z.string(), used: z.boolean() });
export type PackDrawing = z.infer<typeof packDrawingSchema>;
export const packDrawingsResponseSchema = singleResponse(z.array(packDrawingSchema));

export const mapSourceSchema = z.enum(['IMAGE', 'DRAWING']);

const displayOptionsSchema = z
  .object({ grid: z.boolean(), coords: z.boolean(), lights: z.boolean() })
  .strict();

/**
 * What the GM changes on a drawn map in one command (ADR-032): rooms revealed or hidden and overlays on or off, by
 * the drawing's ids, and display options. Everything is optional; an id the drawing does not have is refused later.
 */
export const patchDrawnRequestSchema = z
  .object({
    revealed: drawnFlagsSchema.optional(),
    overlays: drawnFlagsSchema.optional(),
    options: displayOptionsSchema.partial().strict().optional(),
  })
  .strict();
export type PatchDrawnRequest = z.infer<typeof patchDrawnRequestSchema>;

export const activeMapRequestSchema = z
  .object({ mapId: z.string().min(1).max(64).nullable() })
  .strict();

export const imageVariantSchema = z.enum(['original', 'player']);

/** What a create call answers: the new thing's identifier. The state itself arrives in the snapshot. */
export const createdResponseSchema = singleResponse(z.object({ id: z.string() }));

// ---- the `maps` slice of a snapshot (API §22.6) ---------------------------------------------------

export const coverSchema = z
  .object({ column: whole, row: whole, width: whole, height: whole })
  .strict();
export type CoverData = z.infer<typeof coverSchema>;

/**
 * What the table receives: ONLY the active map, by its caption. `.strict()` so that a field added by
 * mistake (a name, an area identifier, a storage key) fails a test instead of reaching a phone.
 */
export const tableMapSchema = z
  .object({
    id: z.string(),
    caption: z.string(),
    width: whole,
    height: whole,
    columns: whole,
    rows: whole,
    grid: mapGridSchema.strict(),
    imageUrl: z.string(),
    covers: z.array(coverSchema),
    /** The map cannot be drawn: "map not available", with no reason (ADR-032). */
    unavailable: z.boolean(),
  })
  .strict();
export type TableMap = z.infer<typeof tableMapSchema>;

export const tableMapsModuleSchema = z.object({ map: tableMapSchema.nullable() }).strict();
export type TableMapsModule = z.infer<typeof tableMapsModuleSchema>;

export const gmAreaSchema = z.object({
  id: z.string(),
  name: z.string(),
  column: whole,
  row: whole,
  width: whole,
  height: whole,
  hidden: z.boolean(),
});
export type GmArea = z.infer<typeof gmAreaSchema>;

/** A rectangle in the map's own units (those of its `width` and `height`), whatever the grid's calibration. */
export const gmRectSchema = z
  .object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() })
  .strict();

export const gmDrawnSchema = z.object({
  rooms: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      revealed: z.boolean(),
      /** Where the room is in the picture, so that the GM can click it. */
      rects: z.array(gmRectSchema),
    }),
  ),
  overlays: z.array(z.object({ id: z.string(), label: z.string(), on: z.boolean() })),
  options: displayOptionsSchema,
});
export type GmDrawn = z.infer<typeof gmDrawnSchema>;

export const gmMapSchema = z.object({
  id: z.string(),
  name: z.string(),
  caption: z.string(),
  position: whole,
  width: whole,
  height: whole,
  columns: whole,
  rows: whole,
  grid: mapGridSchema,
  /** A drawn map has no picture, no player version and no areas: its address is the drawing's. */
  source: mapSourceSchema,
  hasPlayerVersion: z.boolean(),
  large: z.boolean(),
  areas: z.array(gmAreaSchema),
  /** A drawn map's rooms, overlays and display options, by the drawing's labels; `null` on an image map. */
  drawn: gmDrawnSchema.nullable(),
  originalUrl: z.string(),
  playerUrl: z.string().nullable(),
  /** A drawn map whose pack or drawing failed (ADR-032). */
  error: z.literal('DRAWING_UNAVAILABLE').nullable(),
});
export type GmMap = z.infer<typeof gmMapSchema>;

export const gmDungeonSchema = z.object({
  id: z.string(),
  name: z.string(),
  position: whole,
  maps: z.array(gmMapSchema),
});
export type GmDungeon = z.infer<typeof gmDungeonSchema>;

export const gmMapsModuleSchema = z.object({
  activeMapId: z.string().nullable(),
  dungeons: z.array(gmDungeonSchema),
});
export type GmMapsModule = z.infer<typeof gmMapsModuleSchema>;

export const gmMapsResponseSchema = singleResponse(gmMapsModuleSchema);
