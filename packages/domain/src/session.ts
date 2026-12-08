import { DomainError } from './errors.js';

export const SESSION_TITLE_MAX = 80;
/** A page or two of the GM's own words about an evening; the cap is a guard against a runaway paste. */
export const SESSION_NOTES_MAX = 50_000;

const invalid = (field: string, code: string, max: number) =>
  new DomainError('VALIDATION_ERROR', { details: [{ field, code, params: { max } }] });

/** A session's title: text, trimmed, at most 80 characters; `null` or blank takes it away, so the default name shows. */
export function cleanSessionTitle(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== 'string') throw invalid('title', 'REQUIRED', SESSION_TITLE_MAX);
  const title = value.trim();
  if (title.length > SESSION_TITLE_MAX) throw invalid('title', 'TOO_LONG', SESSION_TITLE_MAX);
  return title.length === 0 ? null : title;
}

/** A session's notes: the text as typed, at most 50 000 characters. */
export function cleanSessionNotes(value: unknown): string {
  if (typeof value !== 'string') throw invalid('notes', 'REQUIRED', SESSION_NOTES_MAX);
  if (value.length > SESSION_NOTES_MAX) throw invalid('notes', 'TOO_LONG', SESSION_NOTES_MAX);
  return value;
}
