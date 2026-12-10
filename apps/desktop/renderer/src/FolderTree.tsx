import { useId, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ChevronRight, Folder, FolderOpen, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useTranslation } from '@innboard/i18n/react';
import { Button } from '@innboard/ui';

export interface FolderTreeProps {
  /** Open folders are remembered per campaign and per page, on this device. */
  campaignId: string;
  scope: string;
  label: string;
  testId: string;
  /** The tour's anchor (`data-tour`), where it points at this tree. */
  tour?: string;
  /** Sorted; `''` is the top level. */
  folders: string[];
  folderLabel(folder: string): string;
  count(folder: string): number;
  /** The folder holding the focused note: it opens by itself. */
  activeFolder: string | null;
  /** The `<li>` rows of one folder. Each focusable control in them carries `data-tree-row`. */
  renderNotes(folder: string): ReactNode;
  indent?(folder: string): number;
  /** Shown above the folders while the column is open. */
  header?: ReactNode;
  empty?: ReactNode;
}

interface Saved {
  open: string[];
  rail: boolean;
}

const key = (campaignId: string, scope: string) => `innboard.desktop.tree.${scope}.${campaignId}`;

function read(storageKey: string): Saved {
  try {
    const saved = JSON.parse(
      window.localStorage.getItem(storageKey) ?? 'null',
    ) as Partial<Saved> | null;
    return {
      open: Array.isArray(saved?.open) ? saved.open.filter((one) => typeof one === 'string') : [],
      rail: saved?.rail === true,
    };
  } catch {
    return { open: [], rail: false };
  }
}

/**
 * A folder tree that starts collapsed (a disclosure list: each folder is a button with `aria-expanded`) and can shrink
 * to a rail of folder icons. Click, tap, focus and keys always work; hover only adds a peek on the rail.
 */
export function FolderTree(props: FolderTreeProps) {
  const { campaignId, scope, folders, activeFolder } = props;
  const { t } = useTranslation('notes');
  const storageKey = key(campaignId, scope);
  const [saved, setSaved] = useState(() => read(storageKey));
  const [peek, setPeek] = useState(false);
  const panel = useId();

  const save = (next: Saved) => {
    setSaved(next);
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      /* The tree just opens as it started next time. */
    }
  };
  const toggle = (folder: string, now = !saved.open.includes(folder)) =>
    save({
      ...saved,
      open: now
        ? [...new Set([...saved.open, folder])]
        : saved.open.filter((one) => one !== folder),
    });

  // A new focused folder opens by itself (adjusted while rendering); the GM may close it again.
  const [seenActive, setSeenActive] = useState<string | null>(null);
  if (activeFolder !== seenActive) {
    setSeenActive(activeFolder);
    // Not persisted: it is not the GM's choice, so it must not outlive the focus.
    if (activeFolder !== null && !saved.open.includes(activeFolder))
      setSaved({ ...saved, open: [...saved.open, activeFolder] });
  }

  const rail = saved.rail && !peek;
  const rows = (root: HTMLElement) =>
    [...root.querySelectorAll<HTMLElement>('[data-tree-row]')].filter(
      (row) => row.closest('[data-folder-open="false"]') === null,
    );
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const all = rows(event.currentTarget);
    const at = all.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    event.preventDefault();
    const to =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? all.length - 1
          : at + (event.key === 'ArrowDown' ? 1 : -1);
    all[Math.min(all.length - 1, Math.max(0, to))]?.focus();
  };

  return (
    <div
      className={`relative shrink-0 ${saved.rail ? 'w-14' : ''}`}
      onPointerEnter={(event) => saved.rail && event.pointerType === 'mouse' && setPeek(true)}
      onPointerLeave={() => setPeek(false)}
      onFocus={() => saved.rail && setPeek(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setPeek(false);
      }}
    >
      <nav
        aria-label={props.label}
        id={panel}
        data-testid={props.testId}
        data-tour={props.tour}
        data-rail={rail ? 'true' : 'false'}
        onKeyDown={onKeyDown}
        className={`flex flex-col gap-2 overflow-y-auto border-r border-border bg-background p-2 ${
          saved.rail
            ? peek
              ? 'absolute left-0 top-0 z-20 h-full w-64 shadow-lg'
              : 'h-full w-14 items-center'
            : 'h-full w-52 lg:w-64'
        }`}
      >
        <Button
          size="touch"
          variant="ghost"
          className={rail ? 'w-11 px-0' : 'self-end'}
          aria-expanded={!saved.rail}
          aria-label={saved.rail ? t('tree.expand') : t('tree.collapse')}
          data-tree-row
          data-testid={`${props.testId}-rail`}
          onClick={() => {
            setPeek(false);
            save({ ...saved, rail: !saved.rail });
          }}
        >
          {saved.rail ? (
            <PanelLeftOpen className="size-4" aria-hidden="true" />
          ) : (
            <PanelLeftClose className="size-4" aria-hidden="true" />
          )}
        </Button>
        {!rail && props.header}
        {!rail && folders.length === 0 && props.empty}
        {folders.map((folder, at) => {
          const open = saved.open.includes(folder);
          const name = props.folderLabel(folder);
          const list = `${panel}-${at}`;
          return (
            <section
              key={folder}
              style={rail ? undefined : { marginLeft: props.indent?.(folder) ?? 0 }}
            >
              <Button
                variant="ghost"
                className={
                  rail
                    ? 'w-11 px-0'
                    : 'h-auto min-h-11 w-full justify-start gap-1 whitespace-normal py-1 text-left text-foreground-secondary'
                }
                aria-expanded={open}
                aria-label={rail ? name : undefined}
                title={rail ? name : undefined}
                data-tree-row
                data-testid={`${props.testId}-folder-${folder}`}
                onClick={() => {
                  if (saved.rail) {
                    setPeek(false);
                    save({ open: [...new Set([...saved.open, folder])], rail: false });
                  } else toggle(folder);
                }}
              >
                {rail ? (
                  <Folder className="size-4" aria-hidden="true" />
                ) : (
                  <>
                    <ChevronRight
                      className={`size-4 shrink-0 motion-safe:transition-transform motion-safe:duration-150 ${open ? 'rotate-90' : ''}`}
                      aria-hidden="true"
                    />
                    {open ? (
                      <FolderOpen className="size-4 shrink-0" aria-hidden="true" />
                    ) : (
                      <Folder className="size-4 shrink-0" aria-hidden="true" />
                    )}
                    <span className="min-w-0 break-words">{name}</span>
                    <span className="ml-auto text-xs text-muted-foreground">
                      {props.count(folder)}
                    </span>
                  </>
                )}
              </Button>
              {!rail && (
                <div
                  id={list}
                  data-folder-open={open ? 'true' : 'false'}
                  style={{ gridTemplateRows: open ? '1fr' : '0fr' }}
                  className={`grid ease-out motion-safe:transition-all motion-safe:duration-150 ${
                    open ? 'opacity-100' : 'invisible opacity-0'
                  }`}
                >
                  <ul className="min-h-0 overflow-hidden">{props.renderNotes(folder)}</ul>
                </div>
              )}
            </section>
          );
        })}
      </nav>
    </div>
  );
}
