import { useEffect, useState } from 'react';
import type { Api } from '@innboard/client';
import type { QrData } from '@innboard/contracts';
import { useTranslation } from '@innboard/i18n/react';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  QrCode,
} from '@innboard/ui';
import { formatRemaining } from './time.js';

interface Shown {
  qr: QrData;
  expiresAt?: string;
}

/** Ticks once a second while `active`, so a countdown stays honest. */
function useTicker(active: boolean, setNow: (now: number) => void): void {
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active, setNow]);
}

/**
 * The QR codes (API §17.7). They are drawn on this console only, never on a TV or in a log, because
 * two of them are secrets: the tablet code lasts five minutes and works once; the GM-screen code IS the key.
 */
export function QrPanel({
  api,
  sessionOpen,
  onError,
}: {
  api: Api;
  sessionOpen: boolean;
  onError: (error: unknown) => void;
}) {
  const { t } = useTranslation('devices');
  const [join, setJoin] = useState<Shown | null>(null);
  const [tablet, setTablet] = useState<Shown | null>(null);
  const [gm, setGm] = useState<Shown | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useTicker(tablet !== null, setNow);

  // The join code carries no secret, so it is shown as soon as there is a session. The others only on request.
  useEffect(() => {
    if (!sessionOpen) return;
    let cancelled = false;
    api
      .genericQr()
      .then((data) => !cancelled && setJoin({ qr: data.qr }))
      .catch(onError);
    return () => {
      cancelled = true;
    };
    // `api` and `onError` are stable for the life of the console.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionOpen]);

  if (!sessionOpen) {
    return (
      <section aria-labelledby="qr-title" className="flex flex-col gap-3">
        <h3 id="qr-title" className="text-lg font-semibold">
          {t('qr.title')}
        </h3>
        <p className="text-sm text-foreground-secondary" data-testid="qr-needs-session">
          {t('qr.needSession')}
        </p>
      </section>
    );
  }

  const tabletLeft = tablet?.expiresAt ? Date.parse(tablet.expiresAt) - now : null;
  const tabletExpired = tabletLeft !== null && tabletLeft <= 0;

  return (
    <section aria-labelledby="qr-title" className="flex flex-col gap-4">
      <h3 id="qr-title" className="text-lg font-semibold">
        {t('qr.title')}
      </h3>

      <Card>
        <CardHeader>
          <CardTitle>{t('qr.join')}</CardTitle>
          <CardDescription>{t('qr.joinHelp')}</CardDescription>
        </CardHeader>
        <CardContent>
          {join && (
            <QrCode
              className="max-w-48"
              size={join.qr.size}
              path={join.qr.path}
              label={t('qr.alt', { name: t('qr.join') })}
            />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('qr.tablet')}</CardTitle>
          <CardDescription>{t('qr.tabletHelp')}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {tablet && !tabletExpired && (
            <>
              <QrCode
                className="max-w-48"
                size={tablet.qr.size}
                path={tablet.qr.path}
                label={t('qr.alt', { name: t('qr.tablet') })}
              />
              {tabletLeft !== null && (
                <p className="text-sm tabular-nums" data-testid="tablet-countdown">
                  {t('qr.tabletExpires', { time: formatRemaining(tabletLeft) })}
                </p>
              )}
            </>
          )}
          {tabletExpired && (
            <p className="text-sm text-warning" data-testid="tablet-expired">
              {t('qr.tabletExpired')}
            </p>
          )}
          <Button
            variant="outline"
            size="touch"
            onClick={() =>
              api
                .tabletQr()
                .then((data) => {
                  setNow(Date.now());
                  setTablet({ qr: data.qr, expiresAt: data.expiresAt });
                })
                .catch(onError)
            }
          >
            {t('qr.tabletNew')}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('qr.gm')}</CardTitle>
          <CardDescription>{t('qr.gmHelp')}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {gm && (
            <QrCode
              className="max-w-48"
              size={gm.qr.size}
              path={gm.qr.path}
              label={t('qr.alt', { name: t('qr.gm') })}
            />
          )}
          <Button
            variant="outline"
            size="touch"
            onClick={() =>
              gm
                ? setGm(null)
                : api
                    .gmQr()
                    .then((data) => setGm({ qr: data.qr }))
                    .catch(onError)
            }
          >
            {gm ? t('qr.hide') : t('qr.show')}
          </Button>
        </CardContent>
      </Card>
    </section>
  );
}
