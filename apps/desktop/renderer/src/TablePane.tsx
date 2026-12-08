import type { Api } from '@innboard/client';
import type { GmMapsModule } from '@innboard/contracts';
import { useTranslation } from '@innboard/i18n/react';
import { Badge, Button } from '@innboard/ui';

/** How the GM looks at the map on the table. It changes this console only, never a table screen. */
export interface TableViewChoice {
  /** As the players see it: their picture, what is hidden covered, no hidden token. */
  playerView: boolean;
  grid: boolean;
}

/**
 * Session mode's Table pane (DESIGN_SYSTEM §9.4.1): every dungeon's maps, one tap opening one for editing (not showing
 * it: that is the Show on table toggle), how the GM looks at it, and Clear the table.
 */
export function TablePane({
  maps,
  api,
  busy,
  act,
  view,
  onView,
  editingId,
  onEdit,
}: {
  maps: GmMapsModule | null;
  api: Api;
  busy: boolean;
  act(action: () => Promise<unknown>): Promise<void>;
  view: TableViewChoice;
  onView(view: TableViewChoice): void;
  /** The map being edited (null: the one on the table), and the choice of another: console-only. */
  editingId: string | null;
  onEdit(id: string): void;
}) {
  const { t } = useTranslation('maps');
  const dungeons = (maps?.dungeons ?? []).filter((dungeon) => dungeon.maps.length > 0);
  const toggle = (key: keyof TableViewChoice, label: string) => (
    <Button
      size="touch"
      variant={view[key] ? 'secondary' : 'outline'}
      aria-pressed={view[key]}
      onClick={() => onView({ ...view, [key]: !view[key] })}
    >
      {label}
    </Button>
  );

  return (
    <div className="flex flex-col gap-3">
      {maps && dungeons.length === 0 && (
        <p className="text-sm text-foreground-secondary">{t('session.noMaps')}</p>
      )}
      {dungeons.map((dungeon) => (
        <section key={dungeon.id} className="flex flex-col gap-1">
          <h3 className="text-xs uppercase tracking-wide text-muted-foreground">{dungeon.name}</h3>
          <ul className="flex flex-col gap-1">
            {dungeon.maps.map((map) => {
              const onTable = map.id === maps?.activeMapId;
              const shown = map.id === (editingId ?? maps?.activeMapId);
              return (
                <li key={map.id}>
                  <Button
                    size="touch"
                    variant={shown ? 'secondary' : 'ghost'}
                    className="h-auto w-full justify-start gap-2 whitespace-normal py-2 text-left"
                    aria-pressed={shown}
                    disabled={busy}
                    onClick={() => onEdit(map.id)}
                  >
                    <span className="min-w-0 flex-1 break-words">{map.name}</span>
                    {onTable && <Badge variant="success">{t('map.onTable')}</Badge>}
                    {map.error && <Badge variant="warning">{t('drawn.broken')}</Badge>}
                  </Button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <div className="flex flex-wrap gap-2">
        {toggle('playerView', t('session.playerView'))}
        {toggle('grid', t('session.grid'))}
        <Button
          size="touch"
          variant="ghost"
          disabled={busy || !maps?.activeMapId}
          onClick={() => void act(() => api.showMap(null))}
        >
          {t('session.clear')}
        </Button>
      </div>
      <p className="text-sm text-foreground-secondary">{t('session.hint')}</p>
    </div>
  );
}
