import { z } from 'zod';
import { singleResponse } from './http.js';

/*
 * Sessions (API §13a, release 0.9). The GM's alone: they travel on these routes and never in a snapshot. Titles and
 * notes are checked by the domain, which answers with the field and a stable code.
 */

export const sessionSummarySchema = z.object({
  id: z.string(),
  /** Its place by start time among the campaign's sessions, from 1. The default name is "Session N · date". */
  number: z.number().int().positive(),
  /** The GM's own title, or `null` for the default name. */
  title: z.string().nullable(),
  status: z.enum(['ACTIVE', 'COMPLETED']),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
  lastAliveAt: z.string(),
});
export type SessionSummaryResponse = z.infer<typeof sessionSummarySchema>;

export const sessionSchema = sessionSummarySchema.extend({ notes: z.string() });
export type SessionResponse = z.infer<typeof sessionSchema>;

export const sessionsResponseSchema = singleResponse(z.array(sessionSummarySchema));
export const sessionResponseSchema = singleResponse(sessionSchema);

/** `PUT /sessions/:id`: whichever of the two is given. A `null` title takes it away. */
export const updateSessionRequestSchema = z
  .object({ title: z.string().nullable().optional(), notes: z.string().optional() })
  .strict();
export type UpdateSessionRequest = z.infer<typeof updateSessionRequestSchema>;
