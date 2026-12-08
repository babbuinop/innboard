import { describe, expect, it } from 'vitest';
import { AssetService } from '../src/asset-service.js';
import { CharacterService } from '../src/character-service.js';
import { charactersModule } from '../src/characters-module.js';
import { MapService } from '../src/map-service.js';
import { mapsModule } from '../src/maps-module.js';
import type { CampaignScope, OpenCampaign } from '../src/open-campaign.js';
import { SnapshotService } from '../src/snapshot.js';
import { StateBus } from '../src/state-bus.js';
import {
  FakeClock,
  FakeSecrets,
  InMemoryDeviceRepository,
  inMemoryCampaign,
  InMemoryMapStore,
  SequentialIds,
} from './support/fakes.js';

/** A slot the test can point at another campaign, as the library will when the GM opens one (ADR-030). */
class SwappableCampaign implements OpenCampaign {
  constructor(private scope: CampaignScope) {}
  current(): CampaignScope {
    return this.scope;
  }
  opened(): CampaignScope {
    return this.scope;
  }
  campaignId(): string {
    return 'c-1';
  }
  pointAt(scope: CampaignScope): void {
    this.scope = scope;
  }
}

describe('the open campaign', () => {
  it('reaches every service and snapshot module as soon as the open campaign points elsewhere', async () => {
    const first = inMemoryCampaign(new InMemoryMapStore()).current();
    const second = inMemoryCampaign(new InMemoryMapStore()).current();
    const campaign = new SwappableCampaign(first);
    const bus = new StateBus();
    const ids = new SequentialIds();
    const clock = new FakeClock();
    const devices = new InMemoryDeviceRepository();
    const assets = new AssetService({ campaign, secrets: new FakeSecrets(), ids, clock });
    const maps = new MapService({ campaign, assets, ids, clock, bus });
    const characters = new CharacterService({
      campaign,
      assets,
      portraits: { square: async (bytes) => bytes },
      ids,
      clock,
      bus,
    });
    const snapshots = new SnapshotService(
      [mapsModule({ campaign }), charactersModule({ campaign, devices })],
      bus,
    );

    await maps.createDungeon('Crypt');
    await characters.create('Aria');
    campaign.pointAt(second);
    await maps.createDungeon('Tower');

    const gm = snapshots.project(await snapshots.load(), { kind: 'GM' }, 'gm').modules as {
      maps: { dungeons: Array<{ name: string }> };
      characters: { characters: unknown[] };
    };
    expect(gm.maps.dungeons.map((d) => d.name)).toEqual(['Tower']);
    expect(gm.characters.characters).toEqual([]);
    expect(await characters.list()).toEqual([]);
    // The first campaign kept what was made in it.
    expect((await first.dungeons.list()).map((d) => d.name)).toEqual(['Crypt']);
    expect((await first.characters.list()).map((c) => c.name)).toEqual(['Aria']);
  });
});
