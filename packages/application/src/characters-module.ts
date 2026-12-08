import type { Character, Device } from '@innboard/domain';
import type { CharacterHold } from './character-holds.js';
import type { OpenCampaign } from './open-campaign.js';
import type { DeviceRepository } from './ports.js';
import type { StateModule, Viewer } from './snapshot.js';

export interface CharactersState {
  characters: readonly Character[];
  devices: readonly Device[];
  /** Which phone holds which character in the open campaign (DOMAIN_MODEL §21.2a). */
  holds: readonly CharacterHold[];
  /** To write the address of a portrait. */
  campaignId: string;
}

/** Where a portrait is served. The asset id changes with the picture, so a replaced portrait is fetched again. */
export const portraitAddress = (campaignId: string, assetId: string) =>
  `/api/v1/campaigns/${encodeURIComponent(campaignId)}/portraits/${encodeURIComponent(assetId)}`;

const portraitOf = (state: CharactersState, character: Character): string | null =>
  character.avatarAssetId === null
    ? null
    : portraitAddress(state.campaignId, character.avatarAssetId);

export interface GmCharacterView {
  id: string;
  name: string;
  portrait: string | null;
  /** The phone holding it, for the GM's list. */
  heldBy: { deviceId: string; shortId: string; label: string | null } | null;
}

/** What a phone's picker shows: whether a character is taken, never by whom (API §17.6). */
export interface PickerCharacterView {
  id: string;
  name: string;
  taken: boolean;
  /** Only for the character this phone holds and the ones nobody holds: what its picker offers. */
  portrait: string | null;
}

/** What a screen's idle screen shows (a TV or the tablet): a name and whether a phone holds it, without the character's id. */
export interface DisplayCharacterView {
  name: string;
  held: boolean;
  /** Only for the characters the Idle screen lists, which are the ones no phone holds. */
  portrait: string | null;
}

export type CharactersView =
  | { characters: GmCharacterView[] }
  | { characters: PickerCharacterView[]; ownCharacterId: string | null }
  | { characters: DisplayCharacterView[] };

export function gmCharactersView(state: CharactersState): CharactersView {
  const devices = new Map(state.devices.map((device) => [device.id, device]));
  const holders = new Map(
    state.holds.flatMap((hold) => {
      const device = devices.get(hold.deviceId);
      return device ? [[hold.characterId, device] as const] : [];
    }),
  );
  return {
    characters: state.characters.map((character) => {
      const holder = holders.get(character.id);
      return {
        id: character.id,
        name: character.name,
        portrait: portraitOf(state, character),
        heldBy: holder
          ? { deviceId: holder.id, shortId: holder.shortId, label: holder.label }
          : null,
      };
    }),
  };
}

const heldCharacterIds = (state: CharactersState) =>
  new Set(state.holds.map((hold) => hold.characterId));

export function pickerCharactersView(state: CharactersState, deviceId: string): CharactersView {
  const taken = heldCharacterIds(state);
  const own = state.holds.find((hold) => hold.deviceId === deviceId)?.characterId ?? null;
  return {
    characters: state.characters.map((character) => ({
      id: character.id,
      name: character.name,
      taken: taken.has(character.id),
      portrait:
        !taken.has(character.id) || character.id === own ? portraitOf(state, character) : null,
    })),
    ownCharacterId: own,
  };
}

/** Names and holds only: a screen has no use for an id, which would also say whom a handout is granted to. */
export function displayCharactersView(state: CharactersState): CharactersView {
  const held = heldCharacterIds(state);
  return {
    characters: state.characters.map((character) => ({
      name: character.name,
      held: held.has(character.id),
      portrait: held.has(character.id) ? null : portraitOf(state, character),
    })),
  };
}

/**
 * The characters slice. The GM sees who holds what. A phone sees the list with a `taken` flag and which one
 * is its own. A TV and a tablet see the names and which are held, to name on their idle screen the characters no phone
 * holds. A waiting device receives nothing: it has no use for it.
 */
export function charactersModule(deps: {
  campaign: OpenCampaign;
  devices: DeviceRepository;
}): StateModule<CharactersState, CharactersView | undefined> {
  return {
    id: 'characters',
    async load() {
      // No campaign open: no characters to hold (ADR-030).
      const campaign = deps.campaign.opened();
      const campaignId = deps.campaign.campaignId() ?? '';
      const [characters, holds, devices] = await Promise.all([
        campaign ? campaign.characters.list() : [],
        campaign ? campaign.holds.list() : [],
        deps.devices.list(),
      ]);
      return { characters, devices, holds, campaignId };
    },
    filter(state, viewer: Viewer) {
      switch (viewer.kind) {
        case 'GM':
          return gmCharactersView(state);
        case 'DEVICE':
          if (viewer.deviceClass === 'PLAYER') return pickerCharactersView(state, viewer.deviceId);
          // Named one by one: a class added later receives nothing until somebody decides it should.
          if (viewer.deviceClass === 'DISPLAY' || viewer.deviceClass === 'INTERACTIVE')
            return displayCharactersView(state);
          return undefined;
        case 'WAITING':
          return undefined;
      }
    },
  };
}
