import { DomainError, type ErrorDetail } from './errors.js';
import { NAME_LIMITS, nameKey, portableNameProblem } from './portable-name.js';

/** The kinds of note (ADR-037). The kind lives in the file's frontmatter, never in its folder. */
export const NOTE_KINDS = [
  'npc',
  'item',
  'location',
  'enemy',
  'session-script',
  'key-moment',
  'free',
] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];

export const NOTE_LIMITS = {
  /** Characters in a note's name, and in each folder's name. */
  name: NAME_LIMITS.characters,
  folderDepth: 6,
  /** A note's whole file, frontmatter included (DOMAIN_MODEL §11). */
  bytes: 256 * 1024,
} as const;

/** What a note is, without its text: the list the console browses. */
export interface NoteSummary {
  name: string;
  /** Folders under `notes/`, joined by `/`; `''` is the top. */
  folder: string;
  kind: NoteKind;
}

export interface Note extends NoteSummary {
  /** The whole file: frontmatter and body, exactly as written. */
  content: string;
}

export const isNoteKind = (value: unknown): value is NoteKind =>
  typeof value === 'string' && (NOTE_KINDS as readonly string[]).includes(value);

/** The portable rule, plus what only a note refuses: a hidden file, and what would break a [[link|text]]. */
function nameProblem(value: string): ErrorDetail | null {
  const bracket = /[[\]]/.exec(value)?.[0];
  return (
    portableNameProblem(value) ??
    (value.startsWith('.') ? { code: 'BAD_EDGE' } : null) ??
    (bracket ? { code: 'BAD_NAME', params: { character: bracket } } : null)
  );
}

/** Throws `VALIDATION_ERROR` unless `value` can be a note's name. This is the trust boundary of every path. */
export function assertNoteName(value: string, field = 'name'): void {
  const problem = nameProblem(value);
  if (problem) throw new DomainError('VALIDATION_ERROR', { details: [{ field, ...problem }] });
}

/** Throws `VALIDATION_ERROR` unless `value` is `''` or folder names joined by `/`, each a valid name. */
export function assertNoteFolder(value: string, field = 'folder'): void {
  if (value === '') return;
  const parts = value.split('/');
  if (parts.length > NOTE_LIMITS.folderDepth)
    throw new DomainError('VALIDATION_ERROR', {
      details: [{ field, code: 'TOO_MANY', params: { max: NOTE_LIMITS.folderDepth } }],
    });
  for (const part of parts) assertNoteName(part, field);
}

/** Two names are the same note when this is equal: case and Unicode form never tell notes apart (APFS agrees). */
export const noteKey = nameKey;

/** The note's file, relative to `notes/`. */
export const notePath = (folder: string, name: string): string =>
  `${folder === '' ? '' : `${folder}/`}${name}.md`;

/** Splits a relative path from `notes/` back into folder and name, or `null` when either is not valid. */
export function parseNotePath(path: string): { folder: string; name: string } | null {
  if (!path.endsWith('.md')) return null;
  const cut = path.lastIndexOf('/');
  const folder = cut < 0 ? '' : path.slice(0, cut);
  const name = path.slice(cut + 1, -3);
  try {
    assertNoteFolder(folder);
    assertNoteName(name);
  } catch {
    return null;
  }
  return { folder, name };
}

/** A note's leading `---` block (`block` is its inside, `head` all of it with the dashes) and the text after it. */
export function splitNote(text: string): { head: string; block?: string; body: string } {
  const found = /^\u{FEFF}?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/u.exec(text);
  return found
    ? { head: found[0], block: found[1], body: text.slice(found[0].length) }
    : { head: '', body: text };
}

/**
 * The kind a file declares: the `kind:` line of its leading `---` block. Missing, unknown or unreadable is a free
 * note. The text is never rewritten from this, so every other field stays as the GM wrote it.
 */
export function noteKindOf(text: string): NoteKind {
  const block = splitNote(text).block;
  const line = block === undefined ? undefined : /^kind:[ \t]*(.*?)[ \t]*$/m.exec(block)?.[1];
  const value = line?.replace(/^(["'])(.*)\1$/, '$2');
  return isNoteKind(value) ? value : 'free';
}
