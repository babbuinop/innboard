import { useId, useState } from 'react';
import type { Backup } from '@innboard/contracts';
import { formatBytes, formatDateTime, normalizeLocale } from '@innboard/i18n';
import { useTranslation } from '@innboard/i18n/react';
import { Button, Input, Label } from '@innboard/ui';
import { ConfirmButton } from './ConfirmButton.js';

/**
 * The backups of a campaign whose folder is lost, or that the library no longer has (ADR-038): rebuild it from one
 * into an empty folder, chosen with the system's picker in the desktop app and typed in a browser.
 */
export function RestorableBackups({
  backups,
  disabled,
  onRestore,
  onDelete,
}: {
  backups: Backup[];
  disabled: boolean;
  onRestore(file: string, path: string): void;
  /** Only for a campaign the library no longer has. */
  onDelete?: (file: string) => void;
}) {
  const { t, i18n } = useTranslation('campaigns');
  const locale = normalizeLocale(i18n.language) ?? 'en';
  const pathId = useId();
  const [path, setPath] = useState('');
  const pickFolder = typeof window === 'undefined' ? undefined : window.innBoard?.pickFolder;

  if (backups.length === 0)
    return <p className="text-sm text-foreground-secondary">{t('backup.empty')}</p>;
  return (
    <div className="flex flex-col gap-3">
      {!pickFolder && (
        <div className="flex flex-col gap-1">
          <Label htmlFor={pathId}>{t('rebuild.path')}</Label>
          <Input
            id={pathId}
            value={path}
            placeholder={t('add.placeholder')}
            disabled={disabled}
            onChange={(event) => setPath(event.target.value)}
          />
        </div>
      )}
      <ul className="flex flex-col gap-3">
        {backups.map((backup) => {
          const date = formatDateTime(locale, backup.createdAt);
          return (
            <li
              key={backup.file}
              className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3"
            >
              <div className="min-w-0">
                <p className="font-semibold">{date}</p>
                <p className="text-sm text-foreground-secondary">
                  {`${t(`backup.${backup.kind}`)} · ${formatBytes(locale, backup.size)}`}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="touch"
                  variant="outline"
                  data-testid="backup-rebuild"
                  disabled={disabled || (!pickFolder && !path.trim())}
                  onClick={() => {
                    if (!pickFolder) return onRestore(backup.file, path.trim());
                    void pickFolder().then((picked) => {
                      if (picked) onRestore(backup.file, picked);
                    });
                  }}
                >
                  {t('backup.restore')}
                </Button>
                {onDelete && (
                  <ConfirmButton
                    label={t('backup.delete')}
                    question={t('backup.deleteAsk', { date })}
                    disabled={disabled}
                    onConfirm={() => onDelete(backup.file)}
                  />
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
