import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, rmSync } from 'node:fs';
import {
  gmHandoutsModuleSchema,
  gmMapsResponseSchema,
  gmTokensModuleSchema,
} from '@innboard/contracts';
import { fictionalPackMarkers as marker } from '@innboard/test-utils';
import { startCampaignHarness, type CampaignHarness } from '../../src/harness/index.js';
import { makeCampaignFolder, type MadeCampaign } from '../support/campaign-folder.js';

/*
 * The exported test harness (release 0.7, ticket 08), tested the way a campaign pack uses it: a campaign folder goes in,
 * a real server opens it, devices join and play, and everything they received is searched. The campaign below is made
 * up in test/support; the real one lives outside this repository.
 */

const scratch: string[] = [];
const campaigns: MadeCampaign[] = [];
const harnesses: CampaignHarness[] = [];
afterEach(async () => {
  while (harnesses.length > 0) await harnesses.pop()!.close();
  for (const item of campaigns.splice(0)) item.remove();
  for (const folder of scratch.splice(0)) rmSync(folder, { recursive: true, force: true });
});

const ROOMS = 'fictional/rooms';
async function started() {
  const campaign = await makeCampaignFolder();
  campaigns.push(campaign);
  const harness = await startCampaignHarness({ folder: campaign.folder });
  harnesses.push(harness);
  return { campaign, harness };
}

/** The GM changes the state of the one drawn map: which rooms are shown, which overlays are on. */
async function patchDrawn(harness: CampaignHarness, body: unknown): Promise<void> {
  const map = gmMapsResponseSchema
    .parse((await harness.gm.get('/api/v1/maps')).json)
    .data.dungeons.flatMap((d) => d.maps)[0]!;
  const patched = await harness.gm.patch('/api/v1/maps/' + map.id + '/drawn', { body });
  expect(patched.status).toBe(204);
}

