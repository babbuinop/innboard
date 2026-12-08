import { z } from 'zod';
import { HANDOUT_CONTENT_TYPES, HANDOUT_STATUSES } from '@innboard/domain';
import { singleResponse } from './http.js';

/*
 * Handouts (API §15, ADR-028). The request schemas check only the shape. The limits (a title of 1 to 80
 * characters, at most eight sections…) are the domain's, which answers each refusal with its field, a stable
 * code and the limit, so the console can say why in the GM's language. The body limit bounds what is read.
 */

const plain = z.string();

export const handoutSectionSchema = z.object({ label: z.string(), text: z.string() }).strict();
export type HandoutSection = z.infer<typeof handoutSectionSchema>;

export const handoutDocumentSchema = z
  .object({
    heading: z.string(),
    subtitle: z.string(),
    sections: z.array(handoutSectionSchema),
    quote: z.string(),
  })
  .strict();
export type HandoutDocumentContent = z.infer<typeof handoutDocumentSchema>;

const documentRequestSchema = z
  .object({
    heading: plain,
    subtitle: plain.optional(),
    sections: z.array(z.object({ label: plain, text: plain }).strict()).optional(),
    quote: plain.optional(),
  })
  .strict();

/** `POST /api/v1/handouts`: a document handout. It is always created as a draft. */
export const createDocumentHandoutRequestSchema = z
  .object({
    title: plain,
    description: plain.optional(),
    gmNotes: plain.optional(),
    document: documentRequestSchema,
  })
  .strict();
export type CreateDocumentHandoutRequest = z.infer<typeof createDocumentHandoutRequestSchema>;

/** `PATCH /api/v1/handouts/:id`: any field, in any status. `document` replaces the whole document. */
export const patchHandoutRequestSchema = z
  .object({
    title: plain.optional(),
    description: plain.optional(),
    gmNotes: plain.optional(),
    document: documentRequestSchema.optional(),
  })
  .strict();
export type PatchHandoutRequest = z.infer<typeof patchHandoutRequestSchema>;

/** `POST /api/v1/handouts/image?title=…`: the raw picture is the body. A picture handout is always created as a draft. */
export const createPictureHandoutQuerySchema = z.object({ title: plain.optional() }).strict();
export type CreatePictureHandoutQuery = z.infer<typeof createPictureHandoutQuerySchema>;

// ---- the `handouts` slice of a snapshot ----------------------------------------------------------------------------------------

/** A picture handout's picture: its address (with a fingerprint) and its size. Never a file name. */
export const handoutImageSchema = z
  .object({ url: z.string(), width: z.number().int(), height: z.number().int() })
  .strict();
export type HandoutImage = z.infer<typeof handoutImageSchema>;

export const gmHandoutSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    description: z.string(),
    gmNotes: z.string(),
    contentType: z.enum(HANDOUT_CONTENT_TYPES),
    status: z.enum(HANDOUT_STATUSES),
    document: handoutDocumentSchema.nullable(),
    /** The characters holding a grant, whatever the status. */
    grantedTo: z.array(z.string()),
    /** The screens showing it: `interactive` for the tablets, or a display device's id. */
    shownOn: z.array(z.string()),
    image: handoutImageSchema.nullable(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .strict();
export type GmHandout = z.infer<typeof gmHandoutSchema>;

export const gmHandoutsModuleSchema = z.object({ handouts: z.array(gmHandoutSchema) }).strict();
export type GmHandoutsModule = z.infer<typeof gmHandoutsModuleSchema>;

export const gmHandoutsResponseSchema = singleResponse(gmHandoutsModuleSchema);

/**
 * A handout as a phone receives it (ADR-028): never GM notes, status, grants, asset ids or file names. A document
 * carries its content; a picture its address (with a fingerprint) and its pixel size.
 */
const phoneHandoutBase = {
  id: z.string(),
  title: z.string(),
  description: z.string(),
  /** Lets the phone tell an edit of a handout it holds from a new one. */
  updatedAt: z.string(),
};
export const phoneHandoutSchema = z.discriminatedUnion('contentType', [
  z
    .object({
      ...phoneHandoutBase,
      contentType: z.literal('DOCUMENT'),
      document: handoutDocumentSchema,
    })
    .strict(),
  z
    .object({ ...phoneHandoutBase, contentType: z.literal('IMAGE'), image: handoutImageSchema })
    .strict(),
]);
export type PhoneHandout = z.infer<typeof phoneHandoutSchema>;

export const phoneHandoutsModuleSchema = z
  .object({ handouts: z.array(phoneHandoutSchema) })
  .strict();
export type PhoneHandoutsModule = z.infer<typeof phoneHandoutsModuleSchema>;

/** What a tablet or a TV receives: the one handout shown on its target, in the phone's shape, or `null` for the map. */
export const screenHandoutsModuleSchema = z
  .object({ shown: phoneHandoutSchema.nullable() })
  .strict();
export type ScreenHandoutsModule = z.infer<typeof screenHandoutsModuleSchema>;

/** `PUT /api/v1/table/screens/:target/handout`: a published handout, or `null` for back to the map. */
export const showHandoutRequestSchema = z.object({ handoutId: z.string().nullable() }).strict();
export type ShowHandoutRequest = z.infer<typeof showHandoutRequestSchema>;
