import {
  assertCanHold,
  assignDevice,
  createDevice,
  DomainError,
  INTERACTIVE_TARGET,
  isDisplayDevice,
  labelDevice,
  markSeen,
  revokeDevice,
  type Device,
} from '@innboard/domain';
import type { CharacterHold } from './character-holds.js';
import type { CampaignScope, OpenCampaign } from './open-campaign.js';
import type { Clock, DeviceRepository, IdGenerator, SecretService } from './ports.js';
import { deviceHint } from './device-hint.js';
import type { JoinTokenService } from './join-token-service.js';
import type { StateBus } from './state-bus.js';

export const DEFAULT_WAITING_LIST_CAP = 20;
/** `lastSeenAt` is rewritten at most this often, so a busy device does not write on every request. */
const SEEN_THROTTLE_MS = 60_000;
const SHORT_ID_ATTEMPTS = 25;

export interface DeviceServiceDeps {
  /** The installation's devices (ADR-023): they never move with a campaign. */
  devices: DeviceRepository;
  /**
   * The open campaign's side: the characters a phone can hold and which phone holds which, and what each screen
   * shows. A device that is disconnected or given another class loses its hold and its screen there at once, and
   * in any other campaign when that one is next opened (`sweepOpenCampaign`).
   */
  campaign: OpenCampaign;
  secrets: SecretService;
  ids: IdGenerator;
  clock: Clock;
  bus: StateBus;
  tokens: JoinTokenService;
  waitingListCap?: number;
}

export interface JoinResult {
  device: Device;
  /** The new cookie value, only when a device was created; otherwise `null` and the cookie is unchanged. */
  cookieToken: string | null;
}

/** The waiting list, assignments and revocation (ADR-014). */
export class DeviceService {
  private readonly cap: number;

  constructor(private readonly deps: DeviceServiceDeps) {
    this.cap = deps.waitingListCap ?? DEFAULT_WAITING_LIST_CAP;
  }

  private get campaign(): CampaignScope {
    return this.deps.campaign.current();
  }

  /** Registers the device behind `cookieToken`, or finds it again. Calling it twice never makes two devices. */
  async join(cookieToken: string | null | undefined, userAgent?: string): Promise<JoinResult> {
    const known = await this.authenticate(cookieToken);
    if (known) return { device: known, cookieToken: null };

    if ((await this.deps.devices.count('WAITING')) >= this.cap)
      throw new DomainError('WAITING_LIST_FULL');

    const token = this.deps.secrets.randomToken();
    const device = createDevice(
      {
        id: this.deps.ids.next(),
        shortId: await this.freshShortId(),
        name: deviceHint(userAgent),
        cookieHash: this.deps.secrets.hash(token),
      },
      this.deps.clock.now(),
    );
    await this.deps.devices.insert(device);
    this.deps.bus.commit();
    return { device, cookieToken: token };
  }

  /** The device behind a cookie, or `null` when the cookie is missing, unknown or revoked. */
  async authenticate(cookieToken: string | null | undefined): Promise<Device | null> {
    if (!cookieToken) return null;
    const device = await this.deps.devices.findByCookieHash(this.deps.secrets.hash(cookieToken));
    if (!device || device.status === 'REVOKED') return null;
    return this.touch(device);
  }

  list(): Promise<Device[]> {
    return this.deps.devices.list();
  }

  async assign(id: string, deviceClass: string): Promise<Device> {
    const previous = await this.require(id);
    const assigned = assignDevice(previous, deviceClass, this.deps.clock.now());
    // Cleared first: if the second write fails, the screen is on the map, never on a stale handout. Choosing the same
    // class again changes nothing, so a TV keeps what it shows.
    if (previous.deviceClass !== assigned.deviceClass) await this.forgetInOpenCampaign(id);
    await this.deps.devices.update(assigned);
    this.deps.bus.commit();
    return assigned;
  }

