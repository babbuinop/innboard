import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * The GM's pane layout (DESIGN_SYSTEM §9.4.1) is one small file in the application's own folder: it belongs to the
 * installation, not to a campaign. The main process only keeps the text; the page decides what it means.
 */

/** A layout is a few hundred bytes; anything past this is not one. */
export const LAYOUT_FILE_LIMIT = 16 * 1024;

/** The kept text, or `null` when there is none, it is too large, or it cannot be read. */
export function readLayoutFile(path: string): string | null {
  try {
    if (statSync(path).size > LAYOUT_FILE_LIMIT) return null;
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

/** Written whole or not at all: a quit in the middle leaves the previous layout, never half of the new one. */
export function writeLayoutFile(path: string, text: string): void {
  if (Buffer.byteLength(text) > LAYOUT_FILE_LIMIT) throw new Error('The layout is too large.');
  mkdirSync(dirname(path), { recursive: true });
  const partial = `${path}.tmp`;
  writeFileSync(partial, text);
  renameSync(partial, path);
}