describe('startCampaignHarness', () => {
  it('opens a throwaway copy of the folder and puts devices on the table', async () => {
    const { campaign, harness } = await started();
    expect(harness.folder).not.toBe(campaign.folder);
    const tablet = await harness.evening.tablet();
    const tv = await harness.evening.tv();
    const phone = await harness.evening.phone('mira-phone', 'Mira');

    for (const screen of [tablet, tv, phone]) {
      expect(screen.tableMap()?.caption, screen.label).toBe('ground floor');
      expect(
        screen.tableTokens().map((t) => t.label),
        screen.label,
      ).toEqual(['Mira', 'Bran']);
    }
    // The campaign starts with every room shown; the GM hides the vault, and no screen draws it.
    await patchDrawn(harness, { revealed: { vault: false } });
    await harness.evening.everyDevice('the vault is not drawn', async (s) => {
      const picture = await s.picture();
      return (
        picture.includes('<svg') && picture.includes('Annex') && !picture.includes(marker.vault)
      );
    });
  });

  it("plays a phone's own token, refuses another's, and shows a revealed room on every screen", async () => {
    const { harness } = await started();
    const { evening, gm } = harness;
    const tv = await evening.tv();
    const mira = await evening.phone('mira-phone', 'Mira');
    await evening.phone('bran-phone', 'Bran');

    const tokens = gmTokensModuleSchema.parse(
      ((await gm.get('/api/v1/token-definitions')).json as { data: unknown }).data,
    );
    const idOf = (label: string) => tokens.instances.find((i) => i.label === label)!.id;
    expect(await mira.moveToken(idOf('Mira'), 9, 9)).toEqual({ ok: true });
    expect(await mira.moveToken(idOf('Bran'), 0, 0)).toEqual({ ok: false, code: 'FORBIDDEN' });
    await evening.everyDevice('Mira moved', (s) => {
      const token = s.tableTokens().find((t) => t.label === 'Mira');
      return token?.column === 9 && token.row === 9;
    });

    await patchDrawn(harness, { revealed: { vault: false } });
    await evening.everyDevice(
      'the vault is hidden',
      async (s) => !(await s.picture()).includes(marker.vault),
    );
    const hidden = await tv.picture();
    await patchDrawn(harness, { revealed: { vault: true } });
    await evening.everyDevice('the vault is drawn', async (s) =>
      (await s.picture()).includes(marker.vault),
    );
    expect(await tv.picture()).not.toBe(hidden);
  });

  it('searches everything each screen received, and says which screen got what', async () => {
    const { harness } = await started();
    const { evening, gm } = harness;
    const tablet = await evening.tablet();
    await evening.tv();
    const mira = await evening.phone('mira-phone', 'Mira');
    const bran = await evening.phone('bran-phone', 'Bran');

    // With the vault hidden, nothing about it has reached any screen, in a snapshot or in a picture.
    await patchDrawn(harness, { revealed: { vault: false } });
    await evening.everyDevice('the pictures are drawn without the vault', async (s) => {
      const picture = await s.picture();
      return picture.includes('Annex') && !picture.includes(marker.vault);
    });
    evening.expectNoSecrets([marker.vault, marker.vaultLabel, ROOMS, harness.folder]);

    // The GM gives the letter to Mira's phone and shows it on the tablet: the search for it must now fail, readably,
    // on exactly those two screens, and still pass on Bran's.
    const letter = gmHandoutsModuleSchema
      .parse(((await gm.get('/api/v1/handouts')).json as { data: unknown }).data)
      .handouts.find((h) => h.title === 'The queen letter')!;
    const miraId = (await evening.characters()).find((c) => c.name === 'Mira')!.id;
    expect(
      (await gm.post('/api/v1/handouts/' + letter.id + '/publish', { view: 'gm' })).status,
    ).toBe(204);
    expect((await gm.put('/api/v1/handouts/' + letter.id + '/grants/' + miraId)).status).toBe(204);
    expect(
      (
        await gm.put('/api/v1/table/screens/interactive/handout', {
          body: { handoutId: letter.id },
        })
      ).status,
    ).toBe(204);
    await evening.everyDevice('the letter has reached Mira and the tablet', (s) =>
      s === bran || s.label === 'tv'
        ? true
        : s === mira
          ? s.handoutTitles().includes(letter.title)
          : s.shownTitle() === letter.title,
    );

    const secret = 'The queen writes in her own hand.';
    expect(() => evening.expectNoSecrets([secret])).toThrow(
      new RegExp(
        '^(tablet|mira-phone) received "' + secret.replace('.', '\\.') + '": Secret leaked in',
      ),
    );
    expect(() => evening.expectNoSecrets([secret], [bran])).not.toThrow();
    expect(() => evening.expectNoSecrets([secret], [tablet])).toThrow(/^tablet received/);
  });

  it('restarts the server on the same data: the campaign reopens and every device finds its place', async () => {
    const { harness } = await started();
    const { evening } = harness;
    await evening.tv();
    await evening.phone('mira-phone', 'Mira');

    const screens = await harness.restart();
    expect(screens.map((s) => s.label)).toEqual(['tv', 'mira-phone']);
    const [tv, phone] = screens;
    expect(tv!.tableMap()?.caption).toBe('ground floor');
    expect(phone!.tableTokens().map((t) => t.label)).toEqual(['Mira', 'Bran']);
    // The phone's own requests go to the new address, and its cookie is still good there.
    expect(await phone!.picture()).toContain('<svg');
    // The phone still holds Mira: its own token moves, with the cookie it had before the restart.
    const tokens = gmTokensModuleSchema.parse(
      ((await harness.gm.get('/api/v1/token-definitions')).json as { data: unknown }).data,
    );
    const miraToken = tokens.instances.find((i) => i.label === 'Mira')!.id;
    expect(await phone!.moveToken(miraToken, 2, 2)).toEqual({ ok: true });
  });

  it('leaves nothing behind when it closes', async () => {
    const { harness } = await started();
    const dir = harness.test.dir;
    await harness.close();
    harnesses.pop();
    expect(existsSync(dir)).toBe(false);
  });
});
