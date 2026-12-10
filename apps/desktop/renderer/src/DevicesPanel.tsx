import { DEVICE_CLASSES, DEVICE_LABEL_MAX, type DeviceClass } from '@innboard/domain';
import type { Api } from '@innboard/client';
import { SLOW_ROUND_TRIP_MS, type GmDevice, type GmDevicesModule } from '@innboard/contracts';
import { useState, type FormEvent } from 'react';
import { useTranslation } from '@innboard/i18n/react';
import { Badge, Button, Input } from '@innboard/ui';
import { QrPanel } from './QrPanel.js';

export interface DevicesPanelProps {
  devices: GmDevicesModule;
  api: Api;
  busy: boolean;
  onAssign(id: string, deviceClass: DeviceClass): void;
  onLabel(id: string, label: string | null): void;
  onRevoke(id: string): void;
  onError(error: unknown): void;
}

/** The link's round trip: plain, or "Slow link" in words (never colour alone) above the threshold. */
function RoundTrip({ ms }: { ms: number }) {
  const { t } = useTranslation('devices');
  const slow = ms > SLOW_ROUND_TRIP_MS;
  return (
    <Badge variant={slow ? 'warning' : 'outline'} data-testid="device-round-trip">
      {t(slow ? 'connected.slow' : 'connected.roundTrip', { ms })}
    </Badge>
  );
}

/** The GM's own name for a device. Saving an emptied field clears it. The draft restarts from the saved label. */
function LabelEditor({
  device,
  onLabel,
  busy,
}: {
  device: GmDevice;
  onLabel: DevicesPanelProps['onLabel'];
  busy: boolean;
}) {
  const { t } = useTranslation('devices');
  const [draft, setDraft] = useState(device.label ?? '');
  const save = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = draft.trim();
    onLabel(device.id, trimmed === '' ? null : trimmed);
  };
  return (
    <form className="flex flex-wrap items-center gap-2" onSubmit={save}>
      <Input
        aria-label={t('label.field')}
        placeholder={t('label.placeholder')}
        value={draft}
        maxLength={DEVICE_LABEL_MAX}
        disabled={busy}
        className="w-full sm:w-64"
        onChange={(event) => setDraft(event.target.value)}
      />
      <Button type="submit" size="touch" variant="secondary" disabled={busy}>
        {t('label.save')}
      </Button>
      {device.label !== null && (
        <Button
          type="button"
          size="touch"
          variant="outline"
          disabled={busy}
          onClick={() => {
            setDraft('');
            onLabel(device.id, null);
          }}
        >
          {t('label.clear')}
        </Button>
      )}
    </form>
  );
}

function ClassButtons({
  device,
  onAssign,
  busy,
}: {
  device: GmDevice;
  onAssign: DevicesPanelProps['onAssign'];
  busy: boolean;
}) {
  const { t } = useTranslation('devices');
  return (
    <div className="flex flex-wrap gap-2">
      {DEVICE_CLASSES.map((deviceClass) => (
        <Button
          key={deviceClass}
          size="touch"
          variant={device.deviceClass === deviceClass ? 'secondary' : 'outline'}
          disabled={busy || device.deviceClass === deviceClass}
          aria-pressed={device.deviceClass === deviceClass}
          aria-label={t('assignAs', { class: t(`class.${deviceClass}`) })}
          onClick={() => onAssign(device.id, deviceClass)}
        >
          {t(`class.${deviceClass}`)}
        </Button>
      ))}
    </div>
  );
}

/** The contents of Session mode's Devices pane (DESIGN_SYSTEM §9.4.1): who is waiting, who is set up, and the QR codes. */
export function DevicesPanel({
  devices,
  api,
  busy,
  onAssign,
  onLabel,
  onRevoke,
  onError,
}: DevicesPanelProps) {
  const { t } = useTranslation('devices');
  const waiting = devices.devices.filter((device) => device.status === 'WAITING');
  const setUp = devices.devices.filter((device) => device.status === 'ASSIGNED');

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="waiting-title" className="flex flex-col gap-3">
        <h3 id="waiting-title" className="text-lg font-semibold">
          {t('waiting.title')}
        </h3>
        {waiting.length === 0 ? (
          <p className="text-sm text-foreground-secondary" data-testid="waiting-empty">
            {t('waiting.empty')}
          </p>
        ) : (
          <>
            <p className="text-sm text-foreground-secondary">{t('waiting.hint')}</p>
            <ul className="flex flex-col gap-3">
              {waiting.map((device) => (
                <li
                  key={device.id}
                  className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3"
                  data-testid="waiting-device"
                >
                  <div className="flex items-baseline gap-3">
                    <span
                      className="text-3xl font-semibold tabular-nums text-primary"
                      data-testid="waiting-id"
                    >
                      {device.shortId}
                    </span>
                    <span className="text-sm text-foreground-secondary">{device.name}</span>
                    {device.label !== null && (
                      <span className="text-sm font-medium" data-testid="device-label">
                        {device.label}
                      </span>
                    )}
                  </div>
                  <LabelEditor
                    key={device.label ?? ''}
                    device={device}
                    onLabel={onLabel}
                    busy={busy}
                  />
                  <ClassButtons device={device} onAssign={onAssign} busy={busy} />
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section aria-labelledby="setup-title" className="flex flex-col gap-3">
        <h3 id="setup-title" className="text-lg font-semibold">
          {t('connected.title')}
        </h3>
        {setUp.length === 0 ? (
          <p className="text-sm text-foreground-secondary" data-testid="setup-empty">
            {t('connected.empty')}
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {setUp.map((device) => (
              <li
                key={device.id}
                className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3"
                data-testid="set-up-device"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xl font-semibold tabular-nums">{device.shortId}</span>
                  <span className="text-sm text-foreground-secondary">{device.name}</span>
                  {device.label !== null && (
                    <span className="text-sm font-medium" data-testid="device-label">
                      {device.label}
                    </span>
                  )}
                  <Badge variant="outline">
                    {device.deviceClass ? t(`class.${device.deviceClass}`) : ''}
                  </Badge>
                  <Badge variant={device.online ? 'success' : 'secondary'}>
                    {device.online ? t('connected.online') : t('connected.offline')}
                  </Badge>
                  {device.online && device.roundTripMs !== null && (
                    <RoundTrip ms={device.roundTripMs} />
                  )}
                </div>
                <LabelEditor
                  key={device.label ?? ''}
                  device={device}
                  onLabel={onLabel}
                  busy={busy}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <ClassButtons device={device} onAssign={onAssign} busy={busy} />
                  <Button
                    size="touch"
                    variant="outline"
                    disabled={busy}
                    onClick={() => onRevoke(device.id)}
                  >
                    {t('disconnect')}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Keyed by the session state, so a code shown in one session is never carried into the next. */}
      <QrPanel
        key={devices.mode}
        api={api}
        sessionOpen={devices.mode === 'SESSION'}
        onError={onError}
      />
    </div>
  );
}
