import {
  healthResponseSchema,
  systemInfoResponseSchema,
  type HealthResponse,
  type SystemInfoResponse,
} from '@innboard/contracts';

export interface BackendStatus {
  health: HealthResponse['data'];
  info: SystemInfoResponse['data'];
}

type Fetch = typeof fetch;

async function getJson(fetchImpl: Fetch, url: string): Promise<unknown> {
  const response = await fetchImpl(url, { headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.json();
}

/** Reads the backend status. Responses are validated against the shared contracts. */
export async function fetchBackendStatus(fetchImpl: Fetch = fetch): Promise<BackendStatus> {
  const [health, info] = await Promise.all([
    getJson(fetchImpl, '/api/v1/health'),
    getJson(fetchImpl, '/api/v1/system/info'),
  ]);
  return {
    health: healthResponseSchema.parse(health).data,
    info: systemInfoResponseSchema.parse(info).data,
  };
}
