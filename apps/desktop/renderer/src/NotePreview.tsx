import type { ReactNode } from 'react';
import type { NoteIndexEntryResponse } from '@innboard/contracts';
import { noteKindOf, splitNote } from '@innboard/domain';
import { useTranslation } from '@innboard/i18n/react';
import { useNoteHover } from './noteHoverContext.js';

export type NoteTarget = NonNullable<NoteIndexEntryResponse['links'][number]['resolved']>;

const LINK = /\[\[([^[\]|\r\n]+)(?:\|([^[\]\r\n]*))?\]\]/g;
const unquote = (value: string) => value.trim().replace(/^(["'])(.*)\1$/, '$2');
const HEADING_SIZE = ['text-2xl', 'text-xl', 'text-lg'];

/** An enemy's `stats`: free name-and-value pairs, written `- {name: HP, value: 11}` or as two lines. Odd input reads as none. */
export function statsOf(content: string): { name: string; value: string }[] {
  const lines = (splitNote(content).block ?? '').split(/\r?\n/);
  const start = lines.findIndex((line) => /^stats:/.test(line));
  const stats: { name: string; value: string }[] = [];
  if (start < 0) return stats;
  for (const line of lines.slice(start + 1)) {
    const flow = /^\s*-\s*\{\s*name:\s*(.*?)\s*,\s*value:\s*(.*?)\s*\}\s*$/.exec(line);
    const name = /^\s*-\s*name:\s*(.*)$/.exec(line)?.[1];
    const value = /^\s+value:\s*(.*)$/.exec(line)?.[1];
    if (flow) stats.push({ name: unquote(flow[1]!), value: unquote(flow[2]!) });
    else if (name !== undefined) stats.push({ name: unquote(name), value: '' });
    else if (value !== undefined && stats.length) stats[stats.length - 1]!.value = unquote(value);
    else if (/^\S/.test(line)) break;
  }
  return stats;
}

/**
 * A note read as a page: headings, lists, paragraphs and its links, all inserted as text. A resolved link opens what
 * it points to; an unresolved one is dashed and says so, so colour is not the only sign.
 */
export function NotePreview({
  content,
  links,
  onOpen,
}: {
  content: string;
  links: NoteIndexEntryResponse['links'];
  onOpen(target: NoteTarget): void;
}) {
  const { t } = useTranslation('notes');
  const hover = useNoteHover();
  const inline = (line: string): ReactNode[] => {
    const parts: ReactNode[] = [];
    let last = 0;
    for (const found of line.matchAll(LINK)) {
      parts.push(line.slice(last, found.index));
      const target = found[1]!.trim();
      const shown = found[2] ?? target;
      const resolved = links.find((link) => link.target === target)?.resolved ?? null;
      parts.push(
        resolved ? (
          <button
            key={found.index}
            type="button"
            className="min-h-11 text-primary underline"
            onClick={() => onOpen(resolved)}
            {...hover(resolved.type === 'note' ? resolved.name : null)}
          >
            {shown}
          </button>
        ) : (
          <span
            key={found.index}
            className="border-b border-dashed border-muted-foreground text-muted-foreground"
          >
            {shown}
            <span className="sr-only"> ({t('preview.unresolved')})</span>
          </span>
        ),
      );
      last = found.index + found[0].length;
    }
    parts.push(line.slice(last));
    return parts;
  };

  const blocks: ReactNode[] = [];
  let items: ReactNode[] = [];
  const closeList = () => {
    if (items.length)
      blocks.push(
        <ul key={`ul${blocks.length}`} className="list-disc pl-6">
          {items}
        </ul>,
      );
    items = [];
  };
  for (const [index, line] of splitNote(content).body.split(/\r?\n/).entries()) {
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    const item = /^\s*[-*]\s+(.*)$/.exec(line);
    if (item) {
      items.push(<li key={index}>{inline(item[1]!)}</li>);
      continue;
    }
    closeList();
    if (heading)
      blocks.push(
        <p
          key={index}
          role="heading"
          aria-level={heading[1]!.length}
          className={`font-semibold ${HEADING_SIZE[heading[1]!.length - 1]}`}
        >
          {inline(heading[2]!)}
        </p>,
      );
    else if (line.trim()) blocks.push(<p key={index}>{inline(line)}</p>);
  }
  closeList();

  const stats = noteKindOf(content) === 'enemy' ? statsOf(content) : [];
  return (
    <div className="flex flex-col gap-2" data-testid="note-preview">
      {stats.length > 0 && (
        <dl
          className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-lg border border-border bg-card p-3"
          data-testid="note-stats"
        >
          {stats.map((stat, index) => (
            <div key={index} className="contents">
              <dt className="font-medium">{stat.name}</dt>
              <dd>{stat.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {blocks}
    </div>
  );
}
