import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from '@innboard/i18n/react';
import { createEscapeDetector } from './escape-detector.js';

/**
 * A mirrored TV shows everything on the host computer, so the console can be covered at once:
 * with the button, or with Esc twice. Clicking the curtain removes it.
 */
export function useCurtain() {
  const [covered, setCovered] = useState(false);
  const cover = useCallback(() => setCovered(true), []);
  const uncover = useCallback(() => setCovered(false), []);
  const detector = useMemo(() => createEscapeDetector(), []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.repeat && detector(event.timeStamp)) setCovered(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [detector]);

  return { covered, cover, uncover };
}

export function Curtain({ onUncover }: { onUncover: () => void }) {
  const { t } = useTranslation('devices');
  return (
    <button
      type="button"
      data-testid="curtain"
      aria-label={t('curtain.label')}
      onClick={onUncover}
      className="fixed inset-0 z-70 cursor-pointer bg-background"
    />
  );
}
