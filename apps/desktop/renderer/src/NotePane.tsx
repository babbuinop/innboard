import { useEffect, useState } from 'react';
import type { Api } from '@innboard/client';
import type { NoteIndexEntryResponse, NoteResponse } from '@innboard/contracts';
import { useTranslation } from '@innboard/i18n/react';
import { Button, Input } from '@innboard/ui';
import { NotePreview, type NoteTarget } from './NotePreview.js';

/**
 * One note, read-only, as the Preview shows it (spec 0.9, "The Session-mode panes"). Which note is the console's
 * (`name`), set by a link or by a pick from the search here (`onPick`).
 */
export function NotePane({
  api,
  name,
  onOpen,
  onPick,
}: {
  api: Api;
  name: string | null;
  onOpen(target: NoteTarget): void;
  onPick(name: string): void;
}) {
  const { t } = useTranslation('notes');
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<NoteIndexEntryResponse[]>([]);
  /** `null` for `note`: it is gone. */
  const [read, setRead] = useState<{
    name: string;
    note: NoteResponse | null;
    links: NoteIndexEntryResponse['links'];
  } | null>(null);

  const searching = query.trim();
  useEffect(() => {
    if (!searching) return;
    let alive = true;
    api.notes(searching).then(
      (list) => alive && setFound(list),
      () => alive && setFound([]),
    );
    return () => {
      alive = false;
    };
  }, [api, searching]);

  useEffect(() => {
    if (!name) return;
    let alive = true;
    Promise.all([api.readNote(name), api.notes()]).then(
      ([note, list]) =>
        alive &&
        setRead({ name, note, links: list.find((entry) => entry.name === name)?.links ?? [] }),
      () => alive && setRead({ name, note: null, links: [] }),
    );
    return () => {
      alive = false;
    };
  }, [api, name]);

  return (
    <div className="flex flex-col gap-3 p-3" data-testid="note-pane">
      <Input
        className="h-11"
        type="search"
        aria-label={t('pane.search')}
        placeholder={t('pane.search')}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {searching ? (
        <ul className="flex flex-col gap-1">
          {found.length === 0 && (
            <li className="text-sm text-foreground-secondary">{t('pane.searchNone')}</li>
          )}
          {found.map((entry) => (
            <li key={entry.name}>
              <Button
                variant="ghost"
                className="h-11 w-full justify-start"
                onClick={() => {
                  setQuery('');
                  onPick(entry.name);
                }}
              >
                {entry.name}
              </Button>
            </li>
          ))}
        </ul>
      ) : !name ? (
        <p className="text-sm text-foreground-secondary">{t('pane.nothing')}</p>
      ) : read?.name !== name ? null : read.note ? (
        <>
          <h2 className="text-lg font-semibold">{read.note.name}</h2>
          <NotePreview content={read.note.content} links={read.links} onOpen={onOpen} />
        </>
      ) : (
        <p className="text-sm text-foreground-secondary">{t('pane.missing')}</p>
      )}
    </div>
  );
}
