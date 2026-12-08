/**
 * Enumerations are language-independent values (DOMAIN_MODEL §3). Each is declared as a runtime
 * array so validation schemas and the database can reuse it, plus the union type derived from it.
 * Translated labels never live here.
 */

export const CAMPAIGN_STATUSES = ['ACTIVE', 'ARCHIVED'] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export const VISIBILITIES = ['PRIVATE', 'CAMPAIGN', 'SESSION', 'SHARED'] as const;
export type Visibility = (typeof VISIBILITIES)[number];

/** The classes the GM can assign to a browser device. A device is never GM by assignment (ADR-017). */
export const DEVICE_CLASSES = ['INTERACTIVE', 'PLAYER', 'DISPLAY'] as const;
export type DeviceClass = (typeof DEVICE_CLASSES)[number];

export const DEVICE_STATUSES = ['WAITING', 'ASSIGNED', 'REVOKED'] as const;
export type DeviceStatus = (typeof DEVICE_STATUSES)[number];

export const MAP_SOURCES = ['IMAGE', 'DRAWING'] as const;
export type MapSource = (typeof MAP_SOURCES)[number];

/** What a handout holds, fixed when it is made (ADR-028). */
export const HANDOUT_CONTENT_TYPES = ['IMAGE', 'DOCUMENT'] as const;
export type HandoutContentType = (typeof HANDOUT_CONTENT_TYPES)[number];

/** Draft → published → archived → (unarchived) draft (ADR-028). */
export const HANDOUT_STATUSES = ['DRAFT', 'PUBLISHED', 'ARCHIVED'] as const;
export type HandoutStatus = (typeof HANDOUT_STATUSES)[number];

export const SUPPORTED_LOCALES = ['en', 'it'] as const;
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];
export const DEFAULT_LOCALE: SupportedLocale = 'en';

export function isSupportedLocale(value: unknown): value is SupportedLocale {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

export const ASSET_TYPES = ['IMAGE', 'DOCUMENT', 'AUDIO', 'VIDEO', 'OTHER'] as const;
export type AssetType = (typeof ASSET_TYPES)[number];
