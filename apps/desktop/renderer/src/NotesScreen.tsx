import { useCallback, useEffect, useRef, useState } from 'react';
import { FileText, Plus } from 'lucide-react';
import type { Api } from '@innboard/client';
import type { GmHandoutsModule, GmMapsModule, NoteIndexEntryResponse } from '@innboard/contracts';
import {
  keyMomentOf,
  NOTE_KINDS,
  orderBetween,
  setNoteField,
  sortKeyMoments,
  type NoteKind,
} from '@innboard/domain';
import { useTranslation } from '@innboard/i18n/react';
import { FolderTree } from './FolderTree.js';
import { HoverRow, NotePreviewProvider } from './NoteHover.js';
import { Button, Input, Label, Textarea } from '@innboard/ui';
import { ConfirmButton } from './ConfirmButton.js';
import { NotePreview, type NoteTarget } from './NotePreview.js';

export interface NotesScreenProps {
  /** A note the manager asked for: it opens as the page does. */
  openName?: string | undefined;
  maps: GmMapsModule | null;
  handouts: GmHandoutsModule | null;
  api: Api;
  busy: boolean;
  act(action: () => Promise<unknown>): Promise<void>;
  /** A link to a map, dungeon or handout: the console opens its own editor. */
  onOpenTarget(target: Exclude<NoteTarget, { type: 'note' }>): void;
  /** Which campaign's open folders to remember. */
  campaignId: string;
}

