import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from '@innboard/i18n/react';
import { Button } from '@innboard/ui';
import type { UpdateState } from '../../electron/ipc.js';
import { Check } from './Check.js';

/** The desktop app's update state; `null` in a plain browser, which updates nothing. */
function useUpdates() {
  const [state, setState] = useState<UpdateState | null>(null);
  const read = useCallback(() => {
    void window.innBoard?.updates?.state().then(setState);
  }, []);
  useEffect(() => {
    read();
    return window.innBoard?.updates?.onChange(read);
  }, [read]);
  return { state, read };
}

/** A newer release (ADR-040). A restart is offered only with no session running. */
export function UpdateBanner({ sessionLive }: { sessionLive: boolean }) {
  const { t } = useTranslation('common');
  const { state } = useUpdates();
  if (!state?.found) return null;
  return (
    <div
      role="status"
      className="mx-6 mt-3 flex items-center justify-between gap-3 rounded-lg border border-border bg-card p-3"
      data-testid="update-banner"
    >
      <p className="text-sm">{t(`updates.${state.found}`)}</p>
      {state.found === 'available' ? (
        <Button size="touch" onClick={() => void window.innBoard?.updates?.openDownloadPage()}>
          {t('updates.download')}
        </Button>
      ) : (
        !sessionLive && (
          <Button size="touch" onClick={() => void window.innBoard?.updates?.restart()}>
            {t('updates.restart')}
          </Button>
        )
      )}
    </div>
  );
}

export function UpdateSetting() {
  const { t } = useTranslation('common');
  const { state, read } = useUpdates();
  if (!state) return null;
  return (
    <Check
      label={t('updates.check')}
      checked={state.enabled}
      onChange={(enabled) => void window.innBoard?.updates?.setEnabled(enabled).then(read)}
    />
  );
}
