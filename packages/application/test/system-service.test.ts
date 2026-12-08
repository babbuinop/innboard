import { describe, expect, it } from 'vitest';
import { SystemService } from '../src/system-service.js';
import type { DatabaseProbe, RuntimeInfo, ServerMode } from '../src/ports.js';

function build(probe: DatabaseProbe, mode: ServerMode = 'PLANNING') {
  const runtime: RuntimeInfo = { mode: () => mode };
  return new SystemService({ applicationVersion: '0.1.0', database: probe, runtime });
}

describe('SystemService', () => {
  it('reports OK when the database answers', async () => {
    const service = build({ check: async () => 'CONNECTED' });
    expect(await service.health()).toEqual({
      status: 'OK',
      version: '0.1.0',
      apiVersion: 'v1',
      database: 'CONNECTED',
    });
  });

  it('reports DEGRADED when the database is unavailable', async () => {
    const service = build({ check: async () => 'UNAVAILABLE' });
    expect(await service.health()).toMatchObject({ status: 'DEGRADED', database: 'UNAVAILABLE' });
  });

  it('treats a throwing probe as unavailable instead of failing', async () => {
    const service = build({
      check: async () => {
        throw new Error('disk gone');
      },
    });
    expect(await service.health()).toMatchObject({ status: 'DEGRADED', database: 'UNAVAILABLE' });
  });

  it('never leaks the probe error into the report', async () => {
    const service = build({
      check: async () => {
        throw new Error('/srv/someone/secret/path.sqlite is corrupt');
      },
    });
    expect(JSON.stringify(await service.health())).not.toContain('secret');
  });

  it('reflects the server mode in the LAN flag', () => {
    expect(build({ check: async () => 'CONNECTED' }, 'PLANNING').info().lanEnabled).toBe(false);
    expect(build({ check: async () => 'CONNECTED' }, 'SESSION').info().lanEnabled).toBe(true);
  });

  it('lists the supported locales', () => {
    expect(build({ check: async () => 'CONNECTED' }).info().supportedLocales).toEqual(['en', 'it']);
  });
});
