import { describe, expect, it } from 'vitest';
import { fetchBackendStatus } from '../src/api.js';

function fakeFetch(routes: Record<string, { status?: number; body: unknown }>): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const route = routes[String(input)];
    if (!route) return new Response('{}', { status: 404 });
    return new Response(JSON.stringify(route.body), { status: route.status ?? 200 });
  }) as typeof fetch;
}

const health = {
  data: { status: 'OK', version: '0.1.0', apiVersion: 'v1', database: 'CONNECTED' },
};
const info = {
  data: {
    applicationVersion: '0.1.0',
    apiVersion: 'v1',
    serverStatus: 'RUNNING',
    lanEnabled: false,
    supportedLocales: ['en', 'it'],
  },
};

describe('fetchBackendStatus', () => {
  it('returns the validated health and info', async () => {
    const status = await fetchBackendStatus(
      fakeFetch({ '/api/v1/health': { body: health }, '/api/v1/system/info': { body: info } }),
    );
    expect(status.health.database).toBe('CONNECTED');
    expect(status.info.lanEnabled).toBe(false);
  });

  it('rejects an HTTP error', async () => {
    await expect(
      fetchBackendStatus(
        fakeFetch({
          '/api/v1/health': { status: 503, body: {} },
          '/api/v1/system/info': { body: info },
        }),
      ),
    ).rejects.toThrow(/503/);
  });

  it('rejects a response that does not match the contract', async () => {
    const wrong = { data: { status: 'FINE', version: 1 } };
    await expect(
      fetchBackendStatus(
        fakeFetch({ '/api/v1/health': { body: wrong }, '/api/v1/system/info': { body: info } }),
      ),
    ).rejects.toThrow();
  });
});
