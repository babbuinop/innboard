import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  FolderOpen,
  Library,
  Map as MapIcon,
  Menu,
  NotebookText,
  History,
  Network,
  PencilRuler,
  Play,
  ScrollText,
  Settings,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import { useTranslation } from '@innboard/i18n/react';
import { Button, cn } from '@innboard/ui';

/** The pages the GM prepares on (DESIGN_SYSTEM §8.1). */
export type PlanningPage =
  | 'library'
  | 'manager'
  | 'campaign'
  | 'maps'
  | 'charactersTokens'
  | 'handouts'
  | 'notes'
  | 'sessions'
  | 'settings';

export type ConsolePage = PlanningPage | 'session';

export interface RailProps {
  page: ConsolePage;
  campaignOpen: boolean;
  sessionLive: boolean;
  /** Whether the Session item can start a session now. While one runs it always leads to it. */
  canStart: boolean;
  /** The element that says why a session cannot be started, when one does. */
  startReasonId?: string;
  onPage(page: PlanningPage): void;
  /** Back to Planning, on the page last seen there. */
  onPlanning(): void;
  /** To the running session; while none runs, starts one. */
  onSession(): void;
}

/**
 * The console's left icon rail (DESIGN_SYSTEM §8.1): 64 px wide and always there, with every item a 48 px target.
 * The menu button opens the labels over the content; choosing an item, or a tap outside, closes them.
 */
function ConsoleRail({
  page,
  campaignOpen,
  sessionLive,
  canStart,
  startReasonId,
  onPage,
  onPlanning,
  onSession,
  open,
  setOpen,
}: RailProps & { open: boolean; setOpen(open: boolean): void }) {
  /** In Session mode there is no rail: only the menu button floats over the map, until it opens the rail. */
  const floating = page === 'session';
  const bare = floating && !open;
  const { t } = useTranslation([
    'common',
    'campaigns',
    'maps',
    'tokens',
    'handouts',
    'notes',
    'sessions',
  ]);
  const menu = useRef<HTMLButtonElement>(null);

  // Closing without choosing puts the focus back where the labels were opened from.
  const dismiss = useCallback(() => {
    setOpen(false);
    menu.current?.focus();
  }, [setOpen]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismiss();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, dismiss]);

  const item = ({
    id,
    label,
    Icon,
    current,
    onChoose,
    disabled = false,
    live = false,
    describedBy,
  }: {
    id: string;
    label: string;
    Icon: LucideIcon;
    current?: 'page' | 'true';
    onChoose(): void;
    disabled?: boolean;
    live?: boolean;
    describedBy?: string;
  }) => (
    <Button
      variant="ghost"
      className={cn(
        'relative h-12 shrink-0 text-base',
        open ? 'w-full justify-start gap-3 px-3' : 'w-12 px-0',
        current && 'bg-secondary',
      )}
      data-testid={`nav-${id}`}
      aria-label={label}
      aria-current={current}
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={() => {
        setOpen(false);
        onChoose();
      }}
    >
      <Icon className="size-5" aria-hidden="true" />
      {open && <span className="truncate">{label}</span>}
      {live && (
        <span
          className="absolute right-2 top-2 size-2 rounded-full bg-success"
          data-testid="nav-session-live"
          aria-hidden="true"
        />
      )}
    </Button>
  );

  const planningItem = (id: PlanningPage, label: string, Icon: LucideIcon) =>
    item({
      id,
      label,
      Icon,
      current: page === id ? 'page' : undefined,
      onChoose: () => onPage(id),
    });

  /** Everything under the menu button. */
  const items = (
    <>
      {item({
        id: 'planning',
        label: t('nav.planning'),
        Icon: PencilRuler,
        current: page === 'session' ? undefined : 'true',
        onChoose: onPlanning,
      })}
      {item({
        id: 'session',
        label: sessionLive ? t('nav.sessionLive') : t('nav.sessionStart'),
        Icon: Play,
        current: page === 'session' ? 'page' : undefined,
        onChoose: onSession,
        disabled: !sessionLive && !canStart,
        live: sessionLive,
        describedBy: startReasonId,
      })}
      <hr className="my-1 w-full border-border" />
      {planningItem('library', t('nav.library'), Library)}
      {campaignOpen && (
        <>
          {planningItem('manager', t('notes:manager.title'), Network)}
          {planningItem('campaign', t('nav.campaign'), FolderOpen)}
          <div
            role="group"
            aria-label={t('campaigns:studio.title')}
            className={cn('flex flex-col gap-1', !open && 'items-center')}
          >
            {planningItem('maps', t('maps:open'), MapIcon)}
            {planningItem('charactersTokens', t('tokens:open'), UserRound)}
            {planningItem('handouts', t('handouts:open'), ScrollText)}
            {planningItem('notes', t('notes:open'), NotebookText)}
            {planningItem('sessions', t('sessions:open'), History)}
          </div>
        </>
      )}
      <div className="flex-1" />
      {planningItem('settings', t('nav.settings'), Settings)}
    </>
  );

  return (
    <>
      {/* Holds the rail's place, so the content does not move under the overlay. */}
      {open && !floating && <div className="w-16 shrink-0" aria-hidden="true" />}
      {open && (
        <button
          type="button"
          tabIndex={-1}
          data-testid="nav-outside"
          aria-label={t('nav.closeMenu')}
          className="fixed inset-0 z-50 cursor-pointer bg-background/60"
          onClick={dismiss}
        />
      )}
      {/* The same element closed or open, so the focus comes back to the menu button it left. */}
      <nav
        role={bare ? 'presentation' : undefined}
        aria-label={bare ? undefined : t('nav.rail')}
        data-state={open ? 'open' : 'closed'}
        data-rail
        className={cn(
          'flex flex-col gap-1',
          bare
            ? 'absolute left-4 top-4 z-30 rounded-xl border border-border bg-card p-1 shadow-lg'
            : 'overflow-y-auto border-r border-border bg-card py-2',
          open && 'absolute inset-y-0 left-0 z-60 w-64 px-2 shadow-lg',
          !open && !floating && 'w-16 shrink-0 items-center',
        )}
      >
        <Button
          ref={menu}
          variant="ghost"
          className={cn('h-12 w-12 shrink-0 px-0', open && 'self-start')}
          data-testid="nav-menu"
          aria-label={t('nav.menu')}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <Menu className="size-5" aria-hidden="true" />
        </Button>
        {!bare && items}
      </nav>
    </>
  );
}

