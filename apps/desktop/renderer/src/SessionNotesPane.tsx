import { useCallback, useEffect, useRef, useState } from 'react';
import type { Api } from '@innboard/client';
import { useTranslation } from '@innboard/i18n/react';
import { Label, Textarea, cn } from '@innboard/ui';

/** How long the notes wait after the last key before they are sent (as on the Sessions screen). */
const SAVE_DELAY_MS = 700;

/** The running session's notes, saved as the GM types (spec 0.9, "The Session-mode panes"). */
export function SessionNotesPane({ api }: { api: Api }) {
  const { t } = useTranslation('notes');
  /** `undefined` until read; `null`: no session is running. */
  const [session, setSession] = useState<string | null | undefined>(undefined);
  const [text, setText] = useState('');
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const running = (await api.sessionRecords()).find((one) => one.status === 'ACTIVE');
      const record = running && (await api.sessionRecord(running.id));
      if (!alive) return;
      setText(record?.notes ?? '');
      setSession(record?.id ?? null);
    })().catch(() => alive && setSession(null));
    return () => {
      alive = false;
    };
  }, [api]);

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const waiting = pending.current;
    if (waiting === null || !session) return;
    pending.current = null;
    setStatus('saving');
    api.updateSessionRecord(session, { notes: waiting }).then(
      () => setStatus((now) => (pending.current === null ? 'saved' : now)),
      () => {
        // Kept, so leaving the field or the pane tries again.
        pending.current ??= waiting;
        setStatus('failed');
      },
    );
  }, [api, session]);
  // Closing the pane sends what was typed last.
  useEffect(() => flush, [flush]);

  if (session === undefined) return null;
  if (session === null)
    return <p className="p-3 text-sm text-foreground-secondary">{t('pane.sessionNone')}</p>;
  return (
    <div className="flex flex-col gap-1 p-3" data-testid="session-notes-pane">
      <Label htmlFor="session-notes-pane-text">{t('pane.sessionNotesLabel')}</Label>
      <Textarea
        id="session-notes-pane-text"
        rows={10}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setStatus('saving');
          pending.current = event.target.value;
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(flush, SAVE_DELAY_MS);
        }}
        onBlur={flush}
      />
      {status !== 'idle' && (
        <p
          className={cn('text-xs', status === 'failed' && 'text-destructive')}
          data-testid="session-notes-pane-status"
        >
          {t(`pane.${status}`)}
        </p>
      )}
    </div>
  );
}
