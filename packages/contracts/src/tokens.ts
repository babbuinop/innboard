import { z } from 'zod';
import { ERROR_CODES } from '@innboard/domain';
import { singleResponse } from './http.js';

const whole = z.number().int();

// ---- requests (API §12, §14.12, §17.6) ---------------------------------------------------------

export const createCharacterRequestSchema = z.object({ name: z.string().max(200) }).strict();
export const patchCharacterRequestSchema = createCharacterRequestSchema;

export const createDefinitionRequestSchema = z
  .object({
    name: z.string().max(200),
    glyph: z.string().max(40).optional(),
    color: z.string().max(20).optional(),
    nameOnTv: z.boolean().optional(),
  })
  .strict();
export const patchDefinitionRequestSchema = createDefinitionRequestSchema.partial().strict();

/**
 * `POST /api/v1/maps/:id/tokens`: `count` makes that many numbered instances from one definition. Without a square, a
 * drawn map puts them on its drawing's spawn square (ADR-032); an image map refuses the request.
 */
export const placeTokensRequestSchema = z
  .object({
    definitionId: z.string().min(1).max(64),
    column: whole.optional(),
    row: whole.optional(),
    hidden: z.boolean().optional(),
    count: whole.optional(),
  })
  .strict();

/** What placing tokens answers: the numbered instances it made. The state itself arrives in the snapshot. */
export const placedTokensResponseSchema = singleResponse(z.object({ ids: z.array(z.string()) }));

export const patchInstanceRequestSchema = z
  .object({ column: whole.optional(), row: whole.optional(), hidden: z.boolean().optional() })
  .strict();

/** `POST /api/v1/devices/me/character`. The character a phone holds is stored in its session afterwards. */
export const claimCharacterRequestSchema = z
  .object({ characterId: z.string().min(1).max(64) })
  .strict();

/**
 * The realtime message `map.token.move` (API §23.3). It carries an instance and a square and NOTHING about
 * who moves it: the server knows that from the connection. `.strict()` so a forged `characterId` is refused
 * instead of being quietly ignored.
 */
export const moveTokenMessageSchema = z
  .object({ instanceId: z.string().min(1).max(64), column: whole, row: whole })
  .strict();
export type MoveTokenMessage = z.infer<typeof moveTokenMessageSchema>;

/** The acknowledgement of a move: it worked, or the stable error code. */
export const moveTokenAckSchema = z.union([
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), code: z.enum(ERROR_CODES) }),
]);
export type MoveTokenAck = z.infer<typeof moveTokenAckSchema>;

export const TOKEN_MOVE_EVENT = 'map.token.move';

// ---- the `tokens` slice of a snapshot (API §22.6) --------------------------------------------------

/**
 * A token as the table sees it. `.strict()` so that a field added by mistake (a definition, a number, a
 * character, a hidden flag) fails a test instead of reaching a phone.
 */
export const tableTokenSchema = z
  .object({
    id: z.string(),
    label: z.string(),
    glyph: z.string(),
    color: z.string(),
    column: whole,
    row: whole,
    own: z.boolean(),
    /** Written under the token: a TV and the tablet for a player character's token, a TV alone for an NPC's with Name on TV on. */
    name: z.string().optional(),
    /** Whether the tablet may move it, a PC only (ADR-034). Only a tablet is sent it. */
    movable: z.boolean().optional(),
  })
  .strict();
export type TableToken = z.infer<typeof tableTokenSchema>;

export const tableTokensModuleSchema = z.object({ tokens: z.array(tableTokenSchema) }).strict();
export type TableTokensModule = z.infer<typeof tableTokensModuleSchema>;

export const gmTokenDefinitionSchema = z.object({
  id: z.string(),
  name: z.string(),
  glyph: z.string(),
  color: z.string(),
  characterId: z.string().nullable(),
  nameOnTv: z.boolean(),
  placed: whole,
});
export type GmTokenDefinition = z.infer<typeof gmTokenDefinitionSchema>;

export const gmTokenInstanceSchema = z.object({
  id: z.string(),
  definitionId: z.string(),
  mapId: z.string(),
  number: whole,
  label: z.string(),
  column: whole,
  row: whole,
  hidden: z.boolean(),
});
export type GmTokenInstance = z.infer<typeof gmTokenInstanceSchema>;

export const gmTokensModuleSchema = z.object({
  definitions: z.array(gmTokenDefinitionSchema),
  instances: z.array(gmTokenInstanceSchema),
});
export type GmTokensModule = z.infer<typeof gmTokensModuleSchema>;

// ---- the `characters` slice ------------------------------------------------------------------------

export const gmCharacterSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** The portrait's address, or `null` for none. */
  portrait: z.string().nullable(),
  heldBy: z
    .object({ deviceId: z.string(), shortId: z.string(), label: z.string().nullable() })
    .nullable(),
});
export type GmCharacter = z.infer<typeof gmCharacterSchema>;
export const gmCharactersModuleSchema = z.object({ characters: z.array(gmCharacterSchema) });
export type GmCharactersModule = z.infer<typeof gmCharactersModuleSchema>;

/** What a phone's picker receives: whether a character is taken, never by whom. */
export const pickerCharacterSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    taken: z.boolean(),
    portrait: z.string().nullable(),
  })
  .strict();
export const pickerCharactersModuleSchema = z
  .object({
    characters: z.array(pickerCharacterSchema),
    ownCharacterId: z.string().nullable(),
  })
  .strict();
export type PickerCharactersModule = z.infer<typeof pickerCharactersModuleSchema>;

/**
 * What a TV receives, to name the characters no phone holds yet: names and holds, never an id (it would say whom
 * a handout is granted to) nor who holds one.
 */
export const displayCharactersModuleSchema = z
  .object({
    characters: z.array(
      z.object({ name: z.string(), held: z.boolean(), portrait: z.string().nullable() }).strict(),
    ),
  })
  .strict();
export type DisplayCharactersModule = z.infer<typeof displayCharactersModuleSchema>;

export const pickerCharactersResponseSchema = singleResponse(pickerCharactersModuleSchema);