  /** The GM names a device, or clears the name with `null`. Invalid input changes nothing. */
  async setLabel(id: string, label: string | null): Promise<Device> {
    const labelled = labelDevice(await this.require(id), label, this.deps.clock.now());
    await this.deps.devices.update(labelled);
    this.deps.bus.commit();
    return labelled;
  }

  /** The GM's "Disconnect": the device becomes unknown again. */
  async revoke(id: string): Promise<Device> {
    const revoked = revokeDevice(await this.require(id), this.deps.clock.now());
    await this.forgetInOpenCampaign(id);
    await this.deps.devices.update(revoked);
    this.deps.bus.commit();
    return revoked;
  }

  /**
   * A device that scanned a QR code. The tablet code makes it the interactive tablet; a character's code
   * makes it a phone holding that character, in one step (ADR-026). A wrong code changes nothing, and a
   * character code is spent only when the character was really taken.
   */
  async redeemJoinToken(device: Device, token: string): Promise<Device> {
    if (this.deps.tokens.matchesTablet(token)) {
      const tablet = await this.assign(device.id, 'INTERACTIVE');
      this.deps.tokens.consumeTablet();
      return tablet;
    }

    const characterId = this.deps.tokens.matchCharacter(token);
    if (!characterId) throw new DomainError('JOIN_TOKEN_INVALID');
    if (!(await this.campaign.characters.findById(characterId))) {
      this.deps.tokens.forgetCharacter(characterId);
      throw new DomainError('JOIN_TOKEN_INVALID');
    }
    await this.requireFree(characterId, device.id);
    const assigned = assignDevice(device, 'PLAYER', this.deps.clock.now());
    assertCanHold(assigned);
    // Another class's hold and screen go with it; a phone that was already a phone keeps its place. The device is
    // written before the hold: a failure in between leaves a phone holding nothing, never a hold on a tablet.
    if (device.deviceClass !== 'PLAYER') await this.forgetInOpenCampaign(device.id);
    await this.deps.devices.update(assigned);
    await this.hold(characterId, device.id);
    this.deps.tokens.consumeCharacter(characterId);
    this.deps.bus.commit();
    return assigned;
  }

  /**
   * The window the desktop app opened on the GM's computer: the single-use local code makes it a TV, with the label the
   * GM will see in Devices (ADR-033). A wrong code changes nothing, and the code is spent only when the label is valid.
   */
  async redeemLocalCode(device: Device, code: string, label: string | null): Promise<Device> {
    // The label is checked first, so an invalid one does not spend the code.
    if (label !== null) labelDevice(device, label, this.deps.clock.now());
    if (!this.deps.tokens.redeemLocal(code)) throw new DomainError('JOIN_TOKEN_INVALID');
    await this.assign(device.id, 'DISPLAY');
    return label === null ? await this.require(device.id) : this.setLabel(device.id, label);
  }

  /** Makes the code Open TV window hands to its window. Who may ask is the route's rule. */
  createLocalCode(): { code: string; expiresAt: Date } {
    const { token, expiresAt } = this.deps.tokens.createLocalCode();
    return { code: token, expiresAt };
  }

  /** A phone takes a character in the open campaign. `CHARACTER_TAKEN` if another phone holds it. */
  async claimCharacter(deviceId: string, characterId: string): Promise<Device> {
    const device = await this.require(deviceId);
    assertCanHold(device);
    if (!(await this.campaign.characters.findById(characterId))) throw new DomainError('NOT_FOUND');
    if ((await this.campaign.holds.findByDevice(deviceId))?.characterId === characterId)
      return device;
    await this.requireFree(characterId, device.id);
    await this.hold(characterId, device.id);
    this.deps.bus.commit();
    return device;
  }

