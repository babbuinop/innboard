import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { DomainError, type ErrorCode, type ErrorDetail } from '@innboard/domain';
import type { ErrorEnvelope } from '@innboard/contracts';

const STATUS: Record<ErrorCode, number> = {
  BAD_REQUEST: 400,
  VALIDATION_ERROR: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  BUSINESS_RULE_VIOLATION: 422,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
  SERVICE_UNAVAILABLE: 503,
  DEVICE_NOT_ASSIGNED: 403,
  DEVICE_REVOKED: 403,
  WAITING_LIST_FULL: 429,
  JOIN_TOKEN_INVALID: 400,
  CHARACTER_TAKEN: 409,
  ASSET_NOT_FOUND: 404,
  ASSET_INVALID: 422,
  HANDOUT_NOT_FOUND: 404,
  NOTE_NOT_FOUND: 404,
  CAMPAIGN_NOT_FOUND: 404,
  CAMPAIGN_NOT_OPEN: 409,
  CAMPAIGN_FOLDER_INVALID: 422,
  CAMPAIGN_UNAVAILABLE: 409,
  CAMPAIGN_ALREADY_IN_LIBRARY: 409,
  CAMPAIGN_IS_OPEN: 409,
  CAMPAIGN_ARCHIVED: 409,
  ARCHIVE_INVALID: 422,
  SESSION_RUNNING: 409,
  SESSION_ACTIVE: 409,
  DRAWING_UNAVAILABLE: 422,
};

export function httpStatusFor(code: ErrorCode): number {
  return STATUS[code];
}

export function sendError(
  reply: FastifyReply,
  request: FastifyRequest,
  code: ErrorCode,
  message: string,
  details?: readonly ErrorDetail[],
): FastifyReply {
  const body: ErrorEnvelope = {
    error: {
      code,
      message,
      ...(details && details.length > 0 ? { details: [...details] } : {}),
      requestId: request.id,
    },
  };
  return reply.status(httpStatusFor(code)).send(body);
}

/** Every failure leaves as the standard envelope (API §5.1). Unexpected errors never leak their message. */
export interface ErrorHandlingOptions {
  /**
   * Answers a request no route matched, for example with a web application's shell. Return
   * `undefined` to fall through to the standard NOT_FOUND envelope.
   */
  notFound?: (request: FastifyRequest, reply: FastifyReply) => unknown;
}

export function registerErrorHandling(
  app: FastifyInstance,
  options: ErrorHandlingOptions = {},
): void {
  // Fastify allows one not-found handler per scope, so the single-page fallback is injected here.
  app.setNotFoundHandler(async (request, reply) => {
    const handled = await options.notFound?.(request, reply);
    if (handled !== undefined) return handled;
    return sendError(reply, request, 'NOT_FOUND', 'Resource not found.');
  });

  app.setErrorHandler((error: FastifyError | Error, request, reply) => {
    if (error instanceof DomainError) {
      return sendError(reply, request, error.code, error.message, error.details);
    }
    const status = (error as FastifyError).statusCode;
    if (status === 400)
      return sendError(reply, request, 'BAD_REQUEST', 'The request is not valid.');
    if (status === 413)
      return sendError(reply, request, 'PAYLOAD_TOO_LARGE', 'The request is too large.');
    if (status === 415)
      return sendError(reply, request, 'UNSUPPORTED_MEDIA_TYPE', 'Unsupported content type.');
    request.log.error({ err: error }, 'unhandled error');
    return sendError(reply, request, 'INTERNAL_ERROR', 'An unexpected error occurred.');
  });
}
