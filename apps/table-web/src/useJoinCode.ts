import { useEffect, useState } from 'react';
import type { Api } from '@innboard/client';
import type { QrResponse } from '@innboard/contracts';

/** The generic join code and the address it opens (API §17.7): public, with no token in it. */
export type JoinCode = QrResponse['data'];

/** A screen has no button to try again with, so it asks again by itself. */
const RETRY_MS = 5000;

/**
 * The generic join code, asked for each time it is `wanted` anew: after a new connection the table may be at another
 * address. The last code stays up while a newer one is on its way.
 */
export function useJoinCode(api: Api, wanted: boolean): JoinCode | null {
  const [code, setCode] = useState<JoinCode | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let gone = false;
    let timer: number | undefined;
    const ask = () => {
      api.genericQr().then(
        (answer) => {
          if (!gone) setCode(answer);
        },
        () => {
          if (!gone) timer = window.setTimeout(ask, RETRY_MS);
        },
      );
    };
    ask();
    return () => {
      gone = true;
      window.clearTimeout(timer);
    };
  }, [api, wanted]);
  return code;
}
