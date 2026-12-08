import { useCallback, useEffect, useRef, useState } from 'react';
import type { Api } from '@innboard/client';
import type {
  SceneMarkResponse,
  SessionResponse,
  SessionSummaryResponse,
} from '@innboard/contracts';
import { formatDate, normalizeLocale } from '@innboard/i18n';
import { useTranslation } from '@innboard/i18n/react';
import { Button, Input, Label, Textarea, cn } from '@innboard/ui';
import { ConfirmButton } from './ConfirmButton.js';

export interface SessionsScreenProps {
  api: Api;
  busy: boolean;
  act(action: () => Promise<unknown>): Promise<void>;
}

/** How long the notes wait after the last key before they are sent. */
const SAVE_DELAY_MS = 700;

/** Whole minutes from the start to the end, or to the last sign of life while it runs. */
const minutesOf = (session: SessionSummaryResponse): number =>
  Math.max(
    0,
    Math.round(
      (Date.parse(session.endedAt ?? session.lastAliveAt) - Date.parse(session.startedAt)) / 60_000,
    ),
  );

/**
 * The campaign's evenings, newest first (release 0.9). Opening one shows its title and its notes, which save as they
 * are typed. Sessions are the GM's alone: they come only through GM routes.
 */
export function SessionsScreen({ api, busy, act }: SessionsScreenProps) {
  const { t, i18n } = useTranslation(['sessions', 'common']);
  const [list, setList] = useState<SessionSummaryResponse[]>([]);
  const [open, setOpen] = useState<SessionResponse | null>(null);
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [played, setPlayed] = useState<SceneMarkResponse[]>([]);
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  const pending = useRef<{ id: string; notes: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refresh = useCallback(async () => setList(await api.sessionRecords()), [api]);
  useEffect(() => {
    void api
      .sessionRecords()
      .then(setList)
      .catch(() => undefined);
  }, [api]);

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const waiting = pending.current;
    if (!waiting) return;
    pending.current = null;
    setStatus('saving');
    api
      .updateSessionRecord(waiting.id, { notes: waiting.notes })
      .then(() => setStatus((now) => (pending.current ? now : 'saved')))
      .catch(() => {
        // Kept, so leaving the field or the screen tries again.
        pending.current ??= waiting;
        setStatus('failed');
      });
  }, [api]);
  // Leaving the screen sends what was typed last.
  useEffect(() => flush, [flush]);

  const length = (session: SessionSummaryResponse) => {
    const minutes = minutesOf(session);
    return minutes < 60
      ? t('length.minutes', { minutes })
      : t('length.hours', { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
  };
  const date = (iso: string) => formatDate(normalizeLocale(i18n.language) ?? 'en', iso);
  const nameOf = (session: SessionSummaryResponse) =>
    session.title ?? t('name', { number: session.number, date: date(session.startedAt) });

  const pick = (id: string) => {
    flush();
    void act(async () => {
      const session = await api.sessionRecord(id);
      setOpen(session);
      setPlayed(
        (await api.sceneMarks().catch(() => null))?.marks.filter(
          (mark) => mark.sessionId === session.id,
        ) ?? [],
      );
      setTitle(session.title ?? '');
      setNotes(session.notes);
      setStatus('idle');
    });
  };

  const type = (text: string) => {
    if (!open) return;
    setNotes(text);
    setStatus('saving');
    pending.current = { id: open.id, notes: text };
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, SAVE_DELAY_MS);
  };

  const saveTitle = () =>
    act(async () => {
      if (!open) return;
      await api.updateSessionRecord(open.id, { title });
      await refresh();
    });

  const remove = () =>
    act(async () => {
      if (!open) return;
      pending.current = null;
      await api.deleteSessionRecord(open.id);
      setOpen(null);
      await refresh();
    });

  const current = list.find((one) => one.id === open?.id);
  const running = current?.status === 'ACTIVE';

  return (
    <div
      className="grid gap-6 p-6 md:grid-cols-[minmax(16rem,1fr)_2fr]"
      data-testid="sessions-screen"
    >
      <section aria-label={t('list.label')} className="flex flex-col gap-2">
        <h1 className="text-xl font-semibold">{t('title')}</h1>
        {list.length === 0 && <p className="text-sm text-muted-foreground">{t('list.empty')}</p>}
        <ul className="flex flex-col gap-1">
          {list.map((session) => (
            <li key={session.id}>
              <Button
                variant="ghost"
                className={cn(
                  'h-auto min-h-12 w-full flex-col items-start gap-0 py-2 text-left',
                  open?.id === session.id && 'bg-secondary',
                )}
                aria-current={open?.id === session.id ? 'true' : undefined}
                data-testid={`session-${session.number}`}
                onClick={() => pick(session.id)}
              >
                <span className="font-medium">{nameOf(session)}</span>
                <span className="text-xs text-muted-foreground">
                  {date(session.startedAt)} ·{' '}
                  {session.status === 'ACTIVE'
                    ? `${t('live')} · ${length(session)}`
                    : length(session)}
                </span>
              </Button>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-4" aria-live="polite">
        {!open || !current ? (
          <p className="text-sm text-muted-foreground">{t('detail.none')}</p>
        ) : (
          <>
            <div className="flex flex-col gap-1">
              <Label htmlFor="session-title">{t('detail.titleLabel')}</Label>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  id="session-title"
                  className="h-11 max-w-md"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  onBlur={() => {
                    if (title.trim() !== (current.title ?? '')) void saveTitle();
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') void saveTitle();
                  }}
                />
                <Button
                  size="touch"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void saveTitle()}
                >
                  {t('detail.titleSave')}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                {t('detail.titleHelp', {
                  name: t('name', { number: current.number, date: date(current.startedAt) }),
                })}
              </p>
            </div>

            <div className="flex flex-col gap-1">
              <Label htmlFor="session-notes">{t('detail.notesLabel')}</Label>
              <Textarea
                id="session-notes"
                rows={14}
                value={notes}
                onChange={(event) => type(event.target.value)}
                onBlur={flush}
              />
              <p className="text-xs text-muted-foreground">{t('detail.notesHelp')}</p>
              {status !== 'idle' && (
                <p
                  className={cn('text-xs', status === 'failed' && 'text-destructive')}
                  data-testid="session-notes-status"
                >
                  {t(`detail.${status}`)}
                </p>
              )}
            </div>

            <div className="flex flex-col gap-1" data-testid="session-played">
              <h2 className="text-sm font-medium">{t('detail.playedTitle')}</h2>
              {played.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('detail.playedNone')}</p>
              ) : (
                <ul className="text-sm">
                  {played.map((mark) => (
                    <li key={`${mark.script}/${mark.scene}`}>
                      {mark.script} · {mark.scene}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <ConfirmButton
                label={t('detail.delete')}
                question={t('detail.deleteQuestion', { name: nameOf(current) })}
                disabled={busy || running}
                onConfirm={() => void remove()}
              />
              {running && (
                <p className="text-sm text-muted-foreground">{t('detail.deleteRunning')}</p>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
