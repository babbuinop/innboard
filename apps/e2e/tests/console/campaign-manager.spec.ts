import { expect, test, type TableServer } from '../fixtures.js';

/*
 * The Campaign manager (release 0.9, ticket 04), in Safari's engine: the console lands on it, focusing a session
 * script narrows the graph to what it links, and picking a dot opens its editor.
 */

const NOTES = [
  ['Evening 1', 'session-script', '## Scene one\nThe [[Harbor]] at dusk.\n'],
  ['Evening 2', 'session-script', '## Scene one\nThe [[Tavern]] at night.\n'],
  ['Harbor', 'location', 'Gulls and rope.\n'],
  ['Tavern', 'location', 'Smoke and songs.\n'],
] as const;

async function removeNotes(table: TableServer) {
  for (const [name] of NOTES)
    await table.api('DELETE', `${table.scope}/notes/${encodeURIComponent(name)}`);
}

test.describe('the Campaign manager', () => {
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(({}, testInfo) => {
    test.skip(
      testInfo.project.name !== 'Desktop Safari (WebKit)',
      'The console is checked once, on the desktop.',
    );
  });

  test.beforeEach(async ({ table }) => {
    await removeNotes(table);
    for (const [name, kind, body] of NOTES) {
      const made = await table.api('POST', `${table.scope}/notes`, {
        json: { name, kind, language: 'en' },
      });
      expect(made.status).toBe(201);
      const saved = await table.api('PUT', `${table.scope}/notes/${encodeURIComponent(name)}`, {
        json: { content: `---\nkind: ${kind}\n---\n# ${name}\n${body}` },
      });
      expect(saved.status).toBe(204);
    }
  });
  test.afterEach(async ({ table }) => removeNotes(table));

  test('lands on the manager with the first script focused, narrows to another, shows all, and opens a dot', async ({
    page,
    table,
  }) => {
    await page.goto(`${table.planningUrl}/gm/`);
    await expect(page.getByTestId('campaign-manager')).toBeVisible();

    // Opens on the first script by name: it and what it links, nothing of the other evening.
    const dot = (id: string) => page.getByTestId(`graph-node-${id}`);
    await expect(dot('note:Evening 1')).toBeVisible();
    await expect(dot('note:Harbor')).toBeVisible();
    await expect(dot('note:Tavern')).toHaveCount(0);

    await page.getByTestId('manager-script-Evening 2').click();
    await expect(dot('note:Tavern')).toBeVisible();
    await expect(dot('note:Harbor')).toHaveCount(0);

    await page.getByTestId('manager-show-all').click();
    await expect(dot('note:Harbor')).toBeVisible();
    await expect(dot('note:Tavern')).toBeVisible();

    await dot('note:Harbor').click();
    await expect(page.getByTestId('note-source')).toHaveValue(/Gulls and rope/);
  });
});
