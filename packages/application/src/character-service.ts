import {
  checkImage,
  cleanCharacterName,
  createCharacter,
  createPcDefinition,
  nextPcColorIndex,
  DomainError,
  PORTRAIT_SIDE,
  renameCharacter,
  renameDefinitionAfterCharacter,
  setCharacterPortrait,
  type Character,
} from '@innboard/domain';
import type { AssetService } from './asset-service.js';
import type { CampaignScope, OpenCampaign } from './open-campaign.js';
import type { Clock, IdGenerator, PortraitScaler } from './ports.js';
import type { StateBus } from './state-bus.js';

export const MAX_CHARACTERS = 20;

export interface CharacterServiceDeps {
  /** The open campaign's characters, token definitions and unit of work. */
  campaign: OpenCampaign;
  /** The files behind portraits; the same store and rules as maps and handouts. */
  assets: AssetService;
  portraits: PortraitScaler;
  ids: IdGenerator;
  clock: Clock;
  bus: StateBus;
}

/**
 * The player characters (ADR-026). A character and its PC token definition are made, renamed and
 * deleted together, in one transaction, so they can never disagree.
 */
export class CharacterService {
  constructor(private readonly deps: CharacterServiceDeps) {}

  private get campaign(): CampaignScope {
    return this.deps.campaign.current();
  }

  private get now(): Date {
    return this.deps.clock.now();
  }

  list(): Promise<Character[]> {
    return this.campaign.characters.list();
  }

  async require(id: string): Promise<Character> {
    const character = await this.campaign.characters.findById(id);
    if (!character) throw new DomainError('NOT_FOUND');
    return character;
  }

  async create(name: unknown): Promise<Character> {
    cleanCharacterName(name);
    const created = await this.campaign.uow.run(async () => {
      const existing = await this.campaign.characters.count();
      if (existing >= MAX_CHARACTERS) {
        throw new DomainError('BUSINESS_RULE_VIOLATION', {
          details: [{ code: 'TOO_MANY_CHARACTERS', params: { max: MAX_CHARACTERS } }],
        });
      }
      const character = createCharacter({ id: this.deps.ids.next(), name }, this.now);
      await this.campaign.characters.insert(character);
      const taken = (await this.campaign.definitions.list())
        .filter((definition) => definition.characterId !== null)
        .map((definition) => definition.color);
      await this.campaign.definitions.insert(
        createPcDefinition(
          { id: this.deps.ids.next(), character, colorIndex: nextPcColorIndex(taken) },
          this.now,
        ),
      );
      return character;
    });
    this.deps.bus.commit();
    return created;
  }

  async rename(id: string, name: unknown): Promise<Character> {
    const next = renameCharacter(await this.require(id), name, this.now);
    await this.campaign.uow.run(async () => {
      await this.campaign.characters.update(next);
      const definition = await this.campaign.definitions.findByCharacterId(id);
      if (definition) {
        await this.campaign.definitions.update(
          renameDefinitionAfterCharacter(definition, next.name, this.now),
        );
      }
    });
    this.deps.bus.commit();
    return next;
  }

  /**
   * Another portrait, or the first. The bytes are checked and scaled before anything is stored, so a refused
   * upload leaves no file behind; the old file goes only if nothing else uses it.
   */
  async setPortrait(id: string, bytes: Uint8Array): Promise<Character> {
    await this.require(id);
    checkImage(bytes);
    const small = await this.deps.portraits.square(bytes, PORTRAIT_SIDE);
    const asset = await this.deps.assets.importImage(small, 'portrait');
    try {
      const { previous, next } = await this.campaign.uow.run(async () => {
        const current = await this.require(id);
        const changed = setCharacterPortrait(current, asset.id, this.now);
        await this.campaign.characters.update(changed);
        return { previous: current.avatarAssetId, next: changed };
      });
      if (previous !== asset.id) await this.deps.assets.releaseIfUnused(previous);
      this.deps.bus.commit();
      return next;
    } catch (error) {
      await this.deps.assets.releaseIfUnused(asset.id);
      throw error;
    }
  }

  /** The file behind a portrait address. The caller has already decided who may have it. */
  portraitAsset(assetId: string) {
    return this.deps.assets.require(assetId);
  }

  async removePortrait(id: string): Promise<void> {
    const current = await this.require(id);
    await this.campaign.uow.run(() =>
      this.campaign.characters.update(setCharacterPortrait(current, null, this.now)),
    );
    await this.deps.assets.releaseIfUnused(current.avatarAssetId);
    this.deps.bus.commit();
  }

  /** Deletes the character, its token and every placement of it, its portrait, and frees the phone that held it. */
  async delete(id: string): Promise<void> {
    const character = await this.require(id);
    await this.campaign.uow.run(() => this.campaign.characters.delete(id));
    await this.deps.assets.releaseIfUnused(character.avatarAssetId);
    // The hold goes with the character: it is a row of the campaign's own database that cascades.
    this.deps.bus.commit();
  }
}
