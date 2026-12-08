import type { Api } from '@innboard/client';
import type { GmDevicesModule, GmHandout } from '@innboard/contracts';
import { INTERACTIVE_TARGET } from '@innboard/domain';
import { useTranslation } from '@innboard/i18n/react';
import { Button } from '@innboard/ui';

/** A place a handout can be shown (API §15.9): the tablets together, or one TV. */
export interface ScreenChoice {
  /** What the server calls it: `INTERACTIVE_TARGET`, or a display device's id. */
  target: string;
  /** What the GM calls it: the tablet, or a TV by its label, or by its short ID when it has none. */
  name: string;
}

/** The screens a handout can go on: the tablet, and every TV the GM has assigned (not a waiting or revoked device). */
export function screensOf(
  devices: GmDevicesModule | null,
  names: { tablet: string; tv(name: string): string },
): ScreenChoice[] {
  const tvs = (devices?.devices ?? []).filter(
    (device) => device.status === 'ASSIGNED' && device.deviceClass === 'DISPLAY',
  );
  return [
    { target: INTERACTIVE_TARGET, name: names.tablet },
    ...tvs.map((device) => ({
      target: device.id,
      name: names.tv(device.label ?? device.shortId),
    })),
  ];
}

/** Where one published document can go: a button per screen. The screens already showing it are pressed. */
export function ShowOn({
  handout,
  screens,
  api,
  busy,
  act,
  before,
}: {
  /** What has to happen first: the studio's editor saves what was typed, so the screen shows it. */
  before?: () => Promise<unknown>;
  handout: GmHandout;
  screens: ScreenChoice[];
  api: Api;
  busy: boolean;
  act(action: () => Promise<unknown>): Promise<void>;
}) {
  const { t } = useTranslation('handouts');
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="text-sm font-medium text-foreground-secondary">{t('show.title')}</legend>
      <div className="flex flex-wrap gap-2">
        {screens.map((screen) => (
          <Button
            key={screen.target}
            size="touch"
            variant="outline"
            aria-pressed={handout.shownOn.includes(screen.target)}
            disabled={busy}
            onClick={() => {
              const show = () => api.showHandout(screen.target, handout.id);
              void act(() => (before ? before().then(show) : show()));
            }}
          >
            {screen.name}
          </Button>
        ))}
      </div>
    </fieldset>
  );
}

/** What each screen shows right now, with the one action that ends the moment: back to the map, per screen. */
export function ScreensPanel({
  screens,
  library,
  api,
  busy,
  act,
}: {
  screens: ScreenChoice[];
  library: GmHandout[];
  api: Api;
  busy: boolean;
  act(action: () => Promise<unknown>): Promise<void>;
}) {
  const { t } = useTranslation('handouts');
  return (
    <section aria-labelledby="screens-title" className="flex flex-col gap-2">
      <div>
        <h2 id="screens-title" className="text-2xl font-semibold">
          {t('screens.title')}
        </h2>
        <p className="text-sm text-foreground-secondary">{t('screens.hint')}</p>
      </div>
      <ul className="flex flex-col gap-2">
        {screens.map((screen) => {
          const showing = library.find((handout) => handout.shownOn.includes(screen.target));
          return (
            <li
              key={screen.target}
              data-testid="screen-row"
              className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border p-3"
            >
              <p className="min-w-0 break-words">
                <span className="font-medium">{screen.name}</span>
                <span className="text-foreground-secondary"> · </span>
                <span>{showing ? showing.title : t('screens.map')}</span>
              </p>
              {showing && (
                <Button
                  size="touch"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void act(() => api.showHandout(screen.target, null))}
                >
                  {t('screens.back')}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
