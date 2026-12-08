import { INTERACTIVE_TARGET } from '@innboard/domain';
import type {
  Asset,
  Handout,
  HandoutContentType,
  HandoutDocument,
  HandoutStatus,
} from '@innboard/domain';
import type { DeviceClass } from '@innboard/domain';
import type { CharacterHold } from './character-holds.js';
import type { HandoutGrant } from './handout-grants.js';
import type { ScreenHandout } from './screen-handouts.js';
import { fingerprint } from './maps-module.js';
import type { OpenCampaign } from './open-campaign.js';
import type { StateModule, Viewer } from './snapshot.js';

export interface HandoutsState {
  handouts: readonly Handout[];
  grants: readonly HandoutGrant[];
  /** What each screen shows instead of the map. */
  screens: readonly ScreenHandout[];
  /** Which phone holds which character in the open campaign: a phone is sent the handouts of the one it holds. */
  holds: readonly CharacterHold[];
  /** The picture handouts' files, to say how big a picture is and to fingerprint its address. */
  assets: ReadonlyMap<string, Asset>;
  /** The open campaign's id: picture addresses are under it (API §6.5). Empty with none open, when there is no handout. */
  campaignId: string;
}

/** A picture: where to ask for it, and its size in pixels. Never a file name or a storage key. */
export interface HandoutImageView {
  url: string;
  width: number;
  height: number;
}

/** A handout as the GM sees it: everything, GM notes and status included. The REST list and the snapshot share it. */
export interface GmHandoutView {
  id: string;
  title: string;
  description: string;
  gmNotes: string;
  contentType: HandoutContentType;
  status: HandoutStatus;
  document: HandoutDocument | null;
  /** The characters holding a grant, whatever the status: a grant takes effect only while published. */
  grantedTo: string[];
  /** The screens showing it: `interactive` for the tablets, or a display device's id. */
  shownOn: string[];
  /** Set for a picture, `null` for a document. */
  image: HandoutImageView | null;
  createdAt: string;
  /** Lets a client tell an edit of a handout it already has from a new one. */
  updatedAt: string;
}

/**
 * A handout as a phone sees it: only what the player may read. Never the GM notes, the status, the grants, an
 * asset id or a file name. A document carries its content, a picture its address (with a fingerprint) and size.
 */
export type PhoneHandoutView = {
  id: string;
  title: string;
  description: string;
  /** Lets the phone tell an edit of a handout it holds from a new one. */
  updatedAt: string;
} & (
  | { contentType: 'DOCUMENT'; document: HandoutDocument }
  | { contentType: 'IMAGE'; image: HandoutImageView }
);

/** What a tablet or a TV receives: the one handout shown on its target, in the phone's shape, or `null` for the map. */
export interface ScreenHandoutView {
  shown: PhoneHandoutView | null;
}

export type HandoutsView =
  { handouts: GmHandoutView[] } | { handouts: PhoneHandoutView[] } | ScreenHandoutView;

/** The address carries a fingerprint of the file, so replacing the picture changes it. The route decides who may use it. */
export const handoutImageAddress = (campaignId: string, id: string) =>
  `/api/v1/campaigns/${encodeURIComponent(campaignId)}/handouts/${id}/image`;

function imageOf(
  campaignId: string,
  handout: Handout,
  assets: ReadonlyMap<string, Asset>,
): HandoutImageView | null {
  const asset = handout.assetId ? assets.get(handout.assetId) : undefined;
  if (!asset || asset.width === null || asset.height === null) return null;
  return {
    url: `${handoutImageAddress(campaignId, handout.id)}?k=${fingerprint(asset)}`,
    width: asset.width,
    height: asset.height,
  };
}

export function toGmHandoutView(
  campaignId: string,
  handout: Handout,
  assets: ReadonlyMap<string, Asset>,
  grantedTo: string[] = [],
  shownOn: string[] = [],
): GmHandoutView {
  return {
    id: handout.id,
    title: handout.title,
    description: handout.description,
    gmNotes: handout.gmNotes,
    contentType: handout.contentType,
    status: handout.status,
    document: handout.document,
    grantedTo,
    shownOn,
    image: imageOf(campaignId, handout, assets),
    createdAt: handout.createdAt,
    updatedAt: handout.updatedAt,
  };
}

