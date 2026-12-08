import { frontmatterList, noteKey, parseLinks, type NoteSummary } from '@innboard/domain';

/** What a `[[link]]` reaches, in the order the lookup tries (ADR-037). */
export type NoteLinkTarget = { type: 'note' | 'dungeon' | 'map' | 'handout'; name: string };

export interface NoteLinkEntry {
  /** The name written between the brackets. */
  target: string;
  text?: string;
  /** `null`: nothing has this name, and the link stays as written. */
  resolved: NoteLinkTarget | null;
}

/** A note as the index knows it: derived from the files on every call, never stored (ADR-037). */
export interface NoteIndexEntry extends NoteSummary {
  aliases: string[];
  tags: string[];
  links: NoteLinkEntry[];
  /** Names of the other notes linking here, by name or alias. */
  backlinks: string[];
}

export interface NoteSource extends NoteSummary {
  content: string;
}

/** The names the campaign's other content answers to. */
export interface OtherNames {
  dungeons: string[];
  maps: string[];
  handouts: string[];
}

const firstByKey = (names: string[]) => {
  const found = new Map<string, string>();
  for (const name of names) if (!found.has(noteKey(name))) found.set(noteKey(name), name);
  return found;
};

export function buildIndex(notes: NoteSource[], others: OtherNames): NoteIndexEntry[] {
  const byName = new Map(notes.map((note) => [noteKey(note.name), note.name]));
  const aliases = new Map<string, string>();
  for (const note of notes)
    for (const alias of frontmatterList(note.content, 'aliases'))
      if (!aliases.has(noteKey(alias))) aliases.set(noteKey(alias), note.name);
  const others3 = [
    ['dungeon', firstByKey(others.dungeons)],
    ['map', firstByKey(others.maps)],
    ['handout', firstByKey(others.handouts)],
  ] as const;

  const resolve = (target: string): NoteLinkTarget | null => {
    const key = noteKey(target);
    const note = byName.get(key) ?? aliases.get(key);
    if (note) return { type: 'note', name: note };
    for (const [type, names] of others3) {
      const name = names.get(key);
      if (name) return { type, name };
    }
    return null;
  };

  const backlinks = new Map<string, Set<string>>();
  const entries = notes.map((note): NoteIndexEntry => {
    const links = parseLinks(note.content).map(({ target, text }) => ({
      target,
      ...(text === undefined ? {} : { text }),
      resolved: resolve(target),
    }));
    for (const link of links)
      if (link.resolved?.type === 'note' && link.resolved.name !== note.name) {
        const from = backlinks.get(link.resolved.name) ?? new Set<string>();
        backlinks.set(link.resolved.name, from.add(note.name));
      }
    return {
      name: note.name,
      folder: note.folder,
      kind: note.kind,
      aliases: frontmatterList(note.content, 'aliases'),
      tags: frontmatterList(note.content, 'tags'),
      links,
      backlinks: [],
    };
  });
  for (const entry of entries) entry.backlinks = [...(backlinks.get(entry.name) ?? [])].sort();
  return entries;
}

/** Notes whose name, alias, tag or text contains `query` (case and Unicode form aside). An empty query finds all. */
export function searchNotes(
  entries: NoteIndexEntry[],
  texts: Map<string, string>,
  query: string,
): NoteIndexEntry[] {
  const wanted = noteKey(query.trim());
  if (!wanted) return entries;
  return entries.filter((entry) =>
    [entry.name, ...entry.aliases, ...entry.tags, texts.get(entry.name) ?? ''].some((text) =>
      noteKey(text).includes(wanted),
    ),
  );
}
