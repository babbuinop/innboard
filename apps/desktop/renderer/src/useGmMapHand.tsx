import type { ReactNode, RefObject } from 'react';
import type { Api } from '@innboard/client';
import type { GmMap, GmTokenInstance, GmTokensModule } from '@innboard/contracts';
import { useTranslation } from '@innboard/i18n/react';
import type { Cell, MapModel } from '@innboard/map-engine';
import { cn, type MapStageHandle } from '@innboard/ui';
import { roomOn, tokenMover } from './map-model.js';
import { TokenChip } from './TokenChip.js';
import { heldOnMap, type TokenDrop } from './token-hand.js';
import { useTokenHand, type TokenHand } from './useTokenHand.js';

export interface GmMapHandOptions {
  /** The map tokens are dropped on, once it can be drawn. */
  map: GmMap | null;
  /** That map as it is shown: only a token that is seen can be picked up. */
  model: MapModel | null;
  tokens: GmTokensModule | null | undefined;
  stage: RefObject<MapStageHandle | null>;
  api: Api;
  act(action: () => Promise<unknown>): Promise<void>;
  /** Enter on a square with no token, with nothing in hand. */
  onSquare(square: Cell): void;
  /** Whether this page may take that token off the map; every token, unless said. */
  canTakeOff?(instanceId: string): boolean;
}

export interface GmMapHand {
  /** The map the hand is over. */
  map: GmMap | null;
  hand: TokenHand;
  /** The token of the map, as the hand takes it from there. */
  takeFromMap(instanceId: string | undefined): ReturnType<typeof heldOnMap> | null;
  /** The token on top on a square, among those the map shows. */
  shownAt(square: Cell): NonNullable<MapModel['tokens']>[number] | undefined;
}

/**
 * The GM's hand over one of their maps, in Session mode and in the studio's editor alike (DESIGN_SYSTEM §11.2):
 * what a drop asks of the server.
 */
export function useGmMapHand({
  map,
  model,
  tokens,
  stage,
  api,
  act,
  onSquare,
  canTakeOff,
}: GmMapHandOptions): GmMapHand {
  const move = tokenMover(api, act);
  const shownAt = ({ column, row }: Cell) =>
    model?.tokens?.findLast((token) => token.column === column && token.row === row);
  const takeFromMap = (id: string | undefined) => {
    const instance: GmTokenInstance | undefined = tokens?.instances.find((i) => i.id === id);
    const definition = tokens?.definitions.find((d) => d.id === instance?.definitionId);
    return instance && definition ? heldOnMap(definition, instance, 'map') : null;
  };
  const drop = (asked: TokenDrop) => {
    if (!map) return;
    if (asked.type === 'takeOff') {
      if (canTakeOff?.(asked.instanceId) ?? true) void act(() => api.deleteToken(asked.instanceId));
    } else if (asked.type === 'move') {
      const { column, row } = asked.square;
      stage.current?.holdMove(asked.instanceId, asked.square, move(asked.instanceId, column, row));
    } else {
      const { definitionId, hidden, count, square } = asked;
      void act(() => api.placeTokens(map.id, { definitionId, hidden, ...square, count }));
    }
  };
  const hand = useTokenHand({
    mapId: map?.id ?? null,
    columns: map?.columns ?? 0,
    rows: map?.rows ?? 0,
    squareAt: (point) => stage.current?.squareAt(point),
    tokenOn: (square) => takeFromMap(shownAt(square)?.id),
    onDrop: drop,
    onSquare,
  });
  return { map, hand, takeFromMap, shownAt };
}

export interface MapHandOverlayProps {
  hands: GmMapHand;
  /** The id the map's element is described by. */
  keysId: string;
  /** The words that say how the keyboard works this map. */
  keys: ReactNode;
  /** Where the words about the cursor stand when the cursor is in the lower half of the map. */
  topClass: string;
}

/**
 * What the hand shows over the page: where the keyboard's cursor is, in words and read aloud, and the token under
 * the pointer.
 */
export function MapHandOverlay({ hands, keysId, keys, topClass }: MapHandOverlayProps) {
  const { t } = useTranslation('maps');
  const { map, hand, shownAt } = hands;
  /** What the keyboard's cursor is on: where it is, what is in hand, what is under it. */
  const lines = (): string[] => {
    if (!hand.cursor || !map) return [];
    const { square, held } = hand.cursor;
    const token = shownAt(square);
    const room = roomOn(map, square);
    const here =
      token && !(held?.kind === 'onMap' && held.instanceId === token.id)
        ? token.label
        : room &&
          (room.hidden
            ? t('session.cursor.roomHidden', { name: room.name })
            : t('session.cursor.roomShown', { name: room.name }));
    return [
      t('session.cursor.square', { column: square.column + 1, row: square.row + 1 }),
      held ? t('session.cursor.holding', { name: held.name }) : '',
      here || '',
    ].filter(Boolean);
  };

  return (
    <>
      <div
        className={
          hand.cursor
            ? cn(
                'absolute right-4 z-30 max-w-sm rounded-xl border border-border bg-card p-3 shadow-lg',
                // Away from the half of the map the cursor is in, so that it never covers its own square.
                hand.cursor.square.row < (map?.rows ?? 0) / 2 ? 'bottom-4' : topClass,
              )
            : 'sr-only'
        }
      >
        <p className="font-semibold" aria-live="polite" data-testid="map-cursor">
          {lines().map((line) => (
            <span key={line} className="block">
              {line}
            </span>
          ))}
        </p>
        <p id={keysId} className="text-sm text-foreground-secondary">
          {keys}
        </p>
      </div>
      {hand.drag && (
        // The token under the pointer, over everything; it never takes the pointer from what is under it.
        <span
          className="pointer-events-none fixed z-60 -translate-x-1/2 -translate-y-1/2"
          style={{ left: hand.drag.point.x, top: hand.drag.point.y }}
          data-testid="token-ghost"
        >
          <TokenChip look={hand.drag.held} />
        </span>
      )}
    </>
  );
}
