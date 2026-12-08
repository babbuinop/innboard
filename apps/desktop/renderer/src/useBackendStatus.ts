import { useCallback, useEffect, useState } from 'react';
import { fetchBackendStatus, type BackendStatus } from './api.js';

export type StatusState =
  { state: 'loading' } | { state: 'ready'; status: BackendStatus } | { state: 'error' };

export function useBackendStatus(): { result: StatusState; retry: () => void } {
  const [result, setResult] = useState<StatusState>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetchBackendStatus().then(
      (status) => !cancelled && setResult({ state: 'ready', status }),
      () => !cancelled && setResult({ state: 'error' }),
    );
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  // The initial state is already `loading`; a retry resets it here, not inside the effect.
  const retry = useCallback(() => {
    setResult({ state: 'loading' });
    setAttempt((n) => n + 1);
  }, []);
  return { result, retry };
}
