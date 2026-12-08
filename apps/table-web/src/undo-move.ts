import { useEffect, useState } from 'react';
import type { TableToken } from '@innboard/contracts';

/** How long the offer to undo stays, once the move is on the screen. */
const UNDO_MS = 6000;

interface Square {
  column: number;
  row: number;
}

/** A token dropped on the tablet: from where, to where. */
interface TokenDrop {
  id: string;
  from: Square;
  to: Square;
}

const stands = (token: TableToken, square: Square) =>
  token.column === square.column && token.row === square.row;

interface LastMove {
  drop: TokenDrop;
  /** Where the token may still be seen while the server's picture has not caught up. */
  before: readonly Square[];
  landed: boolean;
}

/**
 * The last move made on this tablet, while it can be undone (DESIGN_SYSTEM §9.8.1, ADR-034). It follows the
 * snapshots alone: the offer appears when the server's picture shows the token where it was dropped, and is
 * withdrawn for good as soon as the token is anywhere else, or after six seconds. Undoing is the page's own
 * ordinary move back to `from`; there is no message for it.
 */
export function useUndoMove(tokens: readonly TableToken[]) {
  const [last, setLast] = useState<LastMove | null>(null);
  const token = last && tokens.find((candidate) => candidate.id === last.drop.id);
  const there = Boolean(token && stands(token, last!.drop.to));
  // Adjusted while rendering, so a token that moved again never shows the offer for one frame.
  if (last) {
    const awaited = !last.landed && token && last.before.some((square) => stands(token, square));
    if (!there && !awaited) setLast(null);
    else if (there && !last.landed) setLast({ ...last, landed: true });
  }
  // Six seconds once the move is seen; one that is never seen is given up after as long.
  useEffect(() => {
    if (!last) return;
    const timer = window.setTimeout(() => setLast(null), UNDO_MS);
    return () => window.clearTimeout(timer);
  }, [last]);

  const forget = (drop: TokenDrop) =>
    setLast((current) => (current?.drop === drop ? null : current));

  return {
    /** The move that can be undone now, and its token. */
    offer: last?.landed && token && there ? { drop: last.drop, token } : null,
    /** A finger put a token on a square. Answers the move to remember, or `null` if nothing moves. */
    remember(id: string, to: Square): TokenDrop | null {
      const dropped = tokens.find((candidate) => candidate.id === id);
      if (!dropped) return null;
      // Dragged again before the picture caught up: it left from where it was last put.
      const pending = last && !last.landed && last.drop.id === id ? last : null;
      const from = pending ? pending.drop.to : { column: dropped.column, row: dropped.row };
      if (from.column === to.column && from.row === to.row) return null;
      const drop = { id, from, to };
      const before = pending ? [...pending.before, from] : [from];
      setLast({ drop, before, landed: false });
      return drop;
    },
    /** For a move the server refused, and for one that is being undone. */
    forget,
  };
}
