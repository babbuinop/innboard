import type { CampaignId, UUID } from './ids.js';
import type { AssetType, CampaignStatus, SupportedLocale, Visibility } from './enums.js';

/** Timestamps are ISO 8601 UTC strings at the application boundary (DOMAIN_MODEL §2.3). */
export interface BaseEntity {
  id: UUID;
  createdAt: string;
  updatedAt: string;
}

export interface SoftDeletableEntity {
  deletedAt: string | null;
}

export interface CampaignSettings {
  defaultVisibility: Visibility;
  allowPlayerCharacterEditing: boolean;
  /** Preferred language for campaign-specific presentation. It never sets the interface language. */
  defaultLocale: SupportedLocale;
}

export interface Campaign extends BaseEntity, SoftDeletableEntity {
  id: CampaignId;
  name: string;
  description: string | null;
  status: CampaignStatus;
  rulesetId: string | null;
  settings: CampaignSettings;
}

/** A file stored in the application's asset folder (DOMAIN_MODEL §20). The bytes are never in the database. */
export interface Asset extends BaseEntity {
  fileName: string;
  mimeType: string;
  type: AssetType;
  sizeBytes: number;
  /** Where the file lives, relative to the asset folder. Built by the server; never a client-supplied path. */
  storageKey: string;
  /** SHA-256, hexadecimal. Used to detect duplicates and to fingerprint a file for caching. */
  checksum: string;
  width: number | null;
  height: number | null;
}
