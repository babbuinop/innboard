import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  AssetService,
  CharacterService,
  HandoutService,
  MapService,
  StateBus,
  TokenService,
} from '@innboard/application';
import type { DeviceRepository } from '@innboard/application';
import { defaultCampaignMigrationsFolder } from '@innboard/database';
import { fictionalPackDir } from '@innboard/test-utils';
import { FileCampaignFolders } from '../../src/campaign-folders.js';
import { NodeSecretService, SystemClock, UuidGenerator } from '../../src/node-services.js';
import { OpenCampaignSlot } from '../../src/open-campaign-slot.js';
import { JsPortraitScaler } from '../../src/portrait-scaler.js';

/** The fictional campaign the harness test plays: a drawn floor, two PCs placed on it and one letter, all shown. */
export interface MadeCampaign {
  folder: string;
  remove(): void;
}

// The harness test needs no device, so a handout is never pushed to a screen from here.
const noDevices = {} as DeviceRepository;

export async function makeCampaignFolder(): Promise<MadeCampaign> {
  const root = mkdtempSync(join(tmpdir(), 'harness-campaign-'));
  const folder = join(root, 'campaign');
  const folders = new FileCampaignFolders(root, defaultCampaignMigrationsFolder(), () => {});
  const slot = new OpenCampaignSlot();
  const clock = new SystemClock();
  const ids = new UuidGenerator();
  try {
    const now = clock.now().toISOString();
    await folders.create(folder, {
      id: ids.next(),
      name: 'Fictional',
      description: null,
      createdAt: now,
      updatedAt: now,
    });
    mkdirSync(join(folder, 'pack'), { recursive: true });
    cpSync(fictionalPackDir, join(folder, 'pack'), { recursive: true });
    slot.swap(await folders.open(folder, true, now));

    const deps = { campaign: slot, clock, ids };
    const bus = new StateBus();
    const assets = new AssetService({ ...deps, secrets: new NodeSecretService() });
    const maps = new MapService({ ...deps, assets, bus });
    const characters = new CharacterService({
      ...deps,
      assets,
      portraits: new JsPortraitScaler(),
      bus,
    });
    const tokens = new TokenService({ ...deps, bus });
    const handouts = new HandoutService({ ...deps, devices: noDevices, assets, bus });

    const dungeon = await maps.createDungeon('The Keep');
    const map = await maps.createDrawnMap({
      name: 'Ground floor',
      caption: 'ground floor',
      dungeonId: dungeon.id,
      drawingRef: 'fictional/rooms',
      settings: {
        revealed: { hall: true, annex: true, vault: true },
        overlays: { barricade: false },
        options: { grid: true, coords: true, lights: true },
      },
    });
    await maps.setActiveMap(map.id);
    for (const [name, column] of [
      ['Mira', 5],
      ['Bran', 6],
    ] as const) {
      const made = await characters.create(name);
      const definition = await slot.current().definitions.findByCharacterId(made.id);
      await tokens.place(map.id, { definitionId: definition!.id, column, row: 8, hidden: false });
    }
    await handouts.createDocument({
      title: 'The queen letter',
      gmNotes: '',
      document: {
        heading: 'The queen letter',
        subtitle: 'From the Crown',
        sections: [{ label: '1', text: 'The queen writes in her own hand.' }],
        quote: 'The Queen',
      },
    });
    return { folder, remove: () => rmSync(root, { recursive: true, force: true }) };
  } catch (error) {
    rmSync(root, { recursive: true, force: true });
    throw error;
  } finally {
    slot.swap(null);
  }
}