/**
 * What a phone receives: the published document handouts granted to the character its device holds, in library
 * order, and none without a character. The character comes from the open campaign's hold for the device, never from a request.
 */
export function phoneHandoutsView(state: HandoutsState, deviceId: string): PhoneHandoutView[] {
  const characterId = state.holds.find((hold) => hold.deviceId === deviceId)?.characterId ?? null;
  if (characterId === null) return [];
  const granted = new Set(
    state.grants
      .filter((grant) => grant.characterId === characterId)
      .map((grant) => grant.handoutId),
  );
  return state.handouts.flatMap((handout) => {
    const view = toPhoneHandoutView(state.campaignId, handout, state.assets);
    return view && granted.has(handout.id) ? [view] : [];
  });
}

/** A handout in the shape a phone or a screen receives, or `null` unless it is published and complete. */
function toPhoneHandoutView(
  campaignId: string,
  handout: Handout,
  assets: ReadonlyMap<string, Asset>,
): PhoneHandoutView | null {
  if (handout.status !== 'PUBLISHED') return null;
  const common = {
    id: handout.id,
    title: handout.title,
    description: handout.description,
    updatedAt: handout.updatedAt,
  };
  if (handout.contentType === 'DOCUMENT') {
    return handout.document === null
      ? null
      : { ...common, contentType: 'DOCUMENT', document: handout.document };
  }
  const image = imageOf(campaignId, handout, assets);
  return image === null ? null : { ...common, contentType: 'IMAGE', image };
}

/**
 * What a tablet or a TV receives: only the handout shown on its own target (every tablet shares `interactive`, a TV
 * has its own), or `null` for the map. Other targets and handouts never reach it.
 */
export function screenHandoutView(state: HandoutsState, target: string): ScreenHandoutView {
  const handoutId = state.screens.find((screen) => screen.target === target)?.handoutId;
  const handout = state.handouts.find((candidate) => candidate.id === handoutId);
  return {
    shown: (handout && toPhoneHandoutView(state.campaignId, handout, state.assets)) ?? null,
  };
}

/** What an assigned device receives: a phone its character's handouts, a tablet or a TV what its screen shows. */
function deviceHandoutsView(
  state: HandoutsState,
  deviceClass: DeviceClass,
  deviceId: string,
): HandoutsView {
  switch (deviceClass) {
    case 'PLAYER':
      return { handouts: phoneHandoutsView(state, deviceId) };
    case 'INTERACTIVE':
      return screenHandoutView(state, INTERACTIVE_TARGET);
    case 'DISPLAY':
      return screenHandoutView(state, deviceId);
  }
}

/**
 * The handouts slice (ADR-028). The GM receives the whole library, with its grants and the screens showing each. A
 * phone receives the published handouts granted to its character. A tablet and a TV receive the one handout shown
 * on their target, or nothing. A waiting device receives **nothing**, not even an empty list.
 */
export function handoutsModule(deps: {
  campaign: OpenCampaign;
}): StateModule<HandoutsState, HandoutsView | undefined> {
  return {
    id: 'handouts',
    async load() {
      const campaign = deps.campaign.opened();
      // No campaign open: no handouts, and every screen on its (empty) map (ADR-030).
      if (!campaign)
        return {
          handouts: [],
          grants: [],
          screens: [],
          holds: [],
          assets: new Map(),
          campaignId: '',
        };
      const [handouts, grants, screens, holds, assets] = await Promise.all([
        campaign.handouts.list(),
        campaign.grants.list(),
        campaign.screens.list(),
        campaign.holds.list(),
        campaign.assets.list(),
      ]);
      return {
        handouts,
        grants,
        screens,
        holds,
        assets: new Map(assets.map((asset) => [asset.id, asset])),
        campaignId: deps.campaign.campaignId() ?? '',
      };
    },
    filter(state, viewer: Viewer) {
      switch (viewer.kind) {
        case 'GM':
          return {
            handouts: state.handouts.map((handout) =>
              toGmHandoutView(
                state.campaignId,
                handout,
                state.assets,
                state.grants.filter((g) => g.handoutId === handout.id).map((g) => g.characterId),
                state.screens.filter((s) => s.handoutId === handout.id).map((s) => s.target),
              ),
            ),
          };
        case 'DEVICE':
          return deviceHandoutsView(state, viewer.deviceClass, viewer.deviceId);
        case 'WAITING':
          return undefined;
      }
    },
  };
}
