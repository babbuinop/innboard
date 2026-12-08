import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyBaseLogger } from 'fastify';
import { errorEnvelopeSchema } from '@innboard/contracts';
import { DomainError } from '@innboard/domain';
import { expectNoSecret } from '@innboard/test-utils';
import { registerErrorHandling } from '../src/errors.js';
import { createLogger } from '../src/logger.js';
import { logCapture } from '../src/harness/test-server.js';

async function bare() {
  const logs = logCapture();
  const loggerInstance: FastifyBaseLogger = createLogger({ level: 'info', stream: logs.stream });
  const app = Fastify({
    loggerInstance,
    genReqId: () => randomUUID(),
    requestIdHeader: false,
  });
  registerErrorHandling(app);
  app.get('/invalid', async () => {
    throw new DomainError('VALIDATION_ERROR', {
      details: [{ field: 'name', code: 'TOO_LONG', params: { max: 120 } }],
    });
  });
  app.get('/taken', async () => {
    throw new DomainError('CHARACTER_TAKEN');
  });
  app.get('/boom', async () => {
    throw new Error('ENOENT /srv/gm/campaign/secret-plot.sqlite password=hunter2');
  });
  app.post('/echo', async (request) => request.body);
  await app.ready();
  return { app, logs };
}

describe('the standard error envelope', () => {
  it('answers an unknown route with NOT_FOUND and a request id', async () => {
    const { app } = await bare();
    const response = await app.inject({ url: '/nothing' });
    expect(response.statusCode).toBe(404);
    const { error } = errorEnvelopeSchema.parse(response.json());
    expect(error.code).toBe('NOT_FOUND');
    expect(error.requestId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('gives every request its own id and does not trust one sent by the client', async () => {
    const { app } = await bare();
    const a = errorEnvelopeSchema.parse(
      (await app.inject({ url: '/nothing', headers: { 'x-request-id': 'chosen' } })).json(),
    );
    const b = errorEnvelopeSchema.parse((await app.inject({ url: '/nothing' })).json());
    expect(a.error.requestId).not.toBe('chosen');
    expect(a.error.requestId).not.toBe(b.error.requestId);
  });

  it('maps a DomainError to its status and keeps the stable code and details', async () => {
    const { app } = await bare();
    const invalid = await app.inject({ url: '/invalid' });
    expect(invalid.statusCode).toBe(400);
    expect(errorEnvelopeSchema.parse(invalid.json()).error.details).toEqual([
      { field: 'name', code: 'TOO_LONG', params: { max: 120 } },
    ]);
    expect((await app.inject({ url: '/taken' })).statusCode).toBe(409);
  });

  it('never leaks the message, path or stack of an unexpected error, yet logs it', async () => {
    const { app, logs } = await bare();
    const response = await app.inject({ url: '/boom' });
    expect(response.statusCode).toBe(500);
    expect(errorEnvelopeSchema.parse(response.json()).error.code).toBe('INTERNAL_ERROR');
    expectNoSecret('hunter2', [{ label: 'response', payload: response.body }]);
    expectNoSecret('secret-plot', [{ label: 'response', payload: response.body }]);
    expect(logs.text()).toContain('unhandled error');
  });

  it('answers malformed JSON with BAD_REQUEST', async () => {
    const { app } = await bare();
    const response = await app.inject({
      method: 'POST',
      url: '/echo',
      headers: { 'content-type': 'application/json' },
      payload: '{not json',
    });
    expect(response.statusCode).toBe(400);
    expect(errorEnvelopeSchema.parse(response.json()).error.code).toBe('BAD_REQUEST');
  });
});
