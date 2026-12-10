import { useCallback, useEffect, useId, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ChevronDown,
  ChevronRight,
  FolderInput,
  FolderOpen,
  FolderSearch,
  History,
  Trash2,
} from 'lucide-react';
import type { Api } from '@innboard/client';
import type { Backup, CampaignLibraryEntry, OrphanBackups } from '@innboard/contracts';
import { DEFAULT_LOCALE, NAME_LIMITS, isSupportedLocale } from '@innboard/domain';
import { formatDateTime } from '@innboard/i18n';
import { useTranslation } from '@innboard/i18n/react';
import { Badge, Button, Card, CardContent, Input, Label } from '@innboard/ui';
import { RestorableBackups } from './RestorableBackups.js';
import { TryDemo } from './TryDemo.js';

const UNAVAILABLE_LABEL = {
  MISSING: 'library.missing',
  TOO_NEW: 'library.tooNew',
  LOCKED: 'library.locked',
} as const;

/**
 * The campaign library (ADR-030, API §8), a Planning page: every campaign the console knows with
 * whether it can be opened, a way to open one, add a folder from anywhere on disk, point a moved one at its new
 * folder, remove one from the library (nothing is deleted), and a new campaign by name. In the desktop app the
 * system's folder picker fills the path; in a browser on the same computer the GM types it.
 */
