import { DomainError, type ErrorDetail } from './errors.js';

/*
 * The one rule for every name that becomes a path (ADR-038, DOMAIN_MODEL §11.2a): valid on macOS, Windows and Linux at
 * once, whatever system the app runs on.
 */

export const NAME_LIMITS = {
  characters: 80,
  /** The same name in UTF-8: a file name is limited in bytes, not characters. */
  bytes: 200,
} as const;

const BAD_CHARACTER = /[<>:"/\\|?*\x00-\x1f\x7f]/; // eslint-disable-line no-control-regex
// Names Windows reserves, with or without an extension.
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?=\.|$)/i;

export function portableNameProblem(name: string): ErrorDetail | null {
  if (name.length === 0) return { code: 'REQUIRED' };
  if (
    name.length > NAME_LIMITS.characters ||
    new TextEncoder().encode(name).length > NAME_LIMITS.bytes
  )
    return { code: 'TOO_LONG', params: { max: NAME_LIMITS.characters } };
  const bad = BAD_CHARACTER.exec(name)?.[0];
  if (bad !== undefined) {
    const point = bad.charCodeAt(0);
    const character =
      point < 32 || point === 127 ? `U+${point.toString(16).toUpperCase().padStart(4, '0')}` : bad;
    return { code: 'BAD_NAME', params: { character } };
  }
  // `.` and `..` end with a dot too.
  if (name.startsWith(' ') || name.endsWith(' ') || name.endsWith('.')) return { code: 'BAD_EDGE' };
  const word = RESERVED.exec(name)?.[0];
  return word === undefined ? null : { code: 'RESERVED', params: { word } };
}

export function assertPortableName(name: string, field = 'name'): void {
  const problem = portableNameProblem(name);
  if (problem) throw new DomainError('VALIDATION_ERROR', { details: [{ field, ...problem }] });
}

/** Two names are the same name when this is equal: case and Unicode form never tell them apart. */
export const nameKey = (name: string): string => name.normalize('NFC').toLowerCase();

/** `folder` spelled as the folders already there spell it, so a case-sensitive disk never gets a twin. */
export function matchFolder(folder: string, existing: readonly string[]): string {
  if (folder === '') return '';
  const parts = folder.split('/');
  for (let depth = parts.length; depth > 0; depth -= 1) {
    const key = nameKey(parts.slice(0, depth).join('/'));
    for (const other of existing) {
      const head = other.split('/').slice(0, depth).join('/');
      if (nameKey(head) === key) return [head, ...parts.slice(depth)].join('/');
    }
  }
  return folder;
}

export interface BrokenName extends ErrorDetail {
  /** Relative to the campaign folder, written with `/`; `.` is the campaign folder itself. */
  path: string;
}

/** What a campaign folder holds that breaks the rule. Reported only: nothing is ever renamed for the GM. */
export function brokenNames(folderName: string, entries: readonly string[]): BrokenName[] {
  const twins = new Map<string, number>();
  for (const path of entries) twins.set(nameKey(path), (twins.get(nameKey(path)) ?? 0) + 1);
  const root = portableNameProblem(folderName);
  const broken: BrokenName[] = root ? [{ path: '.', ...root }] : [];
  for (const path of entries) {
    const last = path.slice(path.lastIndexOf('/') + 1);
    // A note's name is its file's without `.md`: the cap and the edges are about that.
    const name = path.startsWith('notes/') ? last.replace(/\.md$/, '') : last;
    const problem =
      portableNameProblem(name) ?? (twins.get(nameKey(path))! > 1 ? { code: 'COLLIDES' } : null);
    if (problem) broken.push({ path, ...problem });
  }
  return broken;
}
