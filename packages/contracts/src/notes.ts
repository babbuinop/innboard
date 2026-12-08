import { z } from 'zod';
import { NOTE_KINDS, SUPPORTED_LOCALES } from '@innboard/domain';
import { singleResponse } from './http.js';

/*
 * Notes (API §13, ADR-037). Only the shape is checked here; the names, folders, kinds and the size are the domain's,
 * which answers each refusal with its field and a stable code.
 */

export const noteSummarySchema = z.object({
  name: z.string(),
  folder: z.string(),
  kind: z.enum(NOTE_KINDS),
});
export type NoteSummaryResponse = z.infer<typeof noteSummarySchema>;

export const noteSchema = noteSummarySchema.extend({ content: z.string() });
export type NoteResponse = z.infer<typeof noteSchema>;

const linkTargetSchema = z.object({
  type: z.enum(['note', 'dungeon', 'map', 'handout']),
  name: z.string(),
});

/** A note in the index: its links as written, what each reaches (`null`: unresolved), and who links to it. */
export const noteIndexEntrySchema = noteSummarySchema.extend({
  aliases: z.array(z.string()),
  tags: z.array(z.string()),
  links: z.array(
    z.object({
      target: z.string(),
      text: z.string().optional(),
      resolved: linkTargetSchema.nullable(),
    }),
  ),
  backlinks: z.array(z.string()),
});
export type NoteIndexEntryResponse = z.infer<typeof noteIndexEntrySchema>;

/** A name on disk that breaks the portable rule (ADR-038). */
export const nameProblemSchema = z.object({
  path: z.string(),
  code: z.string(),
  params: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
});
export type NameProblemResponse = z.infer<typeof nameProblemSchema>;
export const nameProblemsResponseSchema = singleResponse(z.array(nameProblemSchema));

export const notesResponseSchema = singleResponse(z.array(noteIndexEntrySchema));
export const noteResponseSchema = singleResponse(noteSchema);

/** `POST /notes`: a new note from its kind's template, in the language the console shows. */
export const createNoteRequestSchema = z
  .object({
    name: z.string(),
    kind: z.string(),
    folder: z.string().optional(),
    language: z.enum(SUPPORTED_LOCALES),
  })
  .strict();
export type CreateNoteRequest = z.infer<typeof createNoteRequestSchema>;

/** `PUT /notes/:name`: the whole file, frontmatter included. */
export const updateNoteRequestSchema = z.object({ content: z.string() }).strict();

/** `POST /notes/:name/rename`: every link to the old name follows. */
export const renameNoteRequestSchema = z.object({ to: z.string() }).strict();

/** `POST /notes/:name/move`. */
export const moveNoteRequestSchema = z.object({ folder: z.string() }).strict();
