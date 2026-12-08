import { useCallback, useEffect, useState } from 'react';
import { Download, FolderX, Save } from 'lucide-react';
import type { Api } from '@innboard/client';
import type { GmCampaignModule, NameProblemResponse } from '@innboard/contracts';
import { CAMPAIGN_DESCRIPTION_MAX, CAMPAIGN_NAME_MAX } from '@innboard/domain';
import { useTranslation } from '@innboard/i18n/react';
import { Button, Input, Label, Textarea } from '@innboard/ui';
import { BackupsList } from './BackupsList.js';

// A hint only, to spare a refused request: the server decides from the socket address (auth.ts), never from the host.
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

/** The open campaign (ADR-030): its name, renaming it, and closing it to go back to the library. */
export function CampaignPage({
  campaign,
  locked,
  api,
  busy,
  act,
}: {
  campaign: NonNullable<GmCampaignModule>;
  /** The open campaign cannot change while a session runs (ADR-030). */
  locked: boolean;
  api: Api;
  busy: boolean;
  act(action: () => Promise<unknown>): Promise<void>;
}) {
  const { t } = useTranslation('campaigns');
  // The campaign's new name while the GM is typing it; `null` when not renaming.
  const [renaming, setRenaming] = useState<string | null>(null);
  // The description while the GM is typing it; `null` when not describing.
  const [describing, setDescribing] = useState<string | null>(null);
  // Whether the campaign's pack code still waits for the GM's yes; "Not now" hides the question until the next open.
  const [askPack, setAskPack] = useState(false);
  const readPack = useCallback(
    () =>
      // The library answers only on the GM's computer (loopback, API §8): from the iPad it is a 403 in the console.
      !LOOPBACK_HOSTS.has(window.location.hostname)
        ? Promise.resolve()
        : api
            .campaigns()
            .then((all) => {
              const entry = all.find((one) => one.id === campaign.id);
              setAskPack(entry !== undefined && entry.hasPack && !entry.packConfirmed);
            })
            .catch(() => setAskPack(false)),
    [api, campaign.id],
  );
  useEffect(() => void readPack(), [readPack]);

  const [backedUp, setBackedUp] = useState(false);
  const [backupsMade, setBackupsMade] = useState(0);
  const onGmComputer = LOOPBACK_HOSTS.has(window.location.hostname);

  // What is on disk with a name another system would refuse (ADR-038), read when the campaign opens.
  const [badNames, setBadNames] = useState<NameProblemResponse[]>([]);
  useEffect(() => {
    api
      .nameProblems()
      .then(setBadNames)
      .catch(() => setBadNames([]));
  }, [api, campaign.id]);

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-8 p-8">
      {askPack && (
        <div
          className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4"
          role="alert"
          data-testid="pack-confirm"
        >
          <h2 className="text-lg font-semibold">{t('pack.title')}</h2>
          <p className="text-sm text-foreground-secondary">{t('pack.body')}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="touch"
              disabled={busy || locked}
              data-testid="pack-confirm-yes"
              onClick={() =>
                void act(async () => {
                  await api.confirmCampaignPack(campaign.id);
                  await readPack();
                })
              }
            >
              {t('pack.confirm')}
            </Button>
            <Button size="touch" variant="outline" onClick={() => setAskPack(false)}>
              {t('pack.decline')}
            </Button>
          </div>
        </div>
      )}
      {badNames.length > 0 && (
        <section
          className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4"
          data-testid="name-problems"
        >
          <h2 className="text-lg font-semibold">{t('names.title')}</h2>
          <p className="text-sm text-foreground-secondary">{t('names.body')}</p>
          <ul className="flex flex-col gap-1 text-sm">
            {badNames.map((problem) => (
              <li key={problem.path} className="break-all">
                <span className="font-semibold">{problem.path}</span>{' '}
                {t(`errors:validation.${problem.code}`, problem.params ?? {})}
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-4">
        {renaming === null ? (
          <div className="min-w-0" data-testid="open-campaign">
            <p className="text-xs text-muted-foreground">{t('header.label')}</p>
            <h1 className="truncate text-3xl font-semibold">{campaign.name}</h1>
            {campaign.description && (
              <p className="text-sm text-foreground-secondary" data-testid="campaign-description">
                {campaign.description}
              </p>
            )}
          </div>
        ) : (
          <form
            className="flex min-w-64 flex-1 flex-wrap items-end gap-2"
            data-testid="campaign-rename-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (!renaming.trim()) return;
              void act(() => api.renameCampaign(campaign.id, renaming.trim())).then(() =>
                setRenaming(null),
              );
            }}
          >
            <div className="flex min-w-48 flex-1 flex-col gap-1">
              <Label htmlFor="campaign-rename-input">{t('header.renameLabel')}</Label>
              <Input
                id="campaign-rename-input"
                value={renaming}
                maxLength={CAMPAIGN_NAME_MAX}
                autoFocus
                onChange={(event) => setRenaming(event.target.value)}
              />
            </div>
            <Button type="submit" size="touch" disabled={busy || !renaming.trim()}>
              {t('header.save')}
            </Button>
          </form>
        )}
        {describing !== null && (
          <form
            className="flex w-full flex-wrap items-end gap-2"
            data-testid="campaign-describe-form"
            onSubmit={(event) => {
              event.preventDefault();
              // Blank clears it: the server turns it into none.
              void act(() => api.describeCampaign(campaign.id, describing.trim() || null)).then(
                () => setDescribing(null),
              );
            }}
          >
            <div className="flex min-w-48 flex-1 flex-col gap-1">
              <Label htmlFor="campaign-describe-input">{t('header.descriptionLabel')}</Label>
              <Textarea
                id="campaign-describe-input"
                value={describing}
                maxLength={CAMPAIGN_DESCRIPTION_MAX}
                autoFocus
                onChange={(event) => setDescribing(event.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                {t('header.descriptionCount', {
                  length: describing.length,
                  max: CAMPAIGN_DESCRIPTION_MAX,
                })}
              </p>
            </div>
            <Button type="submit" size="touch" disabled={busy}>
              {t('header.save')}
            </Button>
          </form>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="touch"
            variant="outline"
            data-testid="campaign-describe"
            disabled={busy}
            onClick={() => setDescribing(describing === null ? (campaign.description ?? '') : null)}
          >
            {t('header.describe')}
          </Button>
          <Button
            size="touch"
            variant="outline"
            data-testid="campaign-rename"
            disabled={busy}
            onClick={() => setRenaming(renaming === null ? campaign.name : null)}
          >
            {t('header.rename')}
          </Button>
          {/* Backups answer only on the GM's computer, like the library. */}
          {onGmComputer && (
            <Button
              size="touch"
              variant="outline"
              data-testid="campaign-backup"
              disabled={busy}
              onClick={() => {
                setBackedUp(false);
                void act(async () => {
                  await api.backUpCampaign(campaign.id);
                  setBackedUp(true);
                  setBackupsMade((made) => made + 1);
                });
              }}
            >
              <Save className="size-4" aria-hidden="true" />
              {t('backup.now')}
            </Button>
          )}
          {onGmComputer && (
            <Button
              size="touch"
              variant="outline"
              data-testid="campaign-export"
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  // The desktop app asks where to save a download; a browser on this computer downloads it.
                  // shortcut: the file is held in memory on its way; stream it if campaigns reach gigabytes.
                  const { name, file } = await api.exportCampaign(campaign.id);
                  const link = document.createElement('a');
                  link.href = URL.createObjectURL(file);
                  link.download = name;
                  link.click();
                  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
                })
              }
            >
              <Download className="size-4" aria-hidden="true" />
              {t('header.export')}
            </Button>
          )}
          <Button
            size="touch"
            variant="outline"
            data-testid="campaign-close"
            disabled={busy || locked}
            aria-describedby={locked ? 'campaign-locked' : undefined}
            onClick={() => void act(() => api.closeCampaign())}
          >
            <FolderX className="size-4" aria-hidden="true" />
            {t('header.close')}
          </Button>
          {backedUp && (
            <p className="w-full text-sm text-foreground-secondary" role="status">
              {t('backup.done')}
            </p>
          )}
          {locked && (
            <p
              id="campaign-locked"
              className="w-full text-sm text-foreground-secondary"
              data-testid="campaign-locked"
            >
              {t('header.locked')}
            </p>
          )}
        </div>
      </div>
      {onGmComputer && (
        <BackupsList
          campaignId={campaign.id}
          locked={locked}
          version={backupsMade}
          api={api}
          busy={busy}
          act={act}
        />
      )}
    </main>
  );
}
