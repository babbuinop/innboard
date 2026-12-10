import { use, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Eye } from 'lucide-react';
import type { Api } from '@innboard/client';
import type { NoteIndexEntryResponse, NoteResponse } from '@innboard/contracts';
import { splitNote } from '@innboard/domain';
import { useTranslation } from '@innboard/i18n/react';
import { Button } from '@innboard/ui';
import { Shape } from './GraphShape.js';
import { NotePreview } from './NotePreview.js';
import { Context, useNoteHover, type Controller, type HoverProps } from './noteHoverContext.js';

/** Moving across a tree must not flash cards; leaving gets a grace so the pointer can reach the card. */
export const OPEN_DELAY_MS = 300;
export const CLOSE_DELAY_MS = 150;
const CARD_WIDTH = 320; // w-80
const CARD_MAX_HEIGHT = 384; // max-h-96
const MARGIN = 8;
const PREVIEW_LINES = 10;

/** The small button a touch screen has instead of hover. */
export function PreviewButton({ name }: { name: string }) {
  const { t } = useTranslation('notes');
  const controller = use(Context);
  if (!controller?.index.some((one) => one.name === name)) return null;
  return (
    <Button
      variant="ghost"
      size="touch"
      className="size-11 shrink-0 p-0"
      aria-label={t('hover.show', { name })}
      data-preview-trigger
      data-testid={`preview-button-${name}`}
      onClick={(event) => controller.toggle(name, event.currentTarget)}
    >
      <Eye className="size-4" aria-hidden="true" />
    </Button>
  );
}

/** A tree row and its touch button: `children` gets the hover props to spread on the row's control. */
export function HoverRow({
  name,
  children,
}: {
  name: string;
  children(hover: Partial<HoverProps>): ReactNode;
}) {
  const hover = useNoteHover();
  return (
    <li className="flex items-center">
      {children(hover(name))}
      <PreviewButton name={name} />
    </li>
  );
}

const focusVisible = (element: Element) => {
  try {
    return element.matches(':focus-visible');
  } catch {
    return true; // an engine without the selector: keyboard focus is the only focus we know
  }
};

interface Shown {
  name: string;
  rect: DOMRect;
}

/**
 * Previews of the notes the console lists (a tree row, a graph node, a link): hover after a short delay, keyboard focus
 * or a button on touch; Escape, blur and leaving close it. A note is read once per index (a page that loads a new
 * index renews it) and shown as text. The card shows the GM's own text, secrets included: never put this provider on
 * a table, tablet or phone view.
 */
