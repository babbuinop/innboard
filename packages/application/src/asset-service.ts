import { checkImage, DomainError, type Asset } from '@innboard/domain';
import type { CampaignScope, OpenCampaign } from './open-campaign.js';
import type { Clock, IdGenerator, SecretService } from './ports.js';

/** Importing, de-duplicating and removing the files that content points at (DOMAIN_MODEL §20). */
export class AssetService {
  constructor(
    private readonly deps: {
      /** The open campaign's asset rows and file store. */
      campaign: OpenCampaign;
      secrets: SecretService;
      ids: IdGenerator;
      clock: Clock;
    },
  ) {}

  private get campaign(): CampaignScope {
    return this.deps.campaign.current();
  }

  /**
   * Validates the bytes, and stores them unless a file with the same checksum is already there, in
   * which case that asset is reused. The file is written before the row, so a row never points at nothing.
   */
  async importImage(bytes: Uint8Array, fileName: string): Promise<Asset> {
    const info = checkImage(bytes);
    const checksum = this.deps.secrets.checksum(bytes);
    const existing = await this.campaign.assets.findByChecksum(checksum);
    if (existing) return existing;

    const id = this.deps.ids.next();
    const now = this.deps.clock.now().toISOString();
    const asset: Asset = {
      id,
      fileName: fileName.replace(/[^\w.-]+/g, '_').slice(0, 80) || 'image',
      mimeType: info.mimeType,
      type: 'IMAGE',
      sizeBytes: bytes.length,
      // Built from our own identifier and extension, never from anything the client sent.
      storageKey: `images/${id}.${info.extension}`,
      checksum,
      width: info.width,
      height: info.height,
      createdAt: now,
      updatedAt: now,
    };
    await this.campaign.files.put(asset.storageKey, bytes);
    try {
      await this.campaign.assets.insert(asset);
    } catch (error) {
      await this.campaign.files.remove(asset.storageKey).catch(() => undefined);
      throw error;
    }
    return asset;
  }

  async require(id: string): Promise<Asset> {
    const asset = await this.campaign.assets.findById(id);
    if (!asset) throw new DomainError('ASSET_NOT_FOUND');
    return asset;
  }

  /** Deletes the asset and its file, but only if nothing uses it any more. Returns whether it did. */
  async releaseIfUnused(id: string | null): Promise<boolean> {
    if (!id) return false;
    const asset = await this.campaign.assets.findById(id);
    if (!asset || (await this.campaign.assets.isReferenced(id))) return false;
    await this.campaign.assets.delete(id);
    await this.campaign.files.remove(asset.storageKey);
    return true;
  }

  /** At start: removes assets that nothing uses (left by a crash between writing a file and linking it). */
  async sweepUnused(): Promise<number> {
    let removed = 0;
    for (const asset of await this.campaign.assets.list())
      if (await this.releaseIfUnused(asset.id)) removed += 1;
    return removed;
  }
}
