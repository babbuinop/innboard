import { splitNote } from './note.js';

export interface KeyMoment {
  name: string;
  /** The in-world date, in the GM's own words. */
  when: string;
  order: number;
  /** Locked unless the file says `locked: false`. */
  locked: boolean;
}

const field = (block: string | undefined, key: string) =>
  block === undefined
    ? undefined
    : new RegExp('^' + key + ':[ \\t]*(.*?)[ \\t]*$', 'm')
        .exec(block)?.[1]
        ?.replace(/^(["'])(.*)\1$/, '$2');

/** A key moment's own fields (ADR-037). A missing or unreadable `order` is 0. */
export function keyMomentOf(name: string, content: string): KeyMoment {
  const block = splitNote(content).block;
  const raw = field(block, 'order');
  const order = Number(raw);
  return {
    name,
    when: field(block, 'when') ?? '',
    order: raw && Number.isFinite(order) ? order : 0,
    locked: field(block, 'locked') !== 'false',
  };
}

/** The timeline's order: by `order`, then by name. */
export const sortKeyMoments = (moments: KeyMoment[]): KeyMoment[] =>
  [...moments].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));

/**
 * An `order` that sorts between two neighbours (either may be missing: first or last place).
 * shortcut: two neighbours with the same order leave no gap, so the moment ties with them and falls back to name order; give the neighbours distinct orders first.
 */
export function orderBetween(before: number | undefined, after: number | undefined): number {
  if (before === undefined) return after === undefined ? 1 : after - 1;
  return after === undefined ? before + 1 : (before + after) / 2;
}

/** Sets (or, with `null`, removes) one line of the leading `---` block and leaves every other byte as written. */
export function setNoteField(text: string, key: string, value: string | null): string {
  const { block, body, head } = splitNote(text);
  if (block === undefined && value === null) return text;
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = block === undefined ? [] : block.split(/\r?\n/);
  const at = lines.findIndex((line) => line.startsWith(key + ':'));
  if (value === null) {
    if (at < 0) return text;
    lines.splice(at, 1);
  } else if (at >= 0) lines[at] = key + ': ' + value;
  else lines.push(key + ': ' + value);
  const bom = head.startsWith('\u{FEFF}') ? '\u{FEFF}' : '';
  return bom + '---' + eol + lines.join(eol) + eol + '---' + eol + body;
}
