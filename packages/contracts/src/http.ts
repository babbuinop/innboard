import { z } from 'zod';
import { ERROR_CODES, SUPPORTED_LOCALES } from '@innboard/domain';

/** Wraps a schema in the standard single-resource response (API §4.1). */
export function singleResponse<T extends z.ZodType>(data: T) {
  return z.object({ data });
}

export const errorDetailSchema = z.object({
  field: z.string().optional(),
  code: z.string(),
  params: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
});

/** The standard error response (API §5.1). `message` is for logs; clients translate the `code`. */
export const errorEnvelopeSchema = z.object({
  error: z.object({
    code: z.enum(ERROR_CODES),
    message: z.string(),
    details: z.array(errorDetailSchema).optional(),
    requestId: z.string(),
  }),
});
export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>;

/** `GET /api/v1/health` (API §7.1). */
export const healthSchema = z.object({
  status: z.enum(['OK', 'DEGRADED']),
  version: z.string(),
  apiVersion: z.string(),
  database: z.enum(['CONNECTED', 'UNAVAILABLE']),
});
export const healthResponseSchema = singleResponse(healthSchema);
export type HealthResponse = z.infer<typeof healthResponseSchema>;

/** `GET /api/v1/system/info` (API §7.2). */
export const systemInfoSchema = z.object({
  applicationVersion: z.string(),
  apiVersion: z.string(),
  serverStatus: z.literal('RUNNING'),
  lanEnabled: z.boolean(),
  supportedLocales: z.array(z.enum(SUPPORTED_LOCALES)),
});
export const systemInfoResponseSchema = singleResponse(systemInfoSchema);
export type SystemInfoResponse = z.infer<typeof systemInfoResponseSchema>;
