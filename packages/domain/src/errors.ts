/**
 * Stable, language-independent error codes (API §5). Clients translate them; the code never
 * changes across releases or languages.
 */
export const ERROR_CODES = [
  // Generic
  'BAD_REQUEST',
  'VALIDATION_ERROR',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'PAYLOAD_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE',
  'BUSINESS_RULE_VIOLATION',
  'RATE_LIMITED',
  'INTERNAL_ERROR',
  'SERVICE_UNAVAILABLE',
  // Domain
  'DEVICE_NOT_ASSIGNED',
  'DEVICE_REVOKED',
  'WAITING_LIST_FULL',
  'JOIN_TOKEN_INVALID',
  'CHARACTER_TAKEN',
  'ASSET_NOT_FOUND',
  'ASSET_INVALID',
  'HANDOUT_NOT_FOUND',
  'NOTE_NOT_FOUND',
  // The campaign library and the open campaign (ADR-030, API §8)
  'CAMPAIGN_NOT_FOUND',
  'CAMPAIGN_NOT_OPEN',
  'CAMPAIGN_FOLDER_INVALID',
  'CAMPAIGN_UNAVAILABLE',
  'CAMPAIGN_ALREADY_IN_LIBRARY',
  'CAMPAIGN_IS_OPEN',
  'CAMPAIGN_ARCHIVED',
  'ARCHIVE_INVALID',
  // The open campaign cannot change while a session runs (ADR-030)
  'SESSION_RUNNING',
  // The session that is running cannot be deleted (release 0.9)
  'SESSION_ACTIVE',
  // A drawn map whose pack or drawing cannot be used (ADR-032)
  'DRAWING_UNAVAILABLE',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface ErrorDetail {
  /** The field the problem concerns, when there is one. */
  field?: string;
  /** A stable code such as `TOO_SHORT`. */
  code: string;
  /** Structured parameters for the translated message, for example `{ max: 120 }`. */
  params?: Record<string, string | number>;
}

/** An expected failure raised by the domain or application layers. It knows nothing about HTTP. */
export class DomainError extends Error {
  readonly code: ErrorCode;
  readonly details: readonly ErrorDetail[];

  constructor(
    code: ErrorCode,
    options: { message?: string; details?: readonly ErrorDetail[] } = {},
  ) {
    super(options.message ?? code);
    this.name = 'DomainError';
    this.code = code;
    this.details = options.details ?? [];
  }
}
