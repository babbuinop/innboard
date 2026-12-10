import { useId, useRef } from 'react';
import type { TableMap, TableToken } from '@innboard/contracts';
import type { createMapView } from '@innboard/map-engine';
import { useTranslation } from '@innboard/i18n/react';
import { Button, MapStage, type MapStageHandle, type MapStageProps } from '@innboard/ui';

export interface PhoneMapTabProps {
  /** The map on the table, already filtered by the server, or `null` when there is none. */
  map: (TableMap & { tokens: ReadonlyArray<TableToken & { movable: boolean }> }) | null;
  onTokenMove: NonNullable<MapStageProps['onTokenMove']>;
  /** For tests: drawing needs WebGL, which a test browser may not have. */
  createMapView?: typeof createMapView;
}

/**
 * The Map tab of a character's phone (DESIGN_SYSTEM §9.6.1): the map fills it, the caption is a small label at
 * the top left, and Find me and Whole map are stacked at the bottom right with nothing else there.
 */
export function PhoneMapTab({ map, onTokenMove, createMapView }: PhoneMapTabProps) {
  const { t } = useTranslation('table');
  const stage = useRef<MapStageHandle>(null);
  const reason = useId();

  if (!map || map.unavailable) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
        {map ? (
          // The map cannot be drawn: the table is told so and nothing more (ADR-032).
          <p role="status" className="text-2xl font-semibold">
            {t('map.unavailable')}
          </p>
        ) : (
          <>
            <p className="text-xl font-semibold">{t('phone.map.empty.title')}</p>
            <p className="text-foreground-secondary">{t('phone.map.empty.body')}</p>
          </>
        )}
      </div>
    );
  }

  const onTheMap = map.tokens.some((token) => token.own);
  return (
    <div className="relative h-full w-full overflow-hidden">
      <MapStage
        mode="table"
        map={map}
        onTokenMove={onTokenMove}
        ref={stage}
        label={t('map.label')}
        loadingText={t('map.loading')}
        errorText={t('map.error')}
        create={createMapView}
        className="absolute inset-0"
      />
      {/* The title the GM chose for the players; the map's own name is never sent to a table device. */}
      <h1
        className={
          map.caption
            ? 'pointer-events-none absolute left-3 top-3 max-w-xs truncate rounded-md border border-border bg-card px-3 py-1.5 text-sm font-medium shadow-sm'
            : 'sr-only'
        }
      >
        {map.caption || t('view.player.title')}
      </h1>
      <div className="absolute bottom-4 right-4 flex flex-col items-stretch gap-2">
        <Button
          size="touch"
          variant="secondary"
          className="h-auto flex-col gap-0 py-1 shadow-lg"
          disabled={!onTheMap}
          aria-label={t('phone.map.findMe')}
          aria-describedby={onTheMap ? undefined : reason}
          onClick={() => stage.current?.findOwn()}
        >
          {t('phone.map.findMe')}
          {!onTheMap && (
            <span id={reason} className="text-xs font-normal">
              {t('phone.map.notOnMap')}
            </span>
          )}
        </Button>
        <Button
          size="touch"
          variant="secondary"
          className="shadow-lg"
          onClick={() => stage.current?.fit()}
        >
          {t('phone.map.wholeMap')}
        </Button>
      </div>
    </div>
  );
}
