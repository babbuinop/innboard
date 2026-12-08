import { useCallback, useEffect, useState } from 'react';
import type { Api } from '@innboard/client';
import type { Backup } from '@innboard/contracts';
import { formatBytes, formatDate, formatDateTime, normalizeLocale } from '@innboard/i18n';
import { useTranslation } from '@innboard/i18n/react';
import { ConfirmButton } from './ConfirmButton.js';

/** The open campaign's backups (ADR-038): restore one, or delete a manual one. */
export function BackupsList({
  campaignId,
  locked,
  version,
  api,
  busy,
  act,
}: {
  campaignId: string;
  /** Restore is refused while a session runs; the list is read again when that changes. */
  locked: boolean;
  /** Changes when the page has made a backup. */
  version: number;
  api: Api;
  busy: boolean;
  act(action: () => Promise<unknown>): Promise<void>;
}) {
  const { t, i18n } = useTranslation('campaigns');
  const locale = normalizeLocale(i18n.language) ?? 'en';
  // `null` until read; a failed read must not look like an empty list.
  const [backups, setBackups] = useState<Backup[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [restored, setRestored] = useState(false);
  const read = useCallback(
    () =>
      api
        .backups(campaignId)
        .then((found) => {
          setBackups(found);
          setFailed(false);
        })
        .catch(() => setFailed(true)),
    [api, campaignId],
  );
  useEffect(() => void read(), [read, locked, version]);

  return (
    <section
      className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4"
      data-testid="backups"
    >
      <h2 className="text-lg font-semibold">{t('backup.title')}</h2>
      {restored && (
        <p className="text-sm text-foreground-secondary" role="status">
          {t('backup.restored')}
        </p>
      )}
      {failed && (
        <p className="text-sm text-foreground-secondary" role="alert">
          {t('backup.unread')}
        </p>
      )}
      {backups?.length === 0 && (
        <p className="text-sm text-foreground-secondary">{t('backup.empty')}</p>
      )}
      <ul className="flex flex-col gap-3">
        {backups?.map((backup) => {
          const date = formatDateTime(locale, backup.createdAt);
          const { session } = backup;
          const details = [
            t(`backup.${backup.kind}`),
            session &&
              (session.title ??
                t('sessions:name', {
                  number: session.number,
                  date: formatDate(locale, session.startedAt),
                })),
            formatBytes(locale, backup.size),
          ];
          return (
            <li
              key={backup.file}
              className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3"
            >
              <div className="min-w-0">
                <p className="font-semibold">{date}</p>
                <p className="text-sm text-foreground-secondary">
                  {details.filter(Boolean).join(' · ')}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <ConfirmButton
                  label={t('backup.restore')}
                  question={t('backup.restoreAsk', { date })}
                  disabled={busy || locked}
                  onConfirm={() => {
                    setRestored(false);
                    void act(async () => {
                      await api.restoreBackup(campaignId, backup.file);
                      setRestored(true);
                    }).then(read);
                  }}
                />
                {backup.kind === 'manual' && (
                  <ConfirmButton
                    label={t('backup.delete')}
                    question={t('backup.deleteAsk', { date })}
                    disabled={busy}
                    onConfirm={() =>
                      void act(() => api.deleteBackup(campaignId, backup.file)).then(read)
                    }
                  />
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
