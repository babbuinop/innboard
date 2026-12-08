/**
 * Stable codes for pack code that cannot be used. They are the only thing about a failure that may leave the server:
 * the message and the cause stay in the server's log (ADR-032).
 */
export type PackErrorCode = 'PACK_UNAVAILABLE' | 'DRAWING_UNAVAILABLE';

export class PackError extends Error {
  readonly code: PackErrorCode;

  constructor(code: PackErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'PackError';
    this.code = code;
  }
}
