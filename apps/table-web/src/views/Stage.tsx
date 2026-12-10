import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import type { ConnectionStatus } from '@innboard/client';
import type { PhoneHandout, TableMap, TableToken } from '@innboard/contracts';
import type { createMapView } from '@innboard/map-engine';
import { useTranslation } from '@innboard/i18n/react';
import { Button, cn, MapStage, type MapStageHandle, type MapStageProps } from '@innboard/ui';
import { Map as MapIcon, Maximize } from 'lucide-react';
import { ConnectionBadge } from './ConnectionBadge.js';
import { IdleScreen, type IdleScreenProps } from './IdleScreen.js';
import { ScreenHandout } from './ShownHandout.js';
import { ThemeButton } from './ThemeButton.js';

/** How long a new map's caption stays as a title card before it settles into the banner. */
const TITLE_CARD_MS = 3000;
/** What is behind the title card or a handout: still in view, but not to be read. Dark dims toward night, light
 * toward paper (the tokens' `--stage-dim-*`), so the title over it reads in both themes. */
const DIMMED = 'stage-dimmed';
/** Every movement on the Stage sits behind `motion-safe:`: with "reduce motion", changes are instant. */
const DIMMING = 'motion-safe:transition motion-safe:duration-700';

/** What only the tablet has: it lies within reach, so fingers move the map and drag tokens. */
export interface StageHands {
  onTokenMove: NonNullable<MapStageProps['onTokenMove']>;
  /** Why the last move did not happen, while there is something to say. */
  notice?: ReactNode;
  /** The last move made here, while it can be undone: who moved, and how to put them back (ADR-034). */
  undo?: { name: string; onUndo: () => void };
  /** The table closes the handout shown on it (ADR-034). */
  onBackToMap: () => void;
}

export interface StageProps {
  /** The TV or the shared tablet. */
  view: 'display' | 'interactive';
  /** Given to the tablet only: without it nothing on the Stage can be touched. */
  hands?: StageHands;
  /** The map on the table, already filtered by the server, or `null` when there is none. */
  map: (TableMap & { tokens: readonly TableToken[] }) | null;
  /** The handout the GM put on this screen, or `null`. */
  shown: PhoneHandout | null;
  /** What the screen shows while no map is on the table: the join code and who has not joined. */
  idle: IdleScreenProps;
  status: ConnectionStatus;
  /** For tests: drawing needs WebGL, which a test browser may not have. */
  createMapView?: typeof createMapView;
}

/**
 * Whether the map's caption is still a title card. It starts again each time a map is put out (another one, or the
 * same one after it left the table), not when that map's rooms or tokens change. Its time runs only while it can be
 * seen: a card behind a handout starts, in full, once the handout is gone.
 */
function useTitleCard(mapId: string | null, covered: boolean) {
  const [card, setCard] = useState({ mapId, over: false });
  // Adjusted while rendering, so a new map never shows its banner for one frame before its card.
  if (card.mapId !== mapId) setCard({ mapId, over: false });
  useEffect(() => {
    if (mapId === null || covered) return;
    const timer = window.setTimeout(() => setCard({ mapId, over: true }), TITLE_CARD_MS);
    return () => window.clearTimeout(timer);
  }, [mapId, covered]);
  return !(card.mapId === mapId && card.over);
}

/**
 * The sizes of what the Stage writes: the TV is read from the sofa, the tablet (1180 x 820) from the table around it.
 */
const SIZES = {
  display: {
    headline: 'p-16',
    title: 'text-8xl',
    underBanner: 'top-28',
    banner: 'h-28',
    bannerEdge: 'border-b-2 border-input',
    caption: 'text-5xl',
    around: 'p-16',
    card: 'max-w-6xl border-2 border-input p-12',
  },
  interactive: {
    headline: 'p-8',
    title: 'text-6xl',
    underBanner: 'top-16',
    banner: 'h-16',
    bannerEdge: 'border-b border-border',
    caption: 'text-3xl',
    around: 'p-8',
    card: 'max-w-4xl border border-border p-8',
  },
} as const;

/** A large title between two rules, in the middle of its box: how a screen announces something. */
function Headline({
  view,
  children,
  className,
  ...props
}: ComponentProps<'div'> & { view: StageProps['view'] }) {
  return (
    <div
      {...props}
      className={cn(
        'flex flex-col items-center justify-center gap-6 text-center',
        SIZES[view].headline,
        className,
      )}
    >
      <span aria-hidden className="h-px w-40 bg-input" />
      <h1 className={cn('text-balance font-semibold', SIZES[view].title)}>{children}</h1>
      <span aria-hidden className="h-px w-40 bg-input" />
    </div>
  );
}

/**
 * The TV and the tablet (DESIGN_SYSTEM §9.7.1, §9.8.1). A new map is announced by its caption, and a shown handout is
 * a card with the map (or the idle screen) behind it. The TV has no controls and the whole map; the tablet is the same
 * with hands on it: one finger pans, two pinch, tokens drag, and **Whole map** is its only control, with **Undo**
 * for a few seconds after a move. Over a handout its only control is **Back to the map**. It only draws what it is given.
 */
