import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from 'react';
import { isStillATap, type Cell, type LiftPointer, type Point } from '@innboard/map-engine';
import {
  dropOutcome,
  isArrow,
  middleSquare,
  stepSquare,
  type HeldToken,
  type TokenDrop,
} from './token-hand.js';

export interface TokenHandOptions {
  /** The map tokens are dropped on. A token in hand is given up when it changes. */
  mapId: string | null;
  columns: number;
  rows: number;
  /** The square under a point of the window; `null` where that is not the map, `undefined` while it cannot tell. */
  squareAt(point: Point): Cell | null | undefined;
  /** The token on a square, the one on top, as the keyboard picks it up. */
  tokenOn(square: Cell): HeldToken | null;
  onDrop(drop: TokenDrop): void;
  /** Enter on a square with no token, with nothing in hand. */
  onSquare(square: Cell): void;
}

/** A token on its way under a pointer. */
interface Drag {
  held: HeldToken;
  point: Point;
  square: Cell | null;
}

/** The keyboard on the map: the square it is on, and the token it holds. */
export interface Cursor {
  square: Cell;
  held: HeldToken | null;
}

export interface TokenHand {
  /** The pointer's token, once it has moved far enough to be a drag. */
  drag: Drag | null;
  /** The keyboard's cursor, while it is shown. */
  cursor: Cursor | null;
  /** The square to highlight. */
  spot: Cell | null;
  /** The token on the map that is in hand: drawn faint where it was. */
  liftedTokenId: string | null;
  /** A pointer went down on a token: it follows that pointer until it is let go. */
  lift(held: HeldToken, pointer: LiftPointer): void;
  /** The keyboard takes a token: the map gets the keyboard, to choose a square for it. */
  pickUp(held: HeldToken): void;
  /** For the element around the map, which takes the keyboard. */
  mapProps: {
    ref: RefObject<HTMLDivElement | null>;
    onKeyDown(event: ReactKeyboardEvent<HTMLElement>): void;
    onPointerDownCapture(): void;
    onBlur(event: FocusEvent<HTMLElement>): void;
  };
}

/**
 * The GM's hand over a map (DESIGN_SYSTEM §11.2). With pointer events, so that a mouse, a pen and a finger drag
 * alike, from the map itself or from anything beside it; or from the keyboard, with a cursor on the map. The page
 * draws the token under the pointer and says what a drop does.
 */
export function useTokenHand(options: TokenHandOptions): TokenHand {
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });
  const [drag, setDrag] = useState<Drag | null>(null);
  const [cursor, setCursor] = useState<Cursor | null>(null);
  const map = useRef<HTMLDivElement>(null);
  /** Stops following the pointer; set while one is followed. */
  const stop = useRef<(() => void) | null>(null);

  const giveUp = useCallback(() => {
    stop.current?.();
    stop.current = null;
    setDrag(null);
  }, []);

  // Another map under the hand, or no hand any more: nothing is dropped.
  useEffect(
    () => () => {
      giveUp();
      setCursor(null);
    },
    [options.mapId, giveUp],
  );

  const lift = useCallback(
    (held: HeldToken, { pointerId, clientX, clientY }: LiftPointer) => {
      // One token at a time: a second finger picks up nothing.
      if (stop.current) return;
      setCursor(null);
      const from = { x: clientX, y: clientY };
      let moved = false;
      const at = (event: PointerEvent) => ({ x: event.clientX, y: event.clientY });
      const onMove = (event: PointerEvent) => {
        if (event.pointerId !== pointerId) return;
        const point = at(event);
        moved ||= !isStillATap(from, point);
        if (moved) setDrag({ held, point, square: latest.current.squareAt(point) ?? null });
      };
      const onEnd = (event: PointerEvent) => {
        if (event.pointerId !== pointerId) return;
        const point = at(event);
        const dropped = event.type === 'pointerup' && moved;
        giveUp();
        if (!dropped) return;
        const square = latest.current.squareAt(point);
        // A map that cannot tell (still drawing) is not the margin: nothing is taken off by a guess.
        if (square === undefined) return;
        const drop = dropOutcome(held, square);
        if (drop) latest.current.onDrop(drop);
      };
      // Not stopped from going further: a second Esc still covers the screen.
      const onKey = (event: KeyboardEvent) => {
        if (event.key === 'Escape') giveUp();
      };
      // A window that loses the focus mid-drag may never be told the pointer was let go.
      const onBlur = () => giveUp();
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onEnd);
      window.addEventListener('pointercancel', onEnd);
      window.addEventListener('keydown', onKey);
      window.addEventListener('blur', onBlur);
      stop.current = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onEnd);
        window.removeEventListener('pointercancel', onEnd);
        window.removeEventListener('keydown', onKey);
        window.removeEventListener('blur', onBlur);
      };
    },
    [giveUp],
  );

  const pickUp = (held: HeldToken) => {
    const { mapId, columns, rows } = options;
    if (!mapId) return;
    const square = held.kind === 'onMap' ? held.at : middleSquare(columns, rows);
    setCursor({ square, held });
    map.current?.focus();
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    const { key, repeat, target, currentTarget } = event;
    if (target !== currentTarget) return;
    if (key === 'Escape') {
      // Lets go first, and puts the cursor away with the next one; both still count towards covering the screen.
      setCursor((now) => (now?.held ? { square: now.square, held: null } : null));
      return;
    }
    const enters = key === 'Enter' || key === ' ';
    const removes = key === 'Delete' || key === 'Backspace';
    if (!isArrow(key) && !enters && !removes) return;
    event.preventDefault();
    const { columns, rows, tokenOn, onDrop, onSquare } = options;
    // The first key only shows where the cursor is: nothing is done to a square the GM cannot see.
    if (!cursor) {
      setCursor({ square: middleSquare(columns, rows), held: null });
      return;
    }
    const { square, held } = cursor;
    if (isArrow(key)) {
      setCursor({ square: stepSquare(square, key, columns, rows), held });
      return;
    }
    if (repeat) return;
    if (removes) {
      const taken = held ?? tokenOn(square);
      if (taken?.kind === 'onMap') onDrop({ type: 'takeOff', instanceId: taken.instanceId });
      setCursor({ square, held: null });
      return;
    }
    if (held) {
      const drop = dropOutcome(held, square);
      if (drop) onDrop(drop);
      setCursor({ square, held: null });
      return;
    }
    const there = tokenOn(square);
    if (there) setCursor({ square, held: there });
    else onSquare(square);
  };

  const held = drag?.held ?? cursor?.held;
  return {
    drag,
    cursor,
    spot: drag ? drag.square : (cursor?.square ?? null),
    liftedTokenId: held?.kind === 'onMap' ? held.instanceId : null,
    lift,
    pickUp,
    mapProps: {
      ref: map,
      onKeyDown,
      onPointerDownCapture: () => setCursor(null),
      onBlur: (event) => {
        if (event.target === event.currentTarget) setCursor(null);
      },
    },
  };
}