export function NotePreviewProvider({
  api,
  index,
  onOpen,
  children,
}: {
  api: Api;
  index: NoteIndexEntryResponse[];
  /** Opens the note the card is about. */
  onOpen(name: string): void;
  children: ReactNode;
}) {
  const [shown, setShown] = useState<Shown | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const card = useRef<HTMLDivElement>(null);
  // A new index is a note change from the snapshot: what was read is read again.
  const cache = useMemo(() => new Map<string, Promise<NoteResponse>>(), [index]); // eslint-disable-line react-hooks/exhaustive-deps
  const known = (name: string | null): name is string =>
    name !== null && index.some((one) => one.name === name);

  const later = (ms: number, then: () => void) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(then, ms);
  };
  const close = (ms = CLOSE_DELAY_MS) => later(ms, () => setShown(null));
  useEffect(() => () => clearTimeout(timer.current), []);

  useEffect(() => {
    if (!shown) return;
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShown(null);
    };
    const outside = (event: globalThis.PointerEvent) => {
      const at = event.target as Element;
      if (!card.current?.contains(at) && !at.closest('[data-preview-trigger]')) setShown(null);
    };
    document.addEventListener('keydown', key);
    document.addEventListener('pointerdown', outside);
    return () => {
      document.removeEventListener('keydown', key);
      document.removeEventListener('pointerdown', outside);
    };
  }, [shown]);

  const controller: Controller = {
    index,
    hover: (name) =>
      known(name)
        ? {
            onPointerEnter: (event) => {
              const anchor = event.currentTarget;
              if (event.pointerType === 'touch') return;
              later(OPEN_DELAY_MS, () => setShown({ name, rect: anchor.getBoundingClientRect() }));
            },
            onPointerLeave: () => close(),
            onFocus: (event) => {
              const anchor = event.currentTarget;
              // A mouse press focuses a row too; only keyboard focus opens the card.
              if (!focusVisible(anchor)) return;
              later(0, () => setShown({ name, rect: anchor.getBoundingClientRect() }));
            },
            onBlur: (event) => {
              if (!card.current?.contains(event.relatedTarget as Node | null)) close(0);
            },
          }
        : {},
    toggle: (name, anchor) => {
      clearTimeout(timer.current);
      setShown((old) =>
        old?.name === name ? null : { name, rect: anchor.getBoundingClientRect() },
      );
    },
  };

  const entry = shown ? index.find((one) => one.name === shown.name) : undefined;
  const left = shown
    ? shown.rect.right + MARGIN + CARD_WIDTH <= window.innerWidth
      ? shown.rect.right + MARGIN
      : Math.max(MARGIN, shown.rect.left - MARGIN - CARD_WIDTH)
    : 0;
  const top = shown
    ? Math.max(MARGIN, Math.min(shown.rect.top, window.innerHeight - MARGIN - CARD_MAX_HEIGHT))
    : 0;
  return (
    <Context value={controller}>
      {children}
      {shown &&
        entry &&
        createPortal(
          <div
            ref={card}
            role="region"
            aria-label={entry.name}
            data-testid="note-hover-card"
            style={{ position: 'fixed', left, top, width: CARD_WIDTH, maxHeight: CARD_MAX_HEIGHT }}
            className="z-50 flex flex-col gap-2 overflow-hidden rounded-lg border border-border bg-popover p-3 text-popover-foreground shadow-lg"
            onPointerEnter={() => clearTimeout(timer.current)}
            onPointerLeave={() => close()}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) close(0);
            }}
          >
            <Card
              entry={entry}
              api={api}
              cache={cache}
              onOpen={(name) => {
                setShown(null);
                onOpen(name);
              }}
            />
          </div>,
          document.body,
        )}
    </Context>
  );
}

function Card({
  entry,
  api,
  cache,
  onOpen,
}: {
  entry: NoteIndexEntryResponse;
  api: Api;
  cache: Map<string, Promise<NoteResponse>>;
  onOpen(name: string): void;
}) {
  const { t } = useTranslation('notes');
  const [loaded, setLoaded] = useState<{
    entry: NoteIndexEntryResponse;
    text: string | null;
  } | null>(null);
  // A new index brings new entries, so an open card reads again; otherwise the cache answers without a request.
  useEffect(() => {
    let alive = true;
    let note = cache.get(entry.name);
    if (!note) {
      note = api.readNote(entry.name);
      cache.set(entry.name, note);
      note.catch(() => cache.delete(entry.name));
    }
    note.then(
      (read) =>
        alive &&
        setLoaded({
          entry,
          text: splitNote(read.content).body.split(/\r?\n/).slice(0, PREVIEW_LINES).join('\n'),
        }),
      () => alive && setLoaded({ entry, text: null }),
    );
    return () => {
      alive = false;
    };
  }, [entry, api, cache]);
  const text = loaded?.entry === entry ? loaded.text : undefined;
  return (
    // The card's own links open notes but raise no second card.
    <Context value={null}>
      <h3 className="break-words text-base font-semibold">{entry.name}</h3>
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <svg viewBox="-16 -16 32 32" className="size-4 text-foreground" aria-hidden="true">
          <Shape kind={entry.kind} fill="none" />
        </svg>
        {t(`kind.${entry.kind}`)} · {entry.folder === '' ? t('tree.top') : entry.folder} ·{' '}
        {t('hover.links', { count: entry.backlinks.length })}
      </p>
      <div className="min-h-0 flex-1 overflow-hidden text-sm" data-testid="note-hover-text">
        {text === undefined ? (
          <p className="text-foreground-secondary" role="status">
            {t('hover.loading')}
          </p>
        ) : text === null ? (
          <p className="text-foreground-secondary" role="alert">
            {t('hover.failed')}
          </p>
        ) : (
          <NotePreview
            content={text}
            links={entry.links}
            onOpen={(target) => target.type === 'note' && onOpen(target.name)}
          />
        )}
      </div>
      <Button size="touch" onClick={() => onOpen(entry.name)} data-testid="note-hover-open">
        {t('hover.open')}
      </Button>
    </Context>
  );
}
