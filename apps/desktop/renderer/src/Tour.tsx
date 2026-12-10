import { useEffect, useId, useState } from 'react';
import { useTranslation } from '@innboard/i18n/react';
import { Button, MerlinHat, cn } from '@innboard/ui';
import type { ConsolePage } from './Frame.js';
import type { PaneId } from './pane-layout.js';

/**
 * Merlin's tour (E20-US02, docs/specs/1.0-lamplight-tour.md): a step list as data, and the overlay that shows one
 * step. Each step points at a `data-tour` anchor and may change the Planning page first; its text is
 * `merlin.tour.<id>`. The runner is the console's (`App`): the current step lives in memory only, so a reload ends it.
 */

/** What a waiting step reads: the console's own state, from the GM's snapshot. The tour never changes it. */
export interface TourWorld {
  sessionLive: boolean;
  /** A TV is set up and online: the TV window, or a real TV. */
  tvOnline: boolean;
  /** The hidden areas and unrevealed drawn rooms, across every map. */
  hiddenRooms: number;
  publishedHandouts: number;
}

export interface TourStep {
  id: string;
  /** The `data-tour` attribute of what the step points at. */
  anchor: string;
  /** The page the runner opens for this step: a Planning page, or the running session. */
  page?: ConsolePage;
  /** The Session pane the runner opens (or brings forward) for this step. */
  pane?: PaneId;
  /** Only where the console can open a TV window: the desktop app (ADR-033). */
  tvWindow?: true;
  /**
   * A step with an effect: Next stays disabled until this holds. `since` is the world when the step was first
   * reached in this tour, so "a room revealed" means one more than then.
   */
  waitsFor?(now: TourWorld, since: TourWorld): boolean;
  /** The line once the step is done, `merlin.tour.status.<doneKey>`; `ready` by default. */
  doneKey?: string;
}

export const TOUR_STEPS: readonly TourStep[] = [
  { id: 'library', anchor: 'library-open', page: 'library' },
  { id: 'tree', anchor: 'manager-tree', page: 'manager' },
  { id: 'graph', anchor: 'manager-graph', page: 'manager' },
  { id: 'script', anchor: 'manager-scripts', page: 'manager' },
  { id: 'maps', anchor: 'maps', page: 'maps' },
  { id: 'characters', anchor: 'characters', page: 'charactersTokens' },
  { id: 'handouts', anchor: 'handouts', page: 'handouts' },
  { id: 'start', anchor: 'session-start', waitsFor: (now) => now.sessionLive },
  {
    id: 'tv',
    anchor: 'open-tv-window',
    page: 'session',
    tvWindow: true,
    waitsFor: (now) => now.tvOnline,
  },
  {
    id: 'reveal',
    anchor: 'session-map',
    page: 'session',
    waitsFor: (now, since) => now.hiddenRooms < since.hiddenRooms,
  },
  {
    id: 'publish',
    anchor: 'pane-handouts',
    page: 'session',
    pane: 'handouts',
    waitsFor: (now, since) => now.publishedHandouts > since.publishedHandouts,
  },
  { id: 'devices', anchor: 'pane-devices', page: 'session', pane: 'devices' },
  {
    id: 'endSession',
    anchor: 'session-end',
    page: 'session',
    waitsFor: (now) => !now.sessionLive,
    doneKey: 'sessionEnded',
  },
  { id: 'end', anchor: 'merlin-hat' },
];

/** What Skip shows when a session is running: the hat back in its corner, saying how to end the session. */
export const GOODBYE: TourStep = { id: 'goodbye', anchor: 'merlin-hat' };

/** The hat's size, the gap kept around the anchor and the bubble's width (`w-80`), in px. */
const HAT = 56;
const GAP = 8;
const BUBBLE = 320;
/** A bubble's height is not known before it is drawn: this is enough for the longest line, in either language. */
const BUBBLE_ROOM = 220;

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

/** Where the anchor is on screen, followed while the page loads, scrolls or resizes; `null` while it is not there. */
function useAnchor(anchor: string): Box | null {
  const [box, setBox] = useState<Box | null>(null);
  useEffect(() => {
    let scrolled = false;
    const measure = () => {
      const element = document.querySelector<HTMLElement>(`[data-tour="${anchor}"]`);
      const rect = element?.getBoundingClientRect();
      const next =
        rect && rect.width > 0
          ? { top: rect.top, left: rect.left, width: rect.width, height: rect.height }
          : null;
      if (element && next && !scrolled) {
        scrolled = true;
        element.scrollIntoView({ block: 'nearest' });
      }
      setBox((now) =>
        now === next ||
        (now &&
          next &&
          (['top', 'left', 'width', 'height'] as const).every((k) => now[k] === next[k]))
          ? now
          : next,
      );
    };
    measure();
    // shortcut: polls the anchor 5 times a second while the tour runs; a ResizeObserver would not see a page change.
    const timer = setInterval(measure, 200);
    return () => clearInterval(timer);
  }, [anchor]);
  return box;
}

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

