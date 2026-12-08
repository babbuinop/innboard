import type { FastifyInstance } from 'fastify';
import {
  createNoteRequestSchema,
  moveNoteRequestSchema,
  nameProblemsResponseSchema,
  noteResponseSchema,
  notesResponseSchema,
  renameNoteRequestSchema,
  updateNoteRequestSchema,
} from '@innboard/contracts';
import { requireGm, resolveContext } from '../auth.js';
import { parseBody, type RouteDeps } from './support.js';

/**
 * The GM's notes (API §13, ADR-037). Every route is the GM's, refused before anything is read; a note's text goes only
 * in these answers and never in a snapshot.
 */
export function registerNoteRoutes(app: FastifyInstance, deps: RouteDeps): void {
  const gm = async (request: { raw: Parameters<typeof resolveContext>[1] }) =>
    requireGm(await resolveContext(deps.auth, request.raw));

  // The names on disk that would not travel to another system (ADR-038).
  app.get('/name-problems', async (request, reply) => {
    await gm(request);
    reply.header('cache-control', 'no-store');
    return nameProblemsResponseSchema.parse({ data: await deps.notes.nameProblems() });
  });

  // `?q=` is the search: name, alias, tag and text. Without it, the whole index.
  app.get<{ Querystring: { q?: string } }>('/notes', async (request, reply) => {
    await gm(request);
    reply.header('cache-control', 'no-store');
    return notesResponseSchema.parse({ data: await deps.notes.list(request.query.q) });
  });

  app.get<{ Params: { name: string } }>('/notes/:name', async (request, reply) => {
    await gm(request);
    reply.header('cache-control', 'no-store');
    return noteResponseSchema.parse({ data: await deps.notes.read(request.params.name) });
  });

  app.post('/notes', async (request, reply) => {
    await gm(request);
    const note = await deps.notes.create(parseBody(createNoteRequestSchema, request.body));
    return reply.status(201).send(noteResponseSchema.parse({ data: note }));
  });

  app.put<{ Params: { name: string } }>('/notes/:name', async (request, reply) => {
    await gm(request);
    const { content } = parseBody(updateNoteRequestSchema, request.body);
    await deps.notes.update(request.params.name, content);
    return reply.status(204).send();
  });

  app.post<{ Params: { name: string } }>('/notes/:name/rename', async (request, reply) => {
    await gm(request);
    const { to } = parseBody(renameNoteRequestSchema, request.body);
    await deps.notes.rename(request.params.name, to);
    // A session script's played marks follow its name.
    await deps.sceneMarks.renameScript(request.params.name, to);
    return reply.status(204).send();
  });

  app.post<{ Params: { name: string } }>('/notes/:name/move', async (request, reply) => {
    await gm(request);
    const { folder } = parseBody(moveNoteRequestSchema, request.body);
    await deps.notes.move(request.params.name, folder);
    return reply.status(204).send();
  });

  app.delete<{ Params: { name: string } }>('/notes/:name', async (request, reply) => {
    await gm(request);
    await deps.notes.delete(request.params.name);
    return reply.status(204).send();
  });
}
