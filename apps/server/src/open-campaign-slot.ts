import type {
  BackupRequest,
  CampaignRecord,
  CampaignScope,
  SwappableOpenCampaign,
  OpenedCampaign,
} from '@innboard/application';
import { DomainError } from '@innboard/domain';
import type { FileAssetStore } from './file-asset-store.js';

/** The open campaign as the server sees it: the routes also stream its files, so the store is the concrete one. */
export interface ServerCampaignScope extends CampaignScope {
  readonly files: FileAssetStore;
}

/**
 * The one place the composition root holds the open campaign (ADR-030): its database's repositories and unit of
 * work, and its file store. Every campaign-scoped service and snapshot module reads them from here on each call,
 * so swapping in another campaign moves all of them at once. It owns the campaign's connection: swapping in
 * another, or none, closes the one before.
 */
export class OpenCampaignSlot implements SwappableOpenCampaign<ServerCampaignScope> {
  private held: OpenedCampaign<ServerCampaignScope> | null = null;

  current(): ServerCampaignScope {
    if (!this.held) throw new DomainError('CAMPAIGN_NOT_OPEN');
    return this.held.scope;
  }

  opened(): ServerCampaignScope | null {
    return this.held?.scope ?? null;
  }

  campaignId(): string | null {
    return this.held?.record.id ?? null;
  }

  record(): CampaignRecord | null {
    return this.held?.record ?? null;
  }

  rename(name: string, at: string): CampaignRecord {
    if (!this.held) throw new DomainError('CAMPAIGN_NOT_OPEN');
    return this.held.rename(name, at);
  }

  describe(description: string | null, at: string): CampaignRecord {
    if (!this.held) throw new DomainError('CAMPAIGN_NOT_OPEN');
    return this.held.describe(description, at);
  }

  backup(request: BackupRequest): Promise<void> {
    if (!this.held) throw new DomainError('CAMPAIGN_NOT_OPEN');
    return this.held.backup(request);
  }

  export(at: string): Promise<string> {
    if (!this.held) throw new DomainError('CAMPAIGN_NOT_OPEN');
    return this.held.export(at);
  }

  swap(opened: OpenedCampaign<ServerCampaignScope> | null): void {
    const previous = this.held;
    this.held = opened;
    if (previous && previous !== opened) previous.close();
  }
}