/**
 * The frame around the console's pages. In Planning: the rail, a top bar with the actions that are always at hand,
 * and the page, which scrolls on its own. In Session mode the page is the whole window, under the menu button.
 */
export function ConsoleFrame({
  actions,
  notices,
  corner,
  children,
  ...rail
}: RailProps & {
  /** What the top bar carries, after the name of the mode. */
  actions: ReactNode;
  /** What went wrong, shown under the top bar so it is in sight wherever the page is scrolled. */
  notices: ReactNode;
  /** Merlin's hat, in the bottom-right corner of every page. */
  corner: ReactNode;
  children: ReactNode;
}) {
  const { t } = useTranslation('common');
  /** Whether the rail's labels are open over the page. */
  const [open, setOpen] = useState(false);
  const session = rail.page === 'session';
  return (
    <div className={cn('relative flex h-dvh', session && 'overflow-hidden')}>
      <ConsoleRail {...rail} open={open} setOpen={setOpen} />
      {/* Under the open labels nothing can be reached, by Tab or by a screen reader. */}
      <div className="flex min-w-0 flex-1 flex-col" data-testid="console-page" inert={open}>
        {session ? (
          // Under the session controls, over the map: what went wrong is seen wherever the panes are.
          <div className="pointer-events-none absolute inset-x-0 top-20 z-40 flex flex-col items-center *:pointer-events-auto">
            {notices}
          </div>
        ) : (
          <>
            <header
              className="flex flex-wrap items-center gap-3 border-b border-border px-6 py-2"
              data-testid="console-topbar"
            >
              <p className="text-sm text-muted-foreground" data-testid="console-mode">
                {t('nav.planning')}
              </p>
              <div className="ml-auto flex flex-wrap items-center justify-end gap-2">{actions}</div>
            </header>
            {notices}
          </>
        )}
        {/* Before the page, so a session pane on the same layer covers the hat, never the other way round. */}
        {corner}
        {/* Keyed by page, so a page opens at its top and not where the last one was left. The bottom padding in
            Planning keeps the end of every page clear of the hat. */}
        <div
          key={rail.page}
          className={cn('min-h-0 flex-1', session ? 'relative' : 'overflow-y-auto pb-16')}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
