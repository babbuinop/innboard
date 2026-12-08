import {
  assertNoteFolder,
  assertNoteName,
  brokenNames,
  type BrokenName,
  DomainError,
  isNoteKind,
  matchFolder,
  NOTE_LIMITS,
  noteKey,
  noteKindOf,
  notePath,
  parseNotePath,
  rewriteLinks,
  splitNote,
  type Note,
  type NoteKind,
  type SupportedLocale,
} from '@innboard/domain';
import { buildIndex, searchNotes, type NoteIndexEntry, type NoteSource } from './note-index.js';
import type { OpenCampaign } from './open-campaign.js';

/**
 * The open campaign's notes folder (ADR-037), as paths relative to it, written with `/`. The service only ever passes
 * paths built from validated names; an implementation still refuses one that would leave the folder.
 */
export interface NoteFiles {
  /** Every `.md` file below the folder, in folders of any depth. Links are never followed. */
  list(): Promise<string[]>;
  read(path: string): Promise<string>;
  /** Fails with `CONFLICT` when the file exists. Makes the folders it needs. */
  create(path: string, text: string): Promise<void>;
  replace(path: string, text: string): Promise<void>;
  /** Fails with `CONFLICT` when `to` exists. Makes the folders it needs. */
  move(from: string, to: string): Promise<void>;
  remove(path: string): Promise<void>;
}

/** A kind's default folder and starting text, in the language the GM's console shows. */
export type NoteTemplates = (
  kind: NoteKind,
  language: SupportedLocale,
  name: string,
) => { folder: string; content: string };

export interface NoteServiceDeps {
  campaign: OpenCampaign;
  templates: NoteTemplates;
}

export interface CreateNoteInput {
  name: string;
  kind: string;
  /** Where to put it; the kind's default folder when left out. */
  folder?: string;
  language: SupportedLocale;
}

const byPath = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The GM's notes (ADR-037): Markdown files under the campaign folder. The files are the truth; nothing here is
 * cached, so a file dropped into the folder is there on the next call. Nothing about a note reaches a snapshot.
 */
export class NoteService {
  private busy: Promise<unknown> = Promise.resolve();

  constructor(private readonly deps: NoteServiceDeps) {}

  private get files(): NoteFiles {
    return this.deps.campaign.current().notes;
  }

  /** One change at a time: the name check and the write must not interleave with another's. */
  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const run = this.busy.then(work, work);
    this.busy = run.catch(() => undefined);
    return run;
  }

  /** Every note with its links and backlinks, or those matching `query`. The files are read afresh, so an outside edit shows at once. */
  async list(query = ''): Promise<NoteIndexEntry[]> {
    const sources = await this.sources();
    const index = buildIndex(sources, await this.otherNames());
    return searchNotes(
      index,
      new Map(sources.map((s) => [s.name, splitNote(s.content).body])),
      query,
    );
  }

  private async sources(): Promise<Array<NoteSource & { path: string }>> {
    const sources: Array<NoteSource & { path: string }> = [];
    for (const path of (await this.files.list()).sort(byPath)) {
      const where = parseNotePath(path);
      if (!where) continue;
      // A file too big or unreadable is still listed, as an empty free note.
      const content = await this.files.read(path).catch(() => '');
      sources.push({ ...where, path, kind: noteKindOf(content), content });
    }
    return sources;
  }

  private async otherNames() {
    const scope = this.deps.campaign.current();
    const [dungeons, maps, handouts] = await Promise.all([
      scope.dungeons.list(),
      scope.maps.list(),
      scope.handouts.list(),
    ]);
    return {
      dungeons: dungeons.map((d) => d.name),
      maps: maps.map((m) => m.name),
      handouts: handouts.map((h) => h.title),
    };
  }

  /**
   * The note gets a new name and every link to the old name, in every note, follows. All or nothing: each linking
   * note is rewritten before the move, and any failure puts back every file already written.
   */
  rename(name: string, to: string): Promise<void> {
    assertNoteName(to, 'to');
    return this.exclusive(async () => {
      const from = await this.locate(name);
      const old = parseNotePath(from)!;
      if (await this.find(to))
        throw new DomainError('CONFLICT', { details: [{ field: 'to', code: 'NAME_TAKEN' }] });
      const written: Array<{ path: string; was: string }> = [];
      try {
        for (const note of await this.sources()) {
          const next = rewriteLinks(note.content, old.name, to);
          if (next === note.content) continue;
          await this.files.replace(note.path, next);
          written.push({ path: note.path, was: note.content });
        }
        await this.files.move(from, notePath(old.folder, to));
      } catch (error) {
        for (const { path, was } of written.reverse())
          await this.files.replace(path, was).catch(() => undefined);
        throw error;
      }
    });
  }

  async read(name: string): Promise<Note> {
    const path = await this.locate(name);
    const content = await this.files.read(path);
    return { ...parseNotePath(path)!, kind: noteKindOf(content), content };
  }

  create(input: CreateNoteInput): Promise<Note> {
    assertNoteName(input.name);
    if (!isNoteKind(input.kind))
      throw new DomainError('VALIDATION_ERROR', { details: [{ field: 'kind', code: 'INVALID' }] });
    const start = this.deps.templates(input.kind, input.language, input.name);
    const folder = input.folder ?? start.folder;
    assertNoteFolder(folder);
    return this.exclusive(async () => {
      if (await this.find(input.name))
        throw new DomainError('CONFLICT', { details: [{ field: 'name', code: 'NAME_TAKEN' }] });
      const spelled = await this.spelled(folder);
      await this.files.create(notePath(spelled, input.name), start.content);
      return {
        name: input.name,
        folder: spelled,
        kind: noteKindOf(start.content),
        content: start.content,
      };
    });
  }

  update(name: string, content: string): Promise<void> {
    if (new TextEncoder().encode(content).length > NOTE_LIMITS.bytes)
      throw new DomainError('PAYLOAD_TOO_LARGE', {
        details: [
          {
            field: 'content',
            code: 'NOTE_TOO_LARGE',
            params: { maxKilobytes: NOTE_LIMITS.bytes / 1024 },
          },
        ],
      });
    return this.exclusive(async () => this.files.replace(await this.locate(name), content));
  }

  /** The note keeps its name and its text, and so its kind. */
  move(name: string, folder: string): Promise<void> {
    assertNoteFolder(folder);
    return this.exclusive(async () => {
      const from = await this.locate(name);
      const to = notePath(await this.spelled(folder), parseNotePath(from)!.name);
      if (to !== from) await this.files.move(from, to);
    });
  }

  delete(name: string): Promise<void> {
    return this.exclusive(async () => this.files.remove(await this.locate(name)));
  }

  /** Everything in the campaign folder that breaks the portable-name rule (ADR-038). */
  async nameProblems(): Promise<BrokenName[]> {
    const { folder, entries } = await this.deps.campaign.current().names();
    return brokenNames(folder, entries);
  }

  private async spelled(folder: string): Promise<string> {
    const folders = (await this.files.list()).map((path) => parseNotePath(path)?.folder ?? '');
    return matchFolder(folder, folders.sort(byPath));
  }

  /** The path of the note with this name, wherever it is: found in the folder, never built from the request. */
  private async find(name: string): Promise<string | undefined> {
    const key = noteKey(name);
    return (await this.files.list()).sort(byPath).find((path) => {
      const where = parseNotePath(path);
      return where !== null && noteKey(where.name) === key;
    });
  }

  private async locate(name: string): Promise<string> {
    assertNoteName(name);
    const path = await this.find(name);
    if (!path) throw new DomainError('NOTE_NOT_FOUND');
    return path;
  }
}