export interface TourOverlayProps {
  step: TourStep;
  index: number;
  count: number;
  onBack(): void;
  /** Next, or Done on the last step. */
  onNext(): void;
  onSkip(): void;
  /** On a waiting step: `true` until its condition holds, then `false`. Absent on a step that does not wait. */
  waiting?: boolean;
  /** The goodbye after Skip: no counter, no Back or Skip, only Done. */
  goodbye?: boolean;
}

/**
 * One step on screen (DESIGN_SYSTEM §6.2): the rest of the console dimmed around the anchor, the hat on it and a
 * speech bubble beside it. The cut-out is left open, so the anchor can still be used. Under reduced motion the hat
 * jumps and the spotlight does not move.
 */
export function TourOverlay({
  step,
  index,
  count,
  onBack,
  onNext,
  onSkip,
  waiting,
  goodbye = false,
}: TourOverlayProps) {
  const { t } = useTranslation('common');
  const textId = useId();
  const anchor = useAnchor(step.anchor);
  const motion = prefersReducedMotion() ? '' : 'transition-all duration-500 ease-out';
  const last = goodbye || index === count - 1;

  const width = window.innerWidth;
  const height = window.innerHeight;
  // The spotlight: the anchor and a small margin, kept on screen.
  const hole = anchor && {
    top: clamp(anchor.top - GAP, 0, height),
    left: clamp(anchor.left - GAP, 0, width),
    bottom: clamp(anchor.top + anchor.height + GAP, 0, height),
    right: clamp(anchor.left + anchor.width + GAP, 0, width),
  };
  const dims = hole
    ? [
        { top: 0, left: 0, right: 0, height: hole.top },
        { top: hole.bottom, left: 0, right: 0, bottom: 0 },
        { top: hole.top, left: 0, width: hole.left, height: hole.bottom - hole.top },
        { top: hole.top, left: hole.right, right: 0, height: hole.bottom - hole.top },
      ]
    : [{ top: 0, left: 0, right: 0, bottom: 0 }];

  // The hat sits on a small anchor, above a large one, and starts from its corner.
  const hat = hole
    ? {
        left: clamp(hole.right - HAT, GAP, width - HAT - GAP),
        top: anchor.height <= HAT ? anchor.top : clamp(hole.top - HAT, GAP, height - HAT - GAP),
      }
    : { left: width - HAT - GAP, top: height - HAT - GAP };

  // The bubble goes under the anchor, else over it, else inside it at the bottom.
  const left = clamp(
    hole ? hole.left : (width - BUBBLE) / 2,
    16,
    Math.max(16, width - BUBBLE - 16),
  );
  const bubble = !hole
    ? { left, bottom: 24 }
    : hole.bottom + BUBBLE_ROOM <= height
      ? { left, top: hole.bottom + 12 }
      : hole.top - BUBBLE_ROOM >= 0
        ? { left, bottom: height - hole.top + 12 }
        : { left, bottom: 24 };

  return (
    <div data-testid="tour">
      {dims.map((style, i) => (
        <div
          key={i}
          data-testid="tour-dim"
          aria-hidden="true"
          className={cn('fixed z-70 bg-background/70', motion)}
          style={style}
        />
      ))}
      <div
        data-testid="tour-hat"
        aria-hidden="true"
        className={cn('pointer-events-none fixed z-70', motion)}
        style={hat}
      >
        <MerlinHat size={HAT} />
      </div>
      <div
        role="dialog"
        aria-label={t('merlin.name')}
        aria-describedby={textId}
        data-testid="tour-bubble"
        className={cn(
          'fixed z-70 flex w-80 flex-col gap-3 rounded-lg border border-border bg-popover p-4 text-popover-foreground shadow-lg',
          motion,
        )}
        style={bubble}
      >
        {!goodbye && (
          <p className="text-sm text-foreground-secondary" data-testid="tour-counter">
            {t('merlin.tour.counter', { n: index + 1, count })}
          </p>
        )}
        <p id={textId} aria-live="polite">
          {t(`merlin.tour.${step.id}`)}
        </p>
        {waiting !== undefined && (
          <p role="status" className="text-sm text-foreground-secondary" data-testid="tour-waiting">
            {waiting
              ? t('merlin.tour.status.waiting')
              : t(`merlin.tour.status.${step.doneKey ?? 'ready'}`)}
          </p>
        )}
        {/* Keyed by step, so the focus lands on Next at every step. */}
        <div key={step.id} className="flex flex-wrap items-center gap-2">
          {!goodbye && (
            <>
              <Button size="touch" variant="ghost" data-testid="tour-skip" onClick={onSkip}>
                {t('merlin.tour.skip')}
              </Button>
              <Button
                size="touch"
                variant="outline"
                className="ml-auto"
                data-testid="tour-back"
                disabled={index === 0}
                onClick={onBack}
              >
                {t('merlin.tour.back')}
              </Button>
            </>
          )}
          {/* A waiting step keeps Next disabled: the GM presses the real control, never the tour. */}
          <Button
            size="touch"
            className={cn(goodbye && 'ml-auto')}
            data-testid="tour-next"
            // Remounted when its step is done, so the focus moves to it then.
            key={String(waiting)}
            autoFocus={!waiting}
            disabled={waiting === true}
            onClick={onNext}
          >
            {last ? t('merlin.tour.done') : t('merlin.tour.next')}
          </Button>
        </div>
      </div>
    </div>
  );
}