  /** Free: a phone lets go of its character, or the GM frees a stale one. In the open campaign only. */
  async releaseCharacter(deviceId: string): Promise<Device> {
    const device = await this.require(deviceId);
    const campaign = this.deps.campaign.opened();
    if (!campaign || !(await campaign.holds.findByDevice(deviceId))) return device;
    await campaign.uow.run(() => campaign.holds.clearDevice(deviceId));
    this.deps.bus.commit();
    return device;
  }

  /** The character this phone holds in the open campaign, or `null`. Read from the campaign, never from a request. */
  async heldCharacter(deviceId: string): Promise<string | null> {
    return (await this.deps.campaign.opened()?.holds.findByDevice(deviceId))?.characterId ?? null;
  }

  /** Every hold of the open campaign: for the GM's views, and for a phone to find its own. */
  async holds(): Promise<CharacterHold[]> {
    return (await this.deps.campaign.opened()?.holds.list()) ?? [];
  }

  /**
   * Run when a campaign is opened: its holds and screens may name devices this installation no longer has or no longer
   * treats the same (disconnected while another campaign was open, given another class, or a folder brought from
   * another computer). A hold must name an assigned phone and a screen an assigned TV, or it is dropped. The
   * tablet's shared screen names no device and stays. The caller commits the change.
   */
  async sweepOpenCampaign(): Promise<void> {
    const campaign = this.deps.campaign.opened();
    if (!campaign) return;
    const known = new Map((await this.deps.devices.list()).map((device) => [device.id, device]));
    const stale = (deviceId: string, valid: (device: Device) => boolean): boolean => {
      const device = known.get(deviceId);
      return !device || !valid(device);
    };
    const isPhone = (device: Device) =>
      device.status === 'ASSIGNED' && device.deviceClass === 'PLAYER';
    await campaign.uow.run(async () => {
      for (const hold of await campaign.holds.list())
        if (stale(hold.deviceId, isPhone)) await campaign.holds.clearDevice(hold.deviceId);
      for (const screen of await campaign.screens.list())
        if (screen.target !== INTERACTIVE_TARGET && stale(screen.target, isDisplayDevice))
          await campaign.screens.clear(screen.target);
    });
  }

  /** Pairs the phone with the character, in the open campaign's unit of work (the phone's earlier hold is replaced). */
  private hold(characterId: string, deviceId: string): Promise<void> {
    const campaign = this.campaign;
    return campaign.uow.run(() => campaign.holds.set({ characterId, deviceId }));
  }

  /** The device's hold and screen in the open campaign, gone at once. Other campaigns find out when they are opened. */
  private async forgetInOpenCampaign(deviceId: string): Promise<void> {
    const campaign = this.deps.campaign.opened();
    if (!campaign) return;
    await campaign.uow.run(async () => {
      await campaign.holds.clearDevice(deviceId);
      await campaign.screens.clear(deviceId);
    });
  }

  private async requireFree(characterId: string, deviceId: string): Promise<void> {
    const holder = await this.campaign.holds.findByCharacter(characterId);
    if (holder && holder.deviceId !== deviceId) throw new DomainError('CHARACTER_TAKEN');
  }

  private async require(id: string): Promise<Device> {
    const device = await this.deps.devices.findById(id);
    if (!device) throw new DomainError('NOT_FOUND');
    return device;
  }

  private async touch(device: Device): Promise<Device> {
    const now = this.deps.clock.now();
    const last = device.lastSeenAt ? Date.parse(device.lastSeenAt) : 0;
    if (now.getTime() - last < SEEN_THROTTLE_MS) return device;
    const seen = markSeen(device, now);
    await this.deps.devices.update(seen);
    return seen;
  }

  private async freshShortId(): Promise<string> {
    for (let attempt = 0; attempt < SHORT_ID_ATTEMPTS; attempt++) {
      const candidate = this.deps.secrets.shortId();
      if (!(await this.deps.devices.findByShortId(candidate))) return candidate;
    }
    throw new DomainError('SERVICE_UNAVAILABLE', { message: 'No free short id.' });
  }
}