// The text before the caret ends in an open `[[`: what has been typed after it so far.
const OPEN_LINK = /\[\[([^[\]|\r\n]*)$/;
const MAX_SUGGESTIONS = 8;

/**
 * The notes of the open campaign (ADR-037): a tree of folders, and one note edited as Markdown source or read as a
 * Preview. Notes are the GM's alone; they come only through GM routes.
 */
export function NotesScreen({
  openName,
  maps,
  handouts,
  api,
  busy,
  act,
  onOpenTarget,
  campaignId,
}: NotesScreenProps) {
  const { t, i18n } = useTranslation(['notes', 'common']);
  const [index, setIndex] = useState<NoteIndexEntryResponse[]>([]);
  /** The note open, as last saved, and the text being typed. */
  const [open, setOpen] = useState<{ name: string; saved: string } | null>(null);
  const [draft, setDraft] = useState('');
  const [preview, setPreview] = useState(false);
  /** What the GM wanted to do while changes were unsaved; it waits for the answer. */
  const [pending, setPending] = useState<(() => void) | null>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [newKind, setNewKind] = useState<NoteKind>('free');
  const [newFolder, setNewFolder] = useState('');
  const [renameTo, setRenameTo] = useState('');
  const [moveTo, setMoveTo] = useState('');
  const area = useRef<HTMLTextAreaElement>(null);
  const dirty = open !== null && draft !== open.saved;

  const refresh = useCallback(async () => setIndex(await api.notes()), [api]);
  useEffect(() => {
    void api
      .notes()
      .then(setIndex)
      .catch(() => undefined);
  }, [api]);

  // Closing the window with changes unsaved asks first.
  useEffect(() => {
    if (!dirty) return;
    const guard = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [dirty]);

  const load = async (name: string) => {
    const note = await api.readNote(name);
    setOpen({ name: note.name, saved: note.content });
    setDraft(note.content);
    setRenameTo(note.name);
    setMoveTo(note.folder);
    setTyped(null);
  };
  useEffect(() => {
    if (openName) void act(() => load(openName));
    // Only a new request opens a note; the others are the page's own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openName]);
  /** Runs `go` now, or after the GM has answered about the unsaved changes. */
  const leaving = (go: () => void) => (dirty ? setPending(() => go) : go());
  const openNote = (name: string) => leaving(() => void act(() => load(name)));
  /** Resolves `true` only when the note was saved: `act` swallows a refusal, and the guard must not go on after one. */
  const save = async () => {
    let saved = false;
    await act(async () => {
      if (!open) return;
      await api.saveNote(open.name, draft);
      saved = true;
      setOpen({ name: open.name, saved: draft });
      await refresh();
    });
    return saved;
  };

  const entry = index.find((one) => one.name === open?.name);
  const folders = [...new Set(index.map((one) => one.folder))].sort();
  const depth = (folder: string) => (folder === '' ? 0 : folder.split('/').length);

  // `[[` autocomplete: every name a link can reach, beginning with what has been typed.
  const names = [
    ...index.flatMap((one) => [one.name, ...one.aliases]),
    ...(maps?.dungeons.flatMap((dungeon) => [
      dungeon.name,
      ...dungeon.maps.map((map) => map.name),
    ]) ?? []),
    ...(handouts?.handouts.map((handout) => handout.title) ?? []),
  ];
  const suggestions =
    typed === null
      ? []
      : [...new Set(names)]
          .filter((name) => name.toLowerCase().includes(typed.toLowerCase()))
          .slice(0, MAX_SUGGESTIONS);
  const watchTyping = (text: string, caret: number) =>
    setTyped(OPEN_LINK.exec(text.slice(0, caret))?.[1] ?? null);
  const insert = (name: string) => {
    const field = area.current;
    if (!field || typed === null) return;
    const caret = field.selectionStart;
    const from = caret - typed.length;
    const rest = draft.slice(caret);
    // A `]]` already after the caret is reused, not doubled.
    const closing = rest.startsWith(']]') ? '' : ']]';
    setDraft(draft.slice(0, from) + name + closing + rest);
    setTyped(null);
    const end = from + name.length + 2;
    requestAnimationFrame(() => {
      field.focus();
      field.setSelectionRange(end, end);
    });
  };

  /** A key moment linking the open note, in the kind's folder, ordered after the last one. */
  const startMoment = (source: string) =>
    leaving(
      () =>
        void act(async () => {
          const taken = await Promise.all(
            index.filter((one) => one.kind === 'key-moment').map((one) => api.readNote(one.name)),
          );
          const last = sortKeyMoments(taken.map((one) => keyMomentOf(one.name, one.content))).at(
            -1,
          );
          const made = await api.createNote({
            name: t('editor.momentName', { name: source }),
            kind: 'key-moment',
            language: i18n.language.startsWith('it') ? 'it' : 'en',
          });
          const ordered = setNoteField(
            made.content,
            'order',
            String(orderBetween(last?.order, undefined)),
          );
          await api.saveNote(made.name, `${ordered.trimEnd()}\n\n[[${source}]]\n`);
          await refresh();
          await load(made.name);
        }),
    );
  const follow = (target: NoteTarget) =>
    target.type === 'note' ? openNote(target.name) : leaving(() => onOpenTarget(target));
  const language = i18n.language.startsWith('it') ? 'it' : 'en';
  const create = () =>
    leaving(
      () =>
        void act(async () => {
          const note = await api.createNote({
            name: newName.trim(),
            kind: newKind,
            language,
            ...(newFolder.trim() ? { folder: newFolder.trim() } : {}),
          });
          setNewName('');
          await refresh();
          await load(note.name);
        }),
    );

  return (
    <NotePreviewProvider api={api} index={index} onOpen={openNote}>
      <main className="mx-auto flex max-w-6xl gap-6 p-8">
        <h1 className="sr-only">{t('title')}</h1>
        <FolderTree
          campaignId={campaignId}
          scope="notes"
          label={t('tree.label')}
          testId="notes-tree"
          folders={folders}
          folderLabel={(folder) =>
            folder === '' ? t('tree.top') : (folder.split('/').at(-1) ?? folder)
          }
          count={(folder) => index.filter((one) => one.folder === folder).length}
          activeFolder={entry?.folder ?? null}
          indent={(folder) => (depth(folder) > 1 ? (depth(folder) - 1) * 12 : 0)}
          header={
            <>
              <form
                className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (newName.trim()) create();
                }}
              >
                <Label htmlFor="note-new-name">{t('new.name')}</Label>
                <Input
                  id="note-new-name"
                  value={newName}
                  data-testid="note-new-name"
                  onChange={(event) => setNewName(event.target.value)}
                />
                <Label htmlFor="note-new-kind">{t('new.kind')}</Label>
                <select
                  id="note-new-kind"
                  className="min-h-11 rounded-md border border-input bg-background px-3 text-base"
                  value={newKind}
                  onChange={(event) => setNewKind(event.target.value as NoteKind)}
                >
                  {NOTE_KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {t(`kind.${kind}`)}
                    </option>
                  ))}
                </select>
                <Label htmlFor="note-new-folder">{t('new.folder')}</Label>
                <Input
                  id="note-new-folder"
                  value={newFolder}
                  placeholder={t('new.folderHelp')}
                  list="note-folders"
                  onChange={(event) => setNewFolder(event.target.value)}
                />
                <Button
                  size="touch"
                  type="submit"
                  disabled={busy || !newName.trim()}
                  data-testid="note-create"
                >
                  <Plus className="size-4" aria-hidden="true" />
                  {t('new.create')}
                </Button>
              </form>
              <datalist id="note-folders">
                {folders.map((folder) => (
                  <option key={folder} value={folder} />
                ))}
              </datalist>
            </>
          }
          empty={<p className="text-sm text-foreground-secondary">{t('tree.empty')}</p>}
          renderNotes={(folder) =>
            index
              .filter((one) => one.folder === folder)
              .map((one) => (
                <HoverRow key={one.name} name={one.name}>
                  {(hover) => (
                    <Button
                      variant="ghost"
                      className="h-auto min-h-11 min-w-0 flex-1 justify-start gap-2 whitespace-normal py-1 text-left"
                      aria-current={one.name === open?.name ? 'true' : undefined}
                      data-tree-row
                      data-testid={`note-${one.name}`}
                      onClick={() => openNote(one.name)}
                      {...hover}
                    >
                      <FileText className="size-4 shrink-0" aria-hidden="true" />
                      <span className="min-w-0 break-words">{one.name}</span>
                      <span className="ml-auto text-xs text-muted-foreground">
                        {t(`kind.${one.kind}`)}
                      </span>
                    </Button>
                  )}
                </HoverRow>
              ))
          }
        />

        <section aria-label={t('editor.label')} className="flex min-w-0 flex-1 flex-col gap-4">
          {!open || !entry ? (
            <p className="text-foreground-secondary">{t('editor.none')}</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="mr-auto truncate text-2xl font-semibold">{open.name}</h2>
                <Button
                  size="touch"
                  variant={preview ? 'outline' : 'secondary'}
                  aria-pressed={!preview}
                  onClick={() => setPreview(false)}
                >
                  {t('editor.source')}
                </Button>
                <Button
                  size="touch"
                  variant={preview ? 'secondary' : 'outline'}
                  aria-pressed={preview}
                  data-testid="note-preview-toggle"
                  onClick={() => setPreview(true)}
                >
                  {t('editor.preview')}
                </Button>
                <Button
                  size="touch"
                  disabled={busy || !dirty}
                  data-testid="note-save"
                  onClick={() => void save()}
                >
                  {t('editor.save')}
                </Button>
              </div>
              {dirty && (
                <p className="text-sm text-foreground-secondary" role="status">
                  {t('editor.unsaved')}
                </p>
              )}
              {pending && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center gap-2 rounded-lg border border-destructive p-3"
                  data-testid="note-guard"
                >
                  <span className="text-sm">{t('guard.question', { name: open.name })}</span>
                  <Button
                    size="touch"
                    disabled={busy}
                    onClick={() =>
                      void save().then((saved) => {
                        if (!saved) return;
                        pending();
                        setPending(null);
                      })
                    }
                  >
                    {t('guard.save')}
                  </Button>
                  <Button
                    size="touch"
                    variant="destructive"
                    onClick={() => {
                      setDraft(open.saved);
                      const go = pending;
                      setPending(null);
                      go();
                    }}
                  >
                    {t('guard.discard')}
                  </Button>
                  <Button size="touch" variant="outline" onClick={() => setPending(null)}>
                    {t('guard.keep')}
                  </Button>
                </div>
              )}
              {preview ? (
                <NotePreview content={draft} links={entry.links} onOpen={follow} />
              ) : (
                <div className="flex flex-col gap-1">
                  <Label htmlFor="note-source">{t('editor.sourceLabel')}</Label>
                  <Textarea
                    id="note-source"
                    ref={area}
                    rows={20}
                    className="font-mono"
                    value={draft}
                    data-testid="note-source"
                    onChange={(event) => {
                      setDraft(event.target.value);
                      watchTyping(event.target.value, event.target.selectionStart);
                    }}
                    onSelect={(event) =>
                      watchTyping(event.currentTarget.value, event.currentTarget.selectionStart)
                    }
                  />
                  {suggestions.length > 0 && (
                    <ul
                      aria-label={t('editor.suggestions')}
                      className="flex flex-wrap gap-2"
                      data-testid="note-suggestions"
                    >
                      {suggestions.map((name) => (
                        <li key={name}>
                          <Button size="touch" variant="outline" onClick={() => insert(name)}>
                            {name}
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-end gap-2">
                <div className="flex flex-col gap-1">
                  <Label htmlFor="note-rename">{t('editor.rename')}</Label>
                  <Input
                    id="note-rename"
                    value={renameTo}
                    onChange={(event) => setRenameTo(event.target.value)}
                  />
                </div>
                <Button
                  size="touch"
                  variant="outline"
                  disabled={busy || !renameTo.trim() || renameTo === open.name || dirty}
                  onClick={() =>
                    void act(async () => {
                      await api.renameNote(open.name, renameTo.trim());
                      await refresh();
                      await load(renameTo.trim());
                    })
                  }
                >
                  {t('editor.renameDo')}
                </Button>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="note-move">{t('editor.move')}</Label>
                  <Input
                    id="note-move"
                    value={moveTo}
                    list="note-folders"
                    onChange={(event) => setMoveTo(event.target.value)}
                  />
                </div>
                <Button
                  size="touch"
                  variant="outline"
                  disabled={busy || moveTo === entry.folder || dirty}
                  onClick={() =>
                    void act(async () => {
                      await api.moveNote(open.name, moveTo.trim());
                      await refresh();
                      await load(open.name);
                    })
                  }
                >
                  {t('editor.moveDo')}
                </Button>
                <Button
                  size="touch"
                  variant="outline"
                  disabled={busy}
                  data-testid="note-start-moment"
                  onClick={() => startMoment(open.name)}
                >
                  {t('editor.startMoment')}
                </Button>
                <ConfirmButton
                  label={t('editor.delete')}
                  question={t('editor.deleteQuestion', { name: open.name })}
                  disabled={busy}
                  onConfirm={() =>
                    void act(async () => {
                      await api.deleteNote(open.name);
                      setOpen(null);
                      setDraft('');
                      await refresh();
                    })
                  }
                />
              </div>
              {dirty && <p className="text-xs text-muted-foreground">{t('editor.saveFirst')}</p>}

              <section aria-label={t('backlinks.title')}>
                <h3 className="text-sm font-medium text-muted-foreground">
                  {t('backlinks.title')}
                </h3>
                {entry.backlinks.length === 0 ? (
                  <p className="text-sm text-foreground-secondary">{t('backlinks.none')}</p>
                ) : (
                  <ul className="flex flex-wrap gap-2" data-testid="note-backlinks">
                    {entry.backlinks.map((name) => (
                      <li key={name}>
                        <Button size="touch" variant="outline" onClick={() => openNote(name)}>
                          {name}
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
        </section>
      </main>
    </NotePreviewProvider>
  );
}
