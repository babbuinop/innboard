import { cpSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveCampaignMigrationsFolder, resolveMigrationsFolder } from '../config.js';
import {
  bootTestServer,
  gmClientFor,
  gmComputerClientFor,
  type TestClient,
  type TestServer,
} from './test-server.js';
import { Evening, type Device } from './evening.js';

/**
 * Built, the harness sits next to the migrations the server bundle ships; from source they are in the packages. Either
 * way the same two folders the real server resolves at start-up.
 */
const here = dirname(fileURLToPath(import.meta.url));
const migrationsFolder = resolveMigrationsFolder(here);
const campaignMigrationsFolder = resolveCampaignMigrationsFolder(here);

/** A real server on a throwaway copy of a campaign folder, with a session running and the GM at the controls. */
export interface CampaignHarness {
  /** The server under test (its `dir`, `config`, and the address of the GM's own listener). */
  readonly test: TestServer;
  /** The campaign's id in the library, as the console's snapshot gives it. */
  readonly campaignId: string;
  /** The throwaway copy of the campaign folder the server opened. */
  readonly folder: string;
  /** The session's LAN address, where devices join. */
  readonly lan: string;
  /** The GM holding the GM key; its paths are scoped to the open campaign (`/api/v1/maps` and so on). */
  readonly gm: TestClient;
  /** The devices of the evening: the tablet, the TV and the phones. */
  readonly evening: Evening;
  /**
   * Stops the server and starts it again on the same data folder: the campaign reopens, a new session starts, and every
   * device reconnects at the new address with the cookie it already holds. Returns the reconnected devices.
   */
  restart(): Promise<Device[]>;
  /** Closes every connection, stops the server and deletes everything the harness made. */
  close(): Promise<void>;
}

export interface StartCampaignHarnessOptions {
  /** A campaign folder (the app's own). It is copied: the original is never opened or written. */
  folder: string;
}

/**
 * Starts a real InnBoard server on a throwaway copy of a campaign folder, adds the copy to the library, opens it and
 * starts a session. Real sockets, a real SQLite file and the real pack loader: the same path a campaign takes on the
 * GM's computer, minus Electron.
 */
export async function startCampaignHarness(
  options: StartCampaignHarnessOptions,
): Promise<CampaignHarness> {
  let test = await bootTestServer({ campaign: 'none', migrationsFolder, campaignMigrationsFolder });
  try {
    const folder = join(test.dir, 'campaign');
    cpSync(resolve(options.folder), folder, { recursive: true });

    const library = await gmComputerClientFor(test.server.url, 'harness');
    const added = await library.post('/api/v1/campaigns/add-folder', {
      body: { path: folder },
      view: 'gm',
    });
    if (added.status !== 201)
      throw new Error(
        'The library refused the campaign folder (' + added.status + '): ' + added.text,
      );
    const campaignId = (added.json as { data: { id: string } }).data.id;
    // The harness plays the GM who has agreed to run this folder's pack code.
    const confirmed = await library.post('/api/v1/campaigns/' + campaignId + '/confirm-pack', {
      view: 'gm',
    });
    if (confirmed.status !== 204)
      throw new Error('The pack was not confirmed (' + confirmed.status + '): ' + confirmed.text);
    const opened = await library.post('/api/v1/campaigns/' + campaignId + '/open', { view: 'gm' });
    if (opened.status !== 204)
      throw new Error('The campaign did not open (' + opened.status + '): ' + opened.text);

    let lan = await test.startSession();
    const evening = new Evening(lan, await gmClientFor(test.server.url));
    return {
      get test() {
        return test;
      },
      campaignId,
      folder,
      get lan() {
        return lan;
      },
      get gm() {
        return evening.gm;
      },
      evening,
      async restart() {
        test = await test.restart();
        lan = await test.startSession();
        return evening.reconnect(lan, await gmClientFor(test.server.url));
      },
      async close() {
        evening.closeSockets();
        await test.close();
      },
    };
  } catch (error) {
    await test.close();
    throw error;
  }
}
