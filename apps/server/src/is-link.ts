import { lstatSync } from 'node:fs';

/** A folder added from disk may hold links where our files go: none of them is ever followed (threat C3). */
export function isLink(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false; // not there, so not a link
  }
}