export function CampaignLibrary({
  api,
  busy,
  act,
  openId,
  locked,
  onDemo,
}: {
  api: Api;
  busy: boolean;
  /** Runs a GM action with the console's busy and error handling. It must be stable across renders. */
  act(action: () => Promise<unknown>): Promise<void>;
  /** The open campaign, which the snapshot names; `null` when none is. */
  openId: string | null;
  /** While a session runs the library can be read, and nothing in it changed (ADR-030). */
  locked: boolean;
  /** Called once Try the demo campaign has made and opened the copy: the tour starts there. */
  onDemo?(): void;
}) {
  const { t, i18n } = useTranslation('campaigns');
  const nameId = useId();
  const addPathId = useId();
  const locatePathId = useId();
  const importId = useId();
  const [entries, setEntries] = useState<CampaignLibraryEntry[] | null>(null);
  const [name, setName] = useState('');
  const [addPath, setAddPath] = useState('');
  const [locating, setLocating] = useState<string | null>(null);
  const [locatePath, setLocatePath] = useState('');
  const [removing, setRemoving] = useState<string | null>(null);
  /** The lost campaign whose backups are shown. */
  const [rebuilding, setRebuilding] = useState<{ id: string; backups: Backup[] } | null>(null);
  const [orphans, setOrphans] = useState<OrphanBackups[]>([]);
  // The Archived list starts collapsed: those campaigns stay out of the way.
  const [showArchived, setShowArchived] = useState(false);
  const pickFolder = typeof window === 'undefined' ? undefined : window.innBoard?.pickFolder;
  const frozen = busy || locked;
  const archivedEntries = entries?.filter((entry) => entry.archived) ?? [];

  const reload = useCallback(async () => {
    // One after the other: an unreadable backups folder must not hide the library.
    setEntries(await api.campaigns());
    setOrphans(await api.orphanBackups());
  }, [api]);

  // Read when the library appears, and again when another campaign opens: the tour keeps the library on screen while
  // Try the demo campaign opens its copy.
  useEffect(() => void act(reload), [act, reload, openId]);

  const open = (id: string) => act(() => api.openCampaign(id));
  const create = (campaignName: string) =>
    act(async () => {
      const id = await api.createCampaign(campaignName);
      setName('');
      await api.openCampaign(id);
    });
  const add = (path: string) =>
    act(async () => {
      await api.addCampaignFolder(path);
      setAddPath('');
      await reload();
    });
  const importFile = (file: File) =>
    act(async () => {
      await api.importCampaign(file);
      await reload();
    });
  const locate = (id: string, path: string) =>
    act(async () => {
      await api.locateCampaign(id, path);
      setLocating(null);
      setLocatePath('');
      await reload();
    });
  const showBackups = (id: string) =>
    act(async () => setRebuilding({ id, backups: await api.backups(id) }));
  const rebuild = (id: string, file: string, path: string) =>
    act(async () => {
      await api.rebuildCampaign(id, file, path);
      setRebuilding(null);
      await reload();
    });
  const deleteOrphan = (id: string, file: string) =>
    act(async () => {
      await api.deleteBackup(id, file);
      await reload();
    });
  const archive = (id: string) =>
    act(async () => {
      await api.archiveCampaign(id);
      await reload();
    });
  const unarchive = (id: string) =>
    act(async () => {
      await api.unarchiveCampaign(id);
      await reload();
    });
  const forget = (id: string) =>
    act(async () => {
      await api.forgetCampaign(id);
      setRemoving(null);
      await reload();
    });

  /** The system's picker when there is one (desktop); `null` when cancelled or in a browser. */
  const pick = async (): Promise<string | null> => (pickFolder ? await pickFolder() : null);

  const when = (iso: string) =>
    formatDateTime(isSupportedLocale(i18n.language) ? i18n.language : DEFAULT_LOCALE, iso);

  return (
    <section
      className="flex flex-col gap-4"
      data-testid="campaign-library"
      aria-labelledby={`${nameId}-title`}
    >
      <div>
        <h1 id={`${nameId}-title`} className="text-3xl font-semibold">
          {t('library.title')}
        </h1>
        <p className="mt-1 text-sm text-foreground-secondary">{t('library.description')}</p>
        {locked && (
          <p className="mt-1 text-sm text-foreground-secondary" data-testid="library-locked">
            {t('header.locked')}
          </p>
        )}
      </div>

      {entries !== null && (
        // The one thing to press in an empty library; one choice among the campaigns otherwise.
        <TryDemo
          api={api}
          act={act}
          disabled={frozen}
          when="untried"
          onMade={onDemo}
          variant={entries.length === 0 ? 'default' : 'outline'}
        />
      )}

      {entries === null ? (
        <p className="text-sm text-foreground-secondary">{t('library.loading')}</p>
      ) : entries.length === 0 ? (
        <p className="text-sm text-foreground-secondary">{t('library.empty')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {entries
            .filter((entry) => !entry.archived)
            .map((entry) => {
              const unavailable = entry.availability !== 'AVAILABLE';
              // The open campaign is closed from its own page before it can be moved or removed.
              const isOpen = entry.id === openId;
              return (
                <li
                  key={entry.id}
                  data-testid={`campaign-${entry.id}`}
                  data-tour={isOpen ? 'library-open' : undefined}
                >
                  <Card>
                    <CardContent className="flex flex-col gap-3 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-lg font-semibold">{entry.name}</p>
                          {entry.description && (
                            <p
                              className="text-sm text-foreground-secondary"
                              data-testid="campaign-description"
                            >
                              {entry.description}
                            </p>
                          )}
                          <p
                            className="truncate text-xs text-muted-foreground"
                            title={entry.path}
                            data-testid="campaign-path"
                          >
                            {entry.path}
                          </p>
                          <p className="text-sm text-foreground-secondary">
                            {entry.lastOpenedAt
                              ? t('library.lastOpened', { when: when(entry.lastOpenedAt) })
                              : t('library.neverOpened')}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {entry.availability !== 'AVAILABLE' && (
                            <Badge variant="warning" data-testid="campaign-availability">
                              {t(UNAVAILABLE_LABEL[entry.availability])}
                            </Badge>
                          )}
                          {entry.availability === 'MISSING' && !isOpen && (
                            <Button
                              size="touch"
                              variant="outline"
                              data-testid="campaign-locate"
                              disabled={frozen}
                              onClick={() => {
                                if (!pickFolder) {
                                  setLocating(locating === entry.id ? null : entry.id);
                                  return;
                                }
                                void pick().then((path) => {
                                  if (path) void locate(entry.id, path);
                                });
                              }}
                            >
                              <FolderSearch className="size-4" aria-hidden="true" />
                              {t('library.locate')}
                            </Button>
                          )}
                          {entry.availability === 'MISSING' && !isOpen && (
                            <Button
                              size="touch"
                              variant="outline"
                              data-testid="campaign-rebuild"
                              aria-expanded={rebuilding?.id === entry.id}
                              disabled={frozen}
                              onClick={() => {
                                if (rebuilding?.id === entry.id) setRebuilding(null);
                                else void showBackups(entry.id);
                              }}
                            >
                              <History className="size-4" aria-hidden="true" />
                              {t('library.rebuild')}
                            </Button>
                          )}
                          {!isOpen && (
                            <Button
                              size="touch"
                              variant="outline"
                              data-testid="campaign-remove"
                              disabled={frozen}
                              onClick={() => setRemoving(removing === entry.id ? null : entry.id)}
                            >
                              <Trash2 className="size-4" aria-hidden="true" />
                              {t('library.remove')}
                            </Button>
                          )}
                          {!isOpen && (
                            <Button
                              size="touch"
                              variant="outline"
                              data-testid="campaign-archive"
                              disabled={frozen}
                              onClick={() => void archive(entry.id)}
                            >
                              <Archive className="size-4" aria-hidden="true" />
                              {t('library.archive')}
                            </Button>
                          )}
                          {isOpen ? (
                            <Badge variant="success" data-testid="campaign-open-now">
                              {t('library.openNow')}
                            </Badge>
                          ) : (
                            <Button
                              size="touch"
                              disabled={frozen || unavailable}
                              onClick={() => void open(entry.id)}
                            >
                              <FolderOpen className="size-4" aria-hidden="true" />
                              {t('library.open')}
                            </Button>
                          )}
                        </div>
                      </div>

                      {locating === entry.id && (
                        <form
                          className="flex flex-wrap items-end gap-2"
                          onSubmit={(event) => {
                            event.preventDefault();
                            if (locatePath.trim()) void locate(entry.id, locatePath.trim());
                          }}
                        >
                          <div className="flex min-w-64 flex-1 flex-col gap-1">
                            <Label htmlFor={locatePathId}>{t('locate.path')}</Label>
                            <Input
                              id={locatePathId}
                              value={locatePath}
                              disabled={frozen}
                              onChange={(event) => setLocatePath(event.target.value)}
                            />
                          </div>
                          <Button
                            type="submit"
                            size="touch"
                            disabled={frozen || !locatePath.trim()}
                          >
                            {t('locate.submit')}
                          </Button>
                        </form>
                      )}

                      {rebuilding?.id === entry.id && entry.availability === 'MISSING' && (
                        <RestorableBackups
                          backups={rebuilding.backups}
                          disabled={frozen}
                          onRestore={(file, path) => void rebuild(entry.id, file, path)}
                        />
                      )}

                      {removing === entry.id && !isOpen && (
                        <div
                          className="flex flex-wrap items-center gap-2 rounded-md border border-border p-3"
                          data-testid="campaign-remove-confirm"
                        >
                          <p className="min-w-64 flex-1 text-sm">
                            {t('library.removeConfirm', { name: entry.name })}
                          </p>
                          <Button
                            size="touch"
                            variant="outline"
                            disabled={busy}
                            onClick={() => setRemoving(null)}
                          >
                            {t('library.cancel')}
                          </Button>
                          <Button
                            size="touch"
                            disabled={frozen}
                            data-testid="campaign-remove-yes"
                            onClick={() => void forget(entry.id)}
                          >
                            {t('library.removeYes')}
                          </Button>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </li>
              );
            })}
        </ul>
      )}

      {archivedEntries.length > 0 && (
        <div className="flex flex-col gap-2" data-testid="campaign-archived">
          <Button
            size="touch"
            variant="outline"
            className="self-start"
            data-testid="campaign-archived-toggle"
            aria-expanded={showArchived}
            onClick={() => setShowArchived(!showArchived)}
          >
            {showArchived ? (
              <ChevronDown className="size-4" aria-hidden="true" />
            ) : (
              <ChevronRight className="size-4" aria-hidden="true" />
            )}
            {t('library.archived', { count: archivedEntries.length })}
          </Button>
          {showArchived && (
            <ul className="flex flex-col gap-2">
              {archivedEntries.map((entry) => (
                <li key={entry.id} data-testid={`campaign-${entry.id}`}>
                  <Card>
                    <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                      <div className="min-w-0">
                        <p className="truncate text-lg font-semibold">{entry.name}</p>
                        {entry.description && (
                          <p className="text-sm text-foreground-secondary">{entry.description}</p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {entry.availability !== 'AVAILABLE' && (
                          <Badge variant="warning" data-testid="campaign-availability">
                            {t(UNAVAILABLE_LABEL[entry.availability])}
                          </Badge>
                        )}
                        <Button
                          size="touch"
                          data-testid="campaign-unarchive"
                          disabled={frozen}
                          onClick={() => void unarchive(entry.id)}
                        >
                          <ArchiveRestore className="size-4" aria-hidden="true" />
                          {t('library.unarchive')}
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {orphans.length > 0 && (
        <div className="flex flex-col gap-2" data-testid="orphan-backups">
          <h3 className="text-lg font-semibold">{t('orphans.title')}</h3>
          <ul className="flex flex-col gap-2">
            {orphans.map((orphan) => (
              <li key={orphan.id}>
                <Card>
                  <CardContent className="flex flex-col gap-3 p-4">
                    <p className="truncate text-lg font-semibold">{orphan.name}</p>
                    <RestorableBackups
                      backups={orphan.backups}
                      disabled={frozen}
                      onRestore={(file, path) => void rebuild(orphan.id, file, path)}
                      onDelete={(file) => void deleteOrphan(orphan.id, file)}
                    />
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>
        </div>
      )}

      <form
        className="flex flex-wrap items-end gap-2 rounded-lg border border-border bg-card p-4"
        data-testid="campaign-add-folder"
        onSubmit={(event) => {
          event.preventDefault();
          if (addPath.trim()) void add(addPath.trim());
        }}
      >
        <h3 className="w-full text-lg font-semibold">{t('add.title')}</h3>
        {pickFolder ? (
          <Button
            type="button"
            size="touch"
            variant="outline"
            disabled={frozen}
            onClick={() =>
              void pick().then((path) => {
                if (path) void add(path);
              })
            }
          >
            <FolderInput className="size-4" aria-hidden="true" />
            {t('add.pick')}
          </Button>
        ) : (
          <>
            <div className="flex min-w-64 flex-1 flex-col gap-1">
              <Label htmlFor={addPathId}>{t('add.path')}</Label>
              <Input
                id={addPathId}
                value={addPath}
                placeholder={t('add.placeholder')}
                disabled={frozen}
                onChange={(event) => setAddPath(event.target.value)}
              />
            </div>
            <Button type="submit" size="touch" disabled={frozen || !addPath.trim()}>
              {t('add.submit')}
            </Button>
          </>
        )}
      </form>

      <div className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4">
        <h3 className="text-lg font-semibold">{t('import.title')}</h3>
        <Label htmlFor={importId}>{t('import.file')}</Label>
        <Input
          id={importId}
          type="file"
          accept=".zip"
          data-testid="campaign-import"
          disabled={frozen}
          onChange={(event) => {
            const file = event.target.files?.[0];
            // Cleared, so that the same file can be chosen again after a refusal.
            event.target.value = '';
            if (file) void importFile(file);
          }}
        />
      </div>

      <form
        className="flex flex-wrap items-end gap-2 rounded-lg border border-border bg-card p-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) void create(name.trim());
        }}
      >
        <h3 className="w-full text-lg font-semibold">{t('create.title')}</h3>
        <div className="flex min-w-64 flex-1 flex-col gap-1">
          <Label htmlFor={nameId}>{t('create.name')}</Label>
          <Input
            id={nameId}
            value={name}
            maxLength={NAME_LIMITS.characters}
            disabled={frozen}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <Button type="submit" size="touch" disabled={frozen || !name.trim()}>
          {t('create.submit')}
        </Button>
      </form>
    </section>
  );
}
