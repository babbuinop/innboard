import type { ReactNode } from 'react';
import type { Api } from '@innboard/client';
import type { GmTokenDefinition, GmTokenInstance, GmTokensModule } from '@innboard/contracts';
import { useTranslation } from '@innboard/i18n/react';
import type { LiftPointer } from '@innboard/map-engine';
import { Badge, Button } from '@innboard/ui';
import { TokenChip } from './TokenChip.js';
import { heldNew, heldOnMap, type HeldToken } from './token-hand.js';

export interface TokensPaneProps {
  tokens: GmTokensModule | null;
  /** The map on the table, or `null` when nothing is. */
  mapId: string | null;
  /** Whether that map is drawn, so that a token can be dropped on it. */
  droppable: boolean;
  api: Api;
  busy: boolean;
  act(action: () => Promise<unknown>): Promise<void>;
  /** Whether a token placed from here is hidden from the table. */
  hiddenNew: boolean;
  onHiddenNew(hidden: boolean): void;
  onLift(held: HeldToken, pointer: LiftPointer): void;
  /** Enter or Space on a coin: the keyboard takes the token to the map. */
  onPickUp(held: HeldToken): void;
}

/**
 * The coin a token is taken by: a 44 px target that a finger drags without scrolling the pane, and a button that
 * picks it up from the keyboard.
 */
export function Coin({
  held,
  label,
  disabled,
  onLift,
  onPickUp,
}: {
  held: HeldToken;
  label: string;
  disabled: boolean;
  onLift: TokensPaneProps['onLift'];
  onPickUp: TokensPaneProps['onPickUp'];
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      className="inline-flex size-11 shrink-0 cursor-grab touch-none select-none items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50"
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        // No text selection and no native drag of the page while the token travels.
        event.preventDefault();
        onLift(held, event);
      }}
      onClick={(event) => {
        // A click no pointer made (Enter, Space, a screen reader): a mouse or a finger drags instead.
        if (event.detail === 0) onPickUp(held);
      }}
    >
      <TokenChip look={held} />
    </button>
  );
}

/**
 * Session mode's Tokens and PCs pane (DESIGN_SYSTEM §11.2): every player character and token, on the map on the table
 * or off it. A coin is dragged onto the map, or picked up from the keyboard; a token that is on the map can also be
 * shown or hidden.
 */
export function TokensPane({
  tokens,
  mapId,
  droppable,
  api,
  busy,
  act,
  hiddenNew,
  onHiddenNew,
  onLift,
  onPickUp,
}: TokensPaneProps) {
  const { t } = useTranslation('tokens');
  if (!mapId)
    return (
      <p className="text-foreground-secondary" data-testid="place-no-map">
        {t('place.noMapSession')}
      </p>
    );

  const definitions = tokens?.definitions ?? [];
  const onMap = tokens?.instances.filter((instance) => instance.mapId === mapId) ?? [];
  const coin = (held: HeldToken, label: string) => (
    <Coin held={held} label={label} disabled={!droppable} onLift={onLift} onPickUp={onPickUp} />
  );
  const newCoin = (definition: GmTokenDefinition) =>
    coin(heldNew(definition, hiddenNew), t('pane.place', { name: definition.name }));
  const moveCoin = (definition: GmTokenDefinition, instance: GmTokenInstance) =>
    coin(heldOnMap(definition, instance, 'pane'), t('pane.move', { name: instance.label }));
  const status = (there: boolean) =>
    there ? (
      <Badge variant="success">{t('pane.onMap')}</Badge>
    ) : (
      <span className="text-sm text-muted-foreground">{t('pane.offMap')}</span>
    );
  const visibility = (instance: GmTokenInstance) => (
    <>
      {instance.hidden && <Badge variant="warning">{t('place.hiddenBadge')}</Badge>}
      <Button
        size="touch"
        variant="outline"
        disabled={busy}
        aria-label={
          instance.hidden
            ? t('pane.show', { name: instance.label })
            : t('pane.hide', { name: instance.label })
        }
        onClick={() => void act(() => api.patchToken(instance.id, { hidden: !instance.hidden }))}
      >
        {instance.hidden ? t('place.show') : t('place.hide')}
      </Button>
    </>
  );
  const name = (text: string) => <span className="min-w-0 flex-1 break-words">{text}</span>;
  const characters = definitions.filter((definition) => definition.characterId !== null);
  const others = definitions.filter((definition) => definition.characterId === null);
  const group = (title: string, children: ReactNode) => (
    <section className="flex flex-col gap-1">
      <h3 className="text-xs uppercase tracking-wide text-muted-foreground">{title}</h3>
      <ul className="flex flex-col gap-1">{children}</ul>
    </section>
  );

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-foreground-secondary">{t('pane.hint')}</p>
      <label className="flex min-h-11 items-center gap-2">
        <input
          type="checkbox"
          className="size-5"
          checked={hiddenNew}
          onChange={(event) => onHiddenNew(event.target.checked)}
        />
        {t('place.hidden')}
      </label>
      {tokens && definitions.length === 0 && (
        <p className="text-foreground-secondary">{t('pane.empty')}</p>
      )}
      {characters.length > 0 &&
        group(
          t('pane.characters'),
          characters.map((definition) => {
            // A player character stands on a map once.
            const instance = onMap.find((candidate) => candidate.definitionId === definition.id);
            return (
              <li
                key={definition.id}
                data-testid="pane-token"
                className="flex min-h-11 flex-wrap items-center gap-2"
              >
                {instance ? moveCoin(definition, instance) : newCoin(definition)}
                {name(definition.name)}
                {status(instance !== undefined)}
                {instance && visibility(instance)}
              </li>
            );
          }),
        )}
      {others.length > 0 &&
        group(
          t('pane.tokens'),
          others.map((definition) => {
            const copies = onMap.filter((instance) => instance.definitionId === definition.id);
            return (
              <li key={definition.id} className="flex flex-col gap-1">
                <div data-testid="pane-token" className="flex min-h-11 items-center gap-2">
                  {newCoin(definition)}
                  {name(definition.name)}
                  {status(copies.length > 0)}
                </div>
                {copies.length > 0 && (
                  <ul className="flex flex-col gap-1 pl-6">
                    {copies.map((instance) => (
                      <li
                        key={instance.id}
                        data-testid="pane-copy"
                        className="flex min-h-11 flex-wrap items-center gap-2"
                      >
                        {moveCoin(definition, instance)}
                        {name(instance.label)}
                        {visibility(instance)}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          }),
        )}
    </div>
  );
}
