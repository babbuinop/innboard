import { X } from 'lucide-react';
import type { Api } from '@innboard/client';
import type { GmMap, GmTokensModule } from '@innboard/contracts';
import { MAX_INSTANCES_PER_REQUEST } from '@innboard/domain';
import { useTranslation } from '@innboard/i18n/react';
import { Button, Input } from '@innboard/ui';
import { Check } from './Check.js';
import { firstFreeSquare, heldNew } from './token-hand.js';
import { TokenChip } from './TokenChip.js';
import { Coin, type TokensPaneProps } from './TokensPane.js';

export interface MapTokensPanelProps {
  tokens: GmTokensModule | null | undefined;
  /** The map open in the editor, whether or not the table is showing it. */
  map: GmMap;
  /** Whether the grid on screen differs from the saved one, so nothing can be put on its squares. */
  unapplied: boolean;
  api: Api;
  busy: boolean;
  act(action: () => Promise<unknown>): Promise<void>;
  /** Whether new copies are hidden from the table. */
  hiddenNew: boolean;
  onHiddenNew(hidden: boolean): void;
  /** How many copies were typed for each token, as typed. */
  counts: Readonly<Record<string, string>>;
  onCount(definitionId: string, typed: string): void;
  onLift: TokensPaneProps['onLift'];
  onPickUp: TokensPaneProps['onPickUp'];
}

/** What was typed as How many, as a number of copies the server takes in one request. */
const countOf = (typed: string): number =>
  Math.max(1, Math.min(MAX_INSTANCES_PER_REQUEST, Number.parseInt(typed, 10) || 1));

/**
 * The map editor's Tokens tab (DESIGN_SYSTEM §9.3.1): NPC tokens placed on this map while planning, and the copies
 * already on it. Player characters are not here.
 */
export function MapTokensPanel({
  tokens,
  map,
  unapplied,
  api,
  busy,
  act,
  hiddenNew,
  onHiddenNew,
  counts,
  onCount,
  onLift,
  onPickUp,
}: MapTokensPanelProps) {
  const { t } = useTranslation('tokens');
  const definitions = tokens?.definitions.filter((d) => d.characterId === null) ?? [];
  const onMap = tokens?.instances.filter((instance) => instance.mapId === map.id) ?? [];
  const copies = onMap.flatMap((instance) => {
    const definition = definitions.find((d) => d.id === instance.definitionId);
    return definition ? [{ instance, definition }] : [];
  });
  /** A map that cannot be drawn has no squares to put anything on. */
  const droppable = !map.error && !unapplied;
  const free = droppable ? firstFreeSquare(map.columns, map.rows, onMap) : null;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-foreground-secondary">{t('studio.hint')}</p>
      {unapplied && (
        <p role="note" className="rounded-md border border-warning p-3 text-sm">
          {t('studio.applyGrid')}
        </p>
      )}
      <Check label={t('studio.startHidden')} checked={hiddenNew} onChange={onHiddenNew} />
      {tokens && definitions.length === 0 && (
        <p className="text-sm text-foreground-secondary">{t('studio.empty')}</p>
      )}
      <ul className="flex flex-col gap-2">
        {definitions.map((definition) => {
          const typed = counts[definition.id] ?? '1';
          const count = countOf(typed);
          const here = onMap.filter((instance) => instance.definitionId === definition.id).length;
          return (
            <li
              key={definition.id}
              data-testid="studio-token"
              className="flex min-h-11 items-center gap-2"
            >
              <Coin
                held={heldNew(definition, hiddenNew, count)}
                label={t('pane.place', { name: definition.name })}
                disabled={!droppable}
                onLift={onLift}
                onPickUp={onPickUp}
              />
              <span className="min-w-0 flex-1 break-words text-sm">
                {definition.name}
                {here > 0 && (
                  <span className="block text-xs text-foreground-secondary">
                    {t('studio.here', { n: here })}
                  </span>
                )}
              </span>
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_INSTANCES_PER_REQUEST}
                className="w-16 shrink-0"
                aria-label={t('studio.howMany', { name: definition.name })}
                value={typed}
                onChange={(event) => onCount(definition.id, event.target.value)}
              />
              <Button
                size="touch"
                variant="outline"
                className="shrink-0 px-3 tabular-nums"
                disabled={busy || !free}
                aria-label={t('studio.add', { n: count, name: definition.name })}
                onClick={() =>
                  free &&
                  void act(() =>
                    api.placeTokens(map.id, {
                      definitionId: definition.id,
                      ...free,
                      hidden: hiddenNew,
                      count,
                    }),
                  )
                }
              >
                +{count}
              </Button>
            </li>
          );
        })}
      </ul>
      {droppable && !free && (
        <p className="text-sm text-foreground-secondary">{t('studio.full')}</p>
      )}
      {copies.length > 0 && (
        <section className="flex flex-col gap-1">
          <h4 className="text-xs uppercase tracking-wide text-muted-foreground">
            {t('studio.onThisMap')}
          </h4>
          <ul className="flex flex-col gap-1">
            {copies.map(({ instance, definition }) => (
              <li
                key={instance.id}
                data-testid="studio-copy"
                className="flex min-h-11 items-center gap-2"
              >
                <TokenChip look={definition} />
                <span className="min-w-0 flex-1 break-words text-sm">
                  <span className="block font-semibold tabular-nums" data-testid="copy-code">
                    {definition.glyph}
                    {instance.number}
                  </span>
                  <span className="block text-xs text-foreground-secondary">{definition.name}</span>
                </span>
                <Button
                  size="touch"
                  variant={instance.hidden ? 'secondary' : 'outline'}
                  className="shrink-0 px-3"
                  disabled={busy}
                  aria-label={t('studio.visibility', {
                    name: instance.label,
                    state: instance.hidden ? t('studio.hidden') : t('studio.visible'),
                  })}
                  onClick={() =>
                    void act(() => api.patchToken(instance.id, { hidden: !instance.hidden }))
                  }
                >
                  {instance.hidden ? t('studio.hidden') : t('studio.visible')}
                </Button>
                <Button
                  size="touch"
                  variant="ghost"
                  className="shrink-0 px-3"
                  disabled={busy}
                  aria-label={t('studio.remove', { name: instance.label })}
                  onClick={() => void act(() => api.deleteToken(instance.id))}
                >
                  <X className="size-4" aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
