import {
  assertShowable,
  type Asset,
  type Device,
  createDocumentHandout,
  createImageHandout,
  DomainError,
  editHandout,
  INTERACTIVE_TARGET,
  isDisplayDevice,
  replaceHandoutImage,
  type Handout,
  type HandoutPatch,
  type HandoutTransition,
  transitionHandout,
} from '@innboard/domain';
import type { AssetService } from './asset-service.js';
import type { CampaignScope, OpenCampaign } from './open-campaign.js';
import type { Clock, DeviceRepository, IdGenerator } from './ports.js';
import type { StateBus } from './state-bus.js';

export interface HandoutServiceDeps {
  /** The open campaign's handouts, grants, characters, what each screen shows, and unit of work. */
  campaign: OpenCampaign;
  /** The installation's devices: to tell a display device from anything else when the GM picks a screen. */
  devices: DeviceRepository;
  /** The files behind picture handouts; the same store and rules as maps. */
  assets: AssetService;
  ids: IdGenerator;
  clock: Clock;
  bus: StateBus;
}

/** Who is asking for a picture: the GM, or whatever device the request's cookie names (`null` for none). */
export type HandoutImageAudience = { gm: true } | { gm: false; device: Device | null };

export interface NewDocumentHandout {
  title: unknown;
  description?: unknown;
  gmNotes?: unknown;
  document: unknown;
}

/**
 * The handout library (ADR-028). Every change is computed on a copy by the domain first, so a refused one
 * changes nothing, and is then written in one transaction and announced on the bus.
 */
export class HandoutService {
  constructor(private readonly deps: HandoutServiceDeps) {}

  private get campaign(): CampaignScope {
    return this.deps.campaign.current();
  }

  private get now(): Date {
    return this.deps.clock.now();
  }

  async require(id: string): Promise<Handout> {
    const handout = await this.campaign.handouts.findById(id);
    if (!handout) throw new DomainError('HANDOUT_NOT_FOUND');
    return handout;
  }

  async createDocument(input: NewDocumentHandout): Promise<Handout> {
    const handout = createDocumentHandout({ id: this.deps.ids.next(), ...input }, this.now);
    await this.campaign.uow.run(() => this.campaign.handouts.insert(handout));
    this.deps.bus.commit();
    return handout;
  }

  /**
   * A picture handout from uploaded bytes. The bytes and the title are checked before anything is stored, so a
   * refused upload leaves no file behind; a failure after the file is stored removes it again.
   */
  async createImage(input: { title: unknown; bytes: Uint8Array }): Promise<Handout> {
    createImageHandout({ id: 'check', title: input.title, assetId: 'check' }, this.now);
    const asset = await this.deps.assets.importImage(input.bytes, 'handout');
    try {
      const handout = createImageHandout(
        { id: this.deps.ids.next(), title: input.title, assetId: asset.id },
        this.now,
      );
      await this.campaign.uow.run(() => this.campaign.handouts.insert(handout));
      this.deps.bus.commit();
      return handout;
    } catch (error) {
      await this.deps.assets.releaseIfUnused(asset.id);
      throw error;
    }
  }

  /**
   * Another picture for a picture handout. Whatever else it holds stays. The old file goes only if nothing else uses
   * it (not even another handout or a map holding the same bytes).
   */
  async replaceImage(id: string, bytes: Uint8Array): Promise<Handout> {
    const handout = await this.require(id);
    // Refused before anything is stored: a document has no picture (the asset service refuses a non-image).
    replaceHandoutImage(handout, 'check', this.now);
    const asset = await this.deps.assets.importImage(bytes, 'handout');
    try {
      const next = await this.campaign.uow.run(async () => {
        const replaced = replaceHandoutImage(await this.require(id), asset.id, this.now);
        await this.campaign.handouts.update(replaced);
        return replaced;
      });
      await this.deps.assets.releaseIfUnused(handout.assetId);
      this.deps.bus.commit();
      return next;
    } catch (error) {
      await this.deps.assets.releaseIfUnused(asset.id);
      throw error;
    }
  }

  /**
   * The picture to send. Anyone who may not have it is answered exactly as if the handout did not exist
   * (`NOT_FOUND`), whether it is hidden, a document, or unknown: nobody can tell a secret picture from none.
   */
  async imageFor(id: string, audience: HandoutImageAudience): Promise<Asset> {
    if (audience.gm) {
      const handout = await this.require(id);
      if (!handout.assetId) throw new DomainError('NOT_FOUND');
      return this.deps.assets.require(handout.assetId);
    }
    const handout = await this.campaign.handouts.findById(id);
    const device = audience.device;
    if (
      !handout ||
      !handout.assetId ||
      handout.status !== 'PUBLISHED' ||
      !device ||
      device.status !== 'ASSIGNED' ||
      !(await this.deviceMayHave(device, handout.id))
    ) {
      throw new DomainError('NOT_FOUND');
    }
    return this.deps.assets.require(handout.assetId);
  }

