import { noteKey, splitNote } from './note.js';

/** A `[[target]]` or `[[target|shown text]]` in a note's body (ADR-037). The frontmatter holds no links. */
export interface NoteLinkText {
  target: string;
  text?: string;
}

// No brackets, bars or line breaks inside, so a link never spans two lines or swallows a neighbour.
const LINK = /\[\[([^[\]|\r\n]+)(?:\|([^[\]\r\n]*))?\]\]/g;

export function parseLinks(content: string): NoteLinkText[] {
  const links: NoteLinkText[] = [];
  for (const found of splitNote(content).body.matchAll(LINK)) {
    const target = found[1]!.trim();
    if (target) links.push(found[2] === undefined ? { target } : { target, text: found[2] });
  }
  return links;
}

/**
 * `content` with every link to the note called `from` (same case rule as names) pointing at `to`, shown text kept.
 * A link written to an alias has another target and is left alone. Returns the same string when nothing changed.
 */
export function rewriteLinks(content: string, from: string, to: string): string {
  const { head, body } = splitNote(content);
  const key = noteKey(from);
  const next = body.replace(LINK, (whole, target: string, text?: string) =>
    noteKey(target.trim()) === key ? `[[${to}${text === undefined ? '' : `|${text}`}]]` : whole,
  );
  return next === body ? content : head + next;
}

const unquote = (value: string) => value.trim().replace(/^(["'])(.*)\1$/, '$2');

/** A frontmatter list (`aliases`, `tags`) written inline (`[a, b]`) or as `- a` lines. Anything odd reads as empty. */
export function frontmatterList(content: string, field: string): string[] {
  const block = splitNote(content).block;
  const line = block === undefined ? null : new RegExp(`^${field}:[ \\t]*(.*)$`, 'm').exec(block);
  if (block === undefined || !line) return [];
  const inline = line[1]!.trim();
  let items: string[];
  if (inline.startsWith('[')) items = inline.replace(/^\[|\][ \t]*$/g, '').split(',');
  else if (inline) items = [inline];
  else {
    items = [];
    for (const next of block
      .slice(line.index + line[0].length)
      .split(/\r?\n/)
      .slice(1)) {
      const item = /^[ \t]*-[ \t]+(.*)$/.exec(next)?.[1];
      if (item === undefined) break;
      items.push(item);
    }
  }
  return items.map(unquote).filter(Boolean);
}