export function Stage({ view, hands, map, shown, idle, status, createMapView }: StageProps) {
  const { t } = useTranslation('table');
  const mapStage = useRef<MapStageHandle>(null);
  const size = SIZES[view];
  const ended = status === 'session-ended';
  // A map that cannot be drawn is not announced. At the end of the session it leaves the table too, so the next one
  // announces it again.
  const drawn = map && !map.unavailable && !ended ? map : null;
  const covered = shown !== null;
  const announcing = useTitleCard(drawn?.id ?? null, covered);
  const caption = drawn?.caption ?? '';
  const card = caption !== '' && announcing && !covered;
  const banner = caption !== '' && !announcing && !covered;
  const dimmed = (card || covered) && DIMMED;

  // The GM ended the session: only the goodbye, until the next one or until the window is closed (ADR-033).
  if (ended) {
    return (
      <main data-testid={`view-${view}`} className="h-dvh w-full overflow-hidden">
        <Headline
          view={view}
          data-testid="closing-card"
          className="h-full motion-safe:animate-fade-in"
        >
          {t('closing.title')}
        </Headline>
      </main>
    );
  }

  return (
    <main data-testid={`view-${view}`} className="relative h-dvh w-full overflow-hidden">
      {drawn ? (
        // A captioned map leaves the top of the screen to its banner. The dimming takes the whole screen, that strip
        // too, so nothing above a handout or the title card stays sharp.
        <div
          data-testid="stage-map"
          className={cn('absolute inset-0 bg-background', DIMMING, dimmed)}
        >
          <div className={cn('absolute inset-x-0 bottom-0', caption ? size.underBanner : 'top-0')}>
            <MapStage
              mode="table"
              ref={mapStage}
              fixed={!hands}
              showLanding={Boolean(hands)}
              onTokenMove={hands?.onTokenMove}
              animate
              map={drawn}
              label={t('map.label')}
              loadingText={t('map.loading')}
              errorText={t('map.error')}
              create={createMapView}
              className="absolute inset-0"
            />
          </div>
        </div>
      ) : (
        <div
          data-testid="stage-backdrop"
          className={cn(
            'absolute inset-0 flex flex-col items-center justify-center gap-6 p-8 text-center',
            DIMMING,
            dimmed,
          )}
        >
          {map ? (
            // The map cannot be drawn: the table is told so and nothing more (ADR-032).
            <p role="status" className="text-2xl font-semibold">
              {t('map.unavailable')}
            </p>
          ) : (
            <IdleScreen {...idle} compact={view === 'interactive'} />
          )}
        </div>
      )}
      {/* The title the GM chose for the players; the map's own name is never sent to a table device. */}
      {card && (
        <Headline
          view={view}
          key={drawn?.id}
          data-testid="title-card"
          className="pointer-events-none absolute inset-0 motion-safe:animate-title-card"
        >
          {caption}
        </Headline>
      )}
      {banner && (
        <div
          data-testid="caption-banner"
          className={cn(
            'pointer-events-none absolute inset-x-0 top-0 flex items-center justify-center bg-background px-8 motion-safe:animate-fade-in',
            size.banner,
            size.bannerEdge,
          )}
        >
          <h1 className={cn('truncate font-semibold', size.caption)}>{caption}</h1>
        </div>
      )}
      {drawn && !card && !banner && (
        <h1 className="sr-only">{caption || t(`view.${view}.title`)}</h1>
      )}
      {/* The tablet's controls, bottom right: its theme, and Whole map while there is a map. */}
      {hands && !covered && (
        <div className="absolute bottom-4 right-4 flex gap-3">
          <ThemeButton />
          {drawn && (
            <Button
              size="touch"
              variant="secondary"
              className="h-14 shadow-lg"
              onClick={() => mapStage.current?.fit()}
            >
              <Maximize aria-hidden className="size-6" />
              {t('map.whole')}
            </Button>
          )}
        </div>
      )}
      {hands?.undo && drawn && !covered && (
        <div
          data-testid="undo-move"
          role="status"
          className="absolute inset-x-0 bottom-4 mx-auto flex h-14 w-fit max-w-md items-center gap-4 rounded-xl bg-card pl-6 pr-1 shadow-lg motion-safe:animate-fade-in"
        >
          <span className="truncate">{t('tokens.moved', { name: hands.undo.name })}</span>
          <Button
            size="touch"
            className="h-12 shrink-0 rounded-lg px-6"
            onClick={hands.undo.onUndo}
          >
            {t('tokens.undo')}
          </Button>
        </div>
      )}
      {shown && (
        // With hands on it, the card leaves the bottom of the screen to Back to the map.
        <div
          className={cn(
            'absolute inset-0 flex items-center justify-center',
            size.around,
            hands && 'pb-24',
          )}
        >
          <div
            key={shown.id}
            data-testid="shown-handout"
            className={cn(
              'flex max-h-full w-full flex-col overflow-y-auto rounded-xl bg-card shadow-lg motion-safe:animate-rise-in',
              size.card,
              // A picture is fitted to the card, so the card takes all the height there is.
              shown.contentType === 'IMAGE' && 'h-full',
            )}
          >
            <ScreenHandout handout={shown} />
          </div>
        </div>
      )}
      {hands && shown && (
        <Button
          size="touch"
          variant="secondary"
          className="absolute bottom-4 right-4 h-14 shadow-lg"
          onClick={hands.onBackToMap}
        >
          <MapIcon aria-hidden className="size-6" />
          {t('handouts.back')}
        </Button>
      )}
      {/* After the card, so a handout never covers what the table is being told. */}
      {hands?.notice}
      {status !== 'connected' && (
        <div
          data-testid="stage-connection"
          className="pointer-events-none absolute inset-x-0 top-6 flex justify-center"
        >
          <ConnectionBadge status={status} className="px-6 py-3 text-2xl shadow-lg" />
        </div>
      )}
    </main>
  );
}
