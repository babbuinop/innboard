import { z } from 'zod';
import { SUPPORTED_LOCALES } from '@innboard/domain';
import { singleResponse } from './http.js';

/** `POST /api/v1/campaigns` (API §8): a new campaign is only a name. The domain trims and checks its length. */
export const createCampaignRequestSchema = z.object({ name: z.string().max(1000) }).strict();

/** `POST /api/v1/campaigns/demo` (API §8): the language of the demo copy. */
export const tryDemoRequestSchema = z.object({ language: z.enum(SUPPORTED_LOCALES) }).strict();

/** `GET /api/v1/campaigns/demo`: whether this installation has made a demo copy. */
export const demoStateResponseSchema = singleResponse(z.object({ tried: z.boolean() }));

/** `POST /api/v1/campaigns/add-folder` and `…/:campaignId/locate` (API §8): the folder's absolute path. */
export const campaignFolderRequestSchema = z.object({ path: z.string().max(10_000) }).strict();

/** `PATCH /api/v1/campaigns/:campaignId` (API §8): the open campaign's new name. */
export const renameCampaignRequestSchema = createCampaignRequestSchema;

/** `PUT /api/v1/campaigns/:campaignId/description` (API §8): the open campaign's description; `null` or blank clears it. The domain trims and checks its length. */
export const describeCampaignRequestSchema = z
  .object({ description: z.string().max(10_000).nullable() })
  .strict();

export const CAMPAIGN_AVAILABILITIES = ['AVAILABLE', 'MISSING', 'TOO_NEW', 'LOCKED'] as const;

/** One campaign of the library, as the GM sees it. GM-only data: never part of a table snapshot. */
export const campaignLibraryEntrySchema = z
  .object({
    id: z.string(),
    name: z.string(),
    /** The description the folder had when last read, or `null`. */
    description: z.string().nullable(),
    /** The folder's absolute path. */
    path: z.string(),
    /** At most one entry is open. */
    open: z.boolean(),
    lastOpenedAt: z.string().nullable(),
    createdAt: z.string(),
    availability: z.enum(CAMPAIGN_AVAILABILITIES),
    /** The folder holds pack code, and whether the GM has allowed it to run on this computer (ADR-032). */
    hasPack: z.boolean(),
    packConfirmed: z.boolean(),
    /** Put away by the GM: only Unarchive (or Remove) is offered. */
    archived: z.boolean(),
  })
  .strict();
export type CampaignLibraryEntry = z.infer<typeof campaignLibraryEntrySchema>;

/** `GET /api/v1/campaigns`. */
export const campaignLibraryResponseSchema = singleResponse(z.array(campaignLibraryEntrySchema));

/** One backup of the open campaign (ADR-038). */
export const backupSchema = z
  .object({
    file: z.string(),
    kind: z.enum(['auto', 'manual']),
    createdAt: z.string(),
    /** The bytes it added. */
    size: z.number().int().nonnegative(),
    /** The session it followed, if the campaign still has its record. */
    session: z
      .object({ number: z.number().int(), title: z.string().nullable(), startedAt: z.string() })
      .strict()
      .nullable(),
  })
  .strict();
export type Backup = z.infer<typeof backupSchema>;

/** `GET /api/v1/campaigns/:campaignId/backups`, newest first. */
export const backupsResponseSchema = singleResponse(z.array(backupSchema));

/** `GET /api/v1/campaigns/orphan-backups`: the backups of campaigns no longer in the library. */
export const orphanBackupsResponseSchema = singleResponse(
  z.array(z.object({ id: z.string(), name: z.string(), backups: z.array(backupSchema) }).strict()),
);
export type OrphanBackups = z.infer<typeof orphanBackupsResponseSchema>['data'][number];

/** The `campaign` slice of the GM's snapshot: the open campaign's id, name and description, or `null` (API §22.6). */
export const gmCampaignModuleSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    description: z.string().nullable(),
    /** The campaign's last automatic backup failed. */
    backupFailed: z.literal(true).optional(),
  })
  .strict()
  .nullable();
export type GmCampaignModule = z.infer<typeof gmCampaignModuleSchema>;

/** The `campaign` slice of a table device's snapshot: the id only, never the name or the folder. */
export const tableCampaignModuleSchema = z.object({ id: z.string() }).strict().nullable();
export type TableCampaignModule = z.infer<typeof tableCampaignModuleSchema>;
