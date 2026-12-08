import type { Campaign, CampaignSettings } from './entities.js';
import { DEFAULT_LOCALE } from './enums.js';
import { DomainError, type ErrorDetail } from './errors.js';

export const CAMPAIGN_NAME_MAX = 120;
/** A few lines: it sits under the name in the library (release 0.8). */
export const CAMPAIGN_DESCRIPTION_MAX = 500;

export const DEFAULT_CAMPAIGN_SETTINGS: CampaignSettings = {
  defaultVisibility: 'PRIVATE',
  allowPlayerCharacterEditing: false,
  defaultLocale: DEFAULT_LOCALE,
};

/**
 * A campaign's name as release 0.6 takes it (DOMAIN_MODEL §5.4): text, trimmed, 1–120 characters.
 */
export function cleanCampaignName(value: unknown): string {
  if (typeof value !== 'string')
    throw new DomainError('VALIDATION_ERROR', { details: [{ field: 'name', code: 'REQUIRED' }] });
  const name = value.trim();
  if (name.length === 0)
    throw new DomainError('VALIDATION_ERROR', { details: [{ field: 'name', code: 'REQUIRED' }] });
  if (name.length > CAMPAIGN_NAME_MAX) {
    throw new DomainError('VALIDATION_ERROR', {
      details: [{ field: 'name', code: 'TOO_LONG', params: { max: CAMPAIGN_NAME_MAX } }],
    });
  }
  return name;
}

/** A campaign's description as release 0.8 takes it: text, trimmed, at most 500 characters; none or blank clears it. */
export function cleanCampaignDescription(value: unknown): string | null {
  const invalid = (code: string) =>
    new DomainError('VALIDATION_ERROR', {
      details: [{ field: 'description', code, params: { max: CAMPAIGN_DESCRIPTION_MAX } }],
    });
  if (value === null) return null;
  if (typeof value !== 'string') throw invalid('REQUIRED');
  const description = value.trim();
  if (description.length > CAMPAIGN_DESCRIPTION_MAX) throw invalid('TOO_LONG');
  return description.length === 0 ? null : description;
}

export const FOLDER_PATH_MAX = 4096;

// `/…` on macOS and Linux, `C:\…` or `C:/…` and `\\server\…` on Windows.
const ABSOLUTE_PATH = /^(\/|[A-Za-z]:[\\/]|\\\\)/;

/**
 * A folder path typed or picked by the GM (API §8): text, trimmed, absolute, one line, without a NUL. Whether
 * anything is there is for the library to find out.
 */
export function cleanFolderPath(value: unknown): string {
  const invalid = (code: string) =>
    new DomainError('VALIDATION_ERROR', { details: [{ field: 'path', code }] });
  if (typeof value !== 'string') throw invalid('REQUIRED');
  const path = value.trim();
  if (path.length === 0) throw invalid('REQUIRED');
  if (path.length > FOLDER_PATH_MAX) throw invalid('TOO_LONG');
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f]/.test(path)) throw invalid('INVALID');
  if (!ABSOLUTE_PATH.test(path)) throw invalid('NOT_ABSOLUTE');
  return path;
}

const FOLDER_NAME_MAX = 80;
const FOLDER_FALLBACK = 'campaign';
// Path separators, what Windows refuses, and control characters.
// eslint-disable-next-line no-control-regex
const UNSAFE_IN_FOLDER = /[/\\:*?"<>|\u0000-\u001f\u007f]/g;
// A folder name never starts or ends with a dot, a space or a dash: no `..`, no hidden folder.
const EDGES = /^[.\s-]+|[.\s-]+$/g;

/**
 * The folder a new campaign gets under `<data>/campaigns/` (ADR-030): its name made safe for the file system.
 * The result is always one plain path segment, never `.`, `..` or hidden.
 */
export function campaignFolderName(name: string): string {
  const safe = name.replace(UNSAFE_IN_FOLDER, '-').replace(EDGES, '');
  const short = [...safe].slice(0, FOLDER_NAME_MAX).join('').replace(EDGES, '');
  return short.length > 0 ? short : FOLDER_FALLBACK;
}

export interface NewCampaignInput {
  name: string;
  description?: string | null;
  rulesetId?: string | null;
  settings?: Partial<CampaignSettings>;
}

/**
 * Creates a campaign enforcing the invariants of DOMAIN_MODEL §5.3. The identifier and the clock
 * come from the caller so the domain stays free of I/O and randomness.
 */
export function createCampaign(
  input: NewCampaignInput,
  context: { id: string; now: Date },
): Campaign {
  const name = input.name.trim();
  const description = input.description ?? null;
  const details: ErrorDetail[] = [];

  if (name.length < 1) {
    details.push({ field: 'name', code: 'REQUIRED' });
  } else if (name.length > CAMPAIGN_NAME_MAX) {
    details.push({ field: 'name', code: 'TOO_LONG', params: { max: CAMPAIGN_NAME_MAX } });
  }
  if (description !== null && description.length > CAMPAIGN_DESCRIPTION_MAX) {
    details.push({
      field: 'description',
      code: 'TOO_LONG',
      params: { max: CAMPAIGN_DESCRIPTION_MAX },
    });
  }
  if (details.length > 0) throw new DomainError('VALIDATION_ERROR', { details });

  const timestamp = context.now.toISOString();
  return {
    id: context.id,
    name,
    description,
    status: 'ACTIVE',
    rulesetId: input.rulesetId ?? null,
    settings: { ...DEFAULT_CAMPAIGN_SETTINGS, ...input.settings },
    createdAt: timestamp,
    updatedAt: timestamp,
    deletedAt: null,
  };
}
