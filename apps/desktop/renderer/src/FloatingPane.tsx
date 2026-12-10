import { useRef, type PointerEvent, type ReactNode } from 'react';
import { GripHorizontal, X } from 'lucide-react';
import { useTranslation } from '@innboard/i18n/react';
import { Button } from '@innboard/ui';
import {
  fitPane,
  PANE_MARGINS,
  resizePane,
  type PaneRect,
  type WindowSize,
} from './pane-layout.js';

interface Gesture {
  pointerId: number;
  x: number;
  y: number;
  rect: PaneRect;
}

/**
 * Follows one pointer from where it went down: mouse, pen and finger alike. The element keeps the pointer until it
 * is let go or the system takes it away.
 */
function useDrag(onDrag: (from: PaneRect, by: { x: number; y: number }) => void) {
  const gesture = useRef<Gesture | null>(null);
  const end = (event: PointerEvent) => {
    if (gesture.current?.pointerId === event.pointerId) gesture.current = null;
  };
  return {
    start(event: PointerEvent<HTMLElement>, rect: PaneRect) {
      if (event.button !== 0) return;
      event.currentTarget.setPointerCapture?.(event.pointerId);
      gesture.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, rect };
    },
    handlers: {
      onPointerMove(event: PointerEvent) {
        const held = gesture.current;
        if (held?.pointerId !== event.pointerId) return;
        onDrag(held.rect, { x: event.clientX - held.x, y: event.clientY - held.y });
      },
      onPointerUp: end,
      onPointerCancel: end,
      onLostPointerCapture: end,
    },
  };
}

export interface FloatingPaneProps {
  id: string;
  title: string;
  /** Where the pane is, already fitted to the window. */
  rect: PaneRect;
  view: WindowSize;
  zIndex: number;
  onFront(): void;
  onClose(): void;
  onPlace(rect: PaneRect): void;
  children: ReactNode;
}

/**
 * A pane that floats over the session's map (DESIGN_SYSTEM §9.4.1): moved by its title bar, resized by the grip in
 * its bottom-right corner, and brought to the front by being touched.
 */
export function FloatingPane({
  id,
  title,
  rect,
  view,
  zIndex,
  onFront,
  onClose,
  onPlace,
  children,
}: FloatingPaneProps) {
  const { t } = useTranslation('common');
  const section = useRef<HTMLElement>(null);
  const move = useDrag((from, by) =>
    onPlace(fitPane({ ...from, x: from.x + by.x, y: from.y + by.y }, view)),
  );
  const resize = useDrag((from, by) =>
    onPlace(resizePane({ ...from, height: from.height! }, by, view)),
  );
  const titleId = `pane-title-${id}`;

  return (
    <section
      ref={section}
      aria-labelledby={titleId}
      data-testid={`pane-${id}`}
      data-tour={`pane-${id}`}
      className="absolute flex flex-col overflow-hidden rounded-xl border border-border bg-card shadow-lg"
      style={{
        left: rect.x,
        top: rect.y,
        width: rect.width,
        height: rect.height,
        maxHeight: view.height - PANE_MARGINS.bottom - rect.y,
        zIndex,
      }}
      onPointerDownCapture={onFront}
      onFocusCapture={onFront}
    >
      <header
        className="flex min-h-12 shrink-0 cursor-move touch-none select-none items-center gap-2 border-b border-border pl-3 pr-1"
        data-testid={`pane-grab-${id}`}
        onPointerDown={(event) => {
          // The close button is pressed, not dragged.
          if (!(event.target as Element).closest('button')) move.start(event, rect);
        }}
        {...move.handlers}
      >
        <GripHorizontal className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <h2 id={titleId} className="min-w-0 flex-1 truncate font-semibold">
          {title}
        </h2>
        <Button
          variant="ghost"
          className="size-11 shrink-0 px-0"
          aria-label={t('session.panes.close', { pane: title })}
          onClick={onClose}
        >
          <X className="size-4" aria-hidden="true" />
        </Button>
      </header>
      {/* Room under the last thing, so that it can be scrolled clear of the grip. */}
      <div className="min-h-0 flex-1 overflow-auto p-4 pb-11">{children}</div>
      <div
        className="absolute bottom-0 right-0 flex size-11 cursor-nwse-resize touch-none items-end justify-end p-1.5 text-muted-foreground"
        data-testid={`pane-grip-${id}`}
        aria-hidden="true"
        onPointerDown={(event) => {
          // A pane as tall as its content starts from the height it has on screen.
          const height = rect.height ?? section.current!.offsetHeight;
          resize.start(event, { ...rect, height });
        }}
        {...resize.handlers}
      >
        <svg viewBox="0 0 10 10" className="size-3">
          <path d="M9 1 L1 9 M9 5 L5 9" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </div>
    </section>
  );
}
