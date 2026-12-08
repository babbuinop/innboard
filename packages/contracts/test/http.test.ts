import { describe, expect, it } from 'vitest';
import {
  errorEnvelopeSchema,
  healthResponseSchema,
  systemInfoResponseSchema,
} from '../src/http.js';

describe('contracts match the examples in API.md', () => {
  it('health response (§7.1)', () => {
    const example = {
      data: { status: 'OK', version: '0.1.0', apiVersion: 'v1', database: 'CONNECTED' },
    };
    expect(healthResponseSchema.parse(example)).toEqual(example);
  });

  it('system info response (§7.2)', () => {
    const example = {
      data: {
        applicationVersion: '0.1.0',
        apiVersion: 'v1',
        serverStatus: 'RUNNING',
        lanEnabled: true,
        supportedLocales: ['en', 'it'],
      },
    };
    expect(systemInfoResponseSchema.parse(example)).toEqual(example);
  });

  it('error envelope (§5.1)', () => {
    const example = {
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed.',
        details: [{ field: 'name', code: 'TOO_SHORT' }],
        requestId: 'a5a6c1f8-4a3e-4b0f-8e65-2d92a1c81b23',
      },
    };
    expect(errorEnvelopeSchema.parse(example)).toEqual(example);
  });
});

describe('contracts reject what they should', () => {
  it('rejects an error code that is not in the stable list', () => {
    const result = errorEnvelopeSchema.safeParse({
      error: { code: 'SOMETHING_NEW', message: 'x', requestId: 'r' },
    });
    expect(result.success).toBe(false);
  });

  it('rejects an unsupported locale', () => {
    const result = systemInfoResponseSchema.safeParse({
      data: {
        applicationVersion: '1',
        apiVersion: 'v1',
        serverStatus: 'RUNNING',
        lanEnabled: false,
        supportedLocales: ['fr'],
      },
    });
    expect(result.success).toBe(false);
  });
});