  /** A phone: its character holds a grant. A tablet or a TV: its target shows the handout. Checked on every request. */
  private async deviceMayHave(device: Device, handoutId: string): Promise<boolean> {
    switch (device.deviceClass) {
      case 'PLAYER': {
        const characterId =
          (await this.campaign.holds.findByDevice(device.id))?.characterId ?? null;
        if (characterId === null) return false;
        const grants = await this.campaign.grants.list();
        return grants.some((g) => g.handoutId === handoutId && g.characterId === characterId);
      }
      case 'INTERACTIVE':
        return this.shownOn(INTERACTIVE_TARGET, handoutId);
      case 'DISPLAY':
        return this.shownOn(device.id, handoutId);
      default:
        return false;
    }
  }

  private async shownOn(target: string, handoutId: string): Promise<boolean> {
    const screens = await this.campaign.screens.list();
    return screens.some((s) => s.target === target && s.handoutId === handoutId);
  }

  async edit(id: string, patch: HandoutPatch): Promise<Handout> {
    const next = await this.campaign.uow.run(async () => {
      const edited = editHandout(await this.require(id), patch, this.now);
      await this.campaign.handouts.update(edited);
      return edited;
    });
    this.deps.bus.commit();
    return next;
  }

  /** Publish, archive or unarchive. A forbidden move is refused by the domain and changes nothing. */
  async transition(id: string, transition: HandoutTransition): Promise<Handout> {
    const next = await this.campaign.uow.run(async () => {
      const moved = transitionHandout(await this.require(id), transition, this.now);
      await this.campaign.handouts.update(moved);
      // An archived handout leaves every screen showing it, at once.
      if (moved.status !== 'PUBLISHED') await this.campaign.screens.clearHandout(id);
      return moved;
    });
    this.deps.bus.commit();
    return next;
  }

  /**
   * Puts a published document on a screen in place of the map, replacing what it showed, or sends the screen back to
   * the map with `null` (API §15.9). The target is `interactive` (every tablet shares it) or a display device's id.
   * A refusal changes nothing.
   */
  async show(target: string, handoutId: string | null): Promise<void> {
    await this.campaign.uow.run(async () => {
      await this.requireScreen(target);
      if (handoutId === null) {
        await this.campaign.screens.clear(target);
        return;
      }
      assertShowable(await this.require(handoutId));
      await this.campaign.screens.set({ target, handoutId });
    });
    this.deps.bus.commit();
  }

  /** An unknown target (not the tablet, and not a display device) is a `NOT_FOUND`, like any unknown id. */
  private async requireScreen(target: string): Promise<void> {
    if (target === INTERACTIVE_TARGET) return;
    const device = await this.deps.devices.findById(target);
    if (!device || !isDisplayDevice(device)) throw new DomainError('NOT_FOUND');
  }

  /** Grants a handout to a character, on any status. Idempotent. Takes effect only while it is published. */
  async grant(id: string, characterId: string): Promise<void> {
    await this.campaign.uow.run(async () => {
      await this.requireBoth(id, characterId);
      await this.campaign.grants.add({ handoutId: id, characterId });
    });
    this.deps.bus.commit();
  }

  /** Revokes a grant. Idempotent. */
  async revoke(id: string, characterId: string): Promise<void> {
    await this.campaign.uow.run(async () => {
      await this.requireBoth(id, characterId);
      await this.campaign.grants.remove({ handoutId: id, characterId });
    });
    this.deps.bus.commit();
  }

  /** The handout first, so an unknown handout is always HANDOUT_NOT_FOUND; then the character. */
  private async requireBoth(id: string, characterId: string): Promise<void> {
    await this.require(id);
    if (!(await this.campaign.characters.findById(characterId))) throw new DomainError('NOT_FOUND');
  }

  async delete(id: string): Promise<void> {
    const handout = await this.campaign.uow.run(async () => {
      const found = await this.require(id);
      await this.campaign.handouts.delete(id);
      return found;
    });
    // The file goes only if nothing else (another handout, a map) uses the same bytes.
    await this.deps.assets.releaseIfUnused(handout.assetId);
    this.deps.bus.commit();
  }
}
