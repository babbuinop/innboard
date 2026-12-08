import { pngBytes } from '@innboard/test-utils';
import { expect, test, type TableServer } from '../fixtures.js';

/*
 * The Script pane of Session mode (release 0.9, ticket 08), in Safari's engine: a scene marked played is kept by the
 * server, and a map link opens that map for editing while the table (what the TV follows) stays on its own map.
 */

const DESKTOP = 'Desktop Safari (WebKit)';
const NAME = 'Evening';

const idOf = (reply: { json: { data?: unknown } | null }) =>
  (reply.json!.data as { id: string }).id;

async function removeNote(table: TableServer) {
  await table.api('DELETE', `${table.scope}/notes/${encodeURIComponent(NAME)}`);
}

test.describe('the Script pane', () => {
  // Playwright insists the first argument is a destructuring pattern, even when no fixture is wanted.
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== DESKTOP, 'The console runs on the GM’s computer.');
  });

  test.beforeEach(async ({ table }) => {
    test.skip(table.lanUrl === null, table.noLanReason ?? 'No LAN address.');
    await table.clearMaps();
    await removeNote(table);
    const made = await table.api('POST', `${table.scope}/notes`, {
      json: { name: NAME, kind: 'session-script', language: 'en' },
    });
    expect(made.status).toBe(201);
    const saved = await table.api('PUT', `${table.scope}/notes/${encodeURIComponent(NAME)}`, {
      json: {
        content:
          '---\nkind: session-script\n---\n# Evening\n## Arrival\nGo down to the [[Cellar]].\n',
      },
    });
    expect(saved.status).toBe(204);
  });
  test.afterEach(async ({ table }) => removeNote(table));

  test('marks a scene played, and opens a linked map for editing while the table stays on its map', async ({
    page,
    table,
  }) => {
    const dungeonId = idOf(
      await table.api('POST', `${table.scope}/dungeons`, { json: { name: 'The Keep' } }),
    );
    const upload = async (name: string, colour: [number, number, number]) =>
      idOf(
        await table.api('POST', `${table.scope}/maps?${new URLSearchParams({ name, dungeonId })}`, {
          bytes: pngBytes(420, 280, () => colour),
        }),
      );
    const hall = await upload('Gate hall', [255, 255, 255]);
    await upload('Cellar', [10, 90, 200]);
    await table.api('PUT', `${table.scope}/table/map`, { json: { mapId: hall } });
    const active = async () =>
      (await table.api('GET', `${table.scope}/maps`)).json!.data as { activeMapId: string | null };

    await page.goto(`${table.planningUrl}/gm/`);
    await page.getByTestId('session-back').click();
    await page.getByTestId('dock-script').click();
    const pane = page.getByTestId('script-pane');
    const played = pane.getByTestId('script-played-Arrival');
    await expect(played).toBeVisible();

    await played.click();
    await expect
      .poll(
        async () =>
          (
            (await table.api('GET', `${table.scope}/scene-marks`)).json!.data as {
              marks: Array<{ script: string; scene: string }>;
            }
          ).marks,
      )
      .toMatchObject([{ script: NAME, scene: 'Arrival' }]);
    await expect(played).toBeChecked();

    await pane.getByRole('button', { name: 'Cellar' }).click();
    await expect(
      page.getByTestId('pane-table').getByRole('button', { name: /Cellar/ }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('table-badge')).toContainText('On the table: Gate hall');
    expect((await active()).activeMapId).toBe(hall);
  });
});
