import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, createApi, type Api } from '@innboard/client';
import type { DeviceSelf, QrData } from '@innboard/contracts';
import { translateError } from '@innboard/i18n';
import { useTranslation } from '@innboard/i18n/react';
import { QrCode } from '@innboard/ui';
import { navigate as defaultNavigate } from '../router.js';
import { defaultRealtime, useConnection, type Realtime } from '../useConnection.js';
import { ConnectionBadge } from './ConnectionBadge.js';

export interface JoinViewProps {
  api?: Api;
  realtime?: Realtime;
  navigate?: (path: string) => void;
  /** The `?t=` token of a tablet QR code, if the page was opened from one. */
  token?: string | null;
  /** Called once the token has been read, so the page can remove it from the address bar. */
  onTokenUsed?: () => void;
}

const defaultApi = createApi({ view: 'join' });

/**
 * What an unassigned device shows (DESIGN_SYSTEM §9.9): a short ID and nothing of the campaign.
 * It moves on by itself as soon as the GM assigns it.
 */
export function JoinView({
  api = defaultApi,
  realtime = defaultRealtime,
  navigate = defaultNavigate,
  token = null,
  onTokenUsed,
}: JoinViewProps) {
  const { t, i18n } = useTranslation(['common', 'table', 'errors']);
  const [self, setSelf] = useState<DeviceSelf | null>(null);
  const [qr, setQr] = useState<QrData | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const pendingToken = useRef(token);

  const fail = useCallback(
    (error: unknown) => {
      const code = error instanceof ApiError ? error.code : 'INTERNAL_ERROR';
      setProblem(translateError(t, code, error instanceof ApiError ? error.details : []).message);
    },
    [t],
  );

  // Joining is idempotent: the same cookie is the same device. Running it again after a disconnect
  // gives the device a brand new identity, which is what the GM's "Disconnect" means.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        let me = await api.join();
        const used = pendingToken.current;
        if (used && me.status === 'WAITING') {
          pendingToken.current = null;
          onTokenUsed?.();
          try {
            me = await api.redeem(used);
          } catch (error) {
            if (!cancelled) fail(error);
          }
        }
        if (cancelled) return;
        if (me.view !== 'join') {
          navigate(`/${me.view}`);
          return;
        }
        setSelf(me);
      } catch (error) {
        if (!cancelled) fail(error);
      }
    })();
    return () => {
      cancelled = true;
    };
    // `round` restarts the join; the other inputs are stable for the life of the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round]);

  // The generic QR code is public. From the GM's own computer it needs a session, so it is simply absent.
  useEffect(() => {
    api
      .genericQr()
      .then((data) => setQr(data.qr))
      .catch(() => setQr(null));
  }, [api]);

  // The connection needs the cookie that joining sets, so it opens only once the device has joined. A
  // disconnection or a refusal starts the join over, which gives a new identity and a new connection.
  const rejoin = () => {
    setSelf(null);
    setRound((n) => n + 1);
  };
  const { status } = useConnection('join', {
    realtime,
    enabled: self !== null,
    restartKey: round,
    onAssigned: (view) => navigate(`/${view}`),
    onDisconnected: rejoin,
    onDenied: rejoin,
  });

  return (
    <main
      data-testid="view-join"
      className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-6 p-6 text-center"
    >
      <h1 className="text-3xl font-semibold">{t('common:join.title')}</h1>
      <p className="text-foreground-secondary">{t('common:join.help')}</p>

      <div className="rounded-lg border border-border bg-card px-8 py-4 shadow-md">
        <p className="text-xs text-muted-foreground">{t('common:join.idLabel')}</p>
        <p
          className="text-4xl font-semibold tabular-nums text-primary"
          data-testid="device-id"
          lang={i18n.language}
        >
          {self?.shortId ?? '····'}
        </p>
      </div>

      {qr && (
        <figure className="flex w-44 flex-col items-center gap-2">
          <QrCode size={qr.size} path={qr.path} label={t('table:join.scan')} />
          <figcaption className="text-sm text-foreground-secondary">
            {t('table:join.scan')}
          </figcaption>
        </figure>
      )}

      {problem && (
        <p role="alert" className="text-sm text-destructive" data-testid="join-problem">
          {problem}
        </p>
      )}
      <ConnectionBadge status={status} />
    </main>
  );
}
