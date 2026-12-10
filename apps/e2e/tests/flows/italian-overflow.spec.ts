import type { Browser, Page } from '@playwright/test';
import { pngBytes } from '@innboard/test-utils';
import { expect, test as base, type TableServer } from '../fixtures.js';

/*
 * No text is clipped or overflows its box in Italian (release 0.10), on the phone, the tablet, the TV and the
 * console, each at the size it has at the table. The names made here are short on purpose: what does not fit is the
 * interface's own text.
 */

// A worker option of its own gives this file its own server, so no other spec's long names are on its screens.
const test = base.extend<object, { ownServer: void }>({
  ownServer: [
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => use(),
    { scope: 'worker', auto: true },
  ],
});

const MAP = pngBytes(420, 280, () => [10, 90, 200]);

const idOf = (reply: { json: { data?: unknown } | null }) =>
  (reply.json!.data as { id: string }).id;

/** Every piece of text on the page that does not fit, named. Text a scroll can reach is not clipped. */
const clipped = (page: Page) =>
  page.evaluate(() => {
    const found: string[] = [];
    const report = (element: Element, text: string, why: string) => {
      const id = element.closest('[data-testid]')?.getAttribute('data-testid');
      found.push(`<${element.tagName.toLowerCase()}> in ${id ?? 'the page'}: "${text}" ${why}`);
    };
    /** Not drawn, or drawn only for a screen reader. A label squeezed to nothing is neither. */
    const unseen = (element: Element) =>
      !element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ||
      element.closest('.sr-only') !== null;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent!.trim();
      const owner = node.parentElement!;
      if (!text || owner.closest('svg, option, script, style') || unseen(owner)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        // Until a scroller is passed that can reach what sticks out.
        let [checkX, checkY] = [true, true];
        for (let at: Element | null = owner; at && at !== document.body; at = at.parentElement) {
          const style = getComputedStyle(at);
          const box = at.getBoundingClientRect();
          const mustContain =
            at.matches('button, a, [role=tab], label') ||
            (at === owner && style.display !== 'inline');
          const outX = rect.left < box.left - 1 || rect.right > box.right + 1;
          // A line box tighter than its glyphs sticks out a little: big headings have a line height of one.
          const slack = Math.max(3, parseFloat(getComputedStyle(owner).fontSize) * 0.15);
          const outY = rect.top < box.top - slack || rect.bottom > box.bottom + slack;
          if (checkX && outX && (mustContain || /hidden|clip/.test(style.overflowX)))
            report(at, text, 'is cut at the side');
          if (checkY && outY && (mustContain || /hidden|clip/.test(style.overflowY)))
            report(at, text, 'is cut at the top or bottom');
          // A vertical scroller computes `overflow-x: auto` too, but nobody is meant to scroll it sideways.
          if (checkX && outX && at.matches('.overflow-y-auto'))
            report(at, text, 'is cut at the side');
          if (/auto|scroll/.test(style.overflowX)) checkX = false;
          if (/auto|scroll/.test(style.overflowY)) checkY = false;
        }
        if (checkX && (rect.left < -1 || rect.right > innerWidth + 1))
          report(owner, text, 'is off the screen');
      }
    }
    // A placeholder and the chosen option of a select do not scroll, and no range measures them.
    const pen = document.createElement('canvas').getContext('2d')!;
    for (const field of document.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
      'input[placeholder], select',
    )) {
      if (unseen(field)) continue;
      const text =
        field instanceof HTMLSelectElement
          ? (field.selectedOptions[0]?.text ?? '')
          : field.value === ''
            ? field.placeholder
            : '';
      const style = getComputedStyle(field);
      pen.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const room =
        field.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      if (pen.measureText(text).width > room + 1) report(field, text, 'does not fit the field');
    }
    return [...new Set(found)];
  });

/** Soft, so one run names everything that does not fit. */
async function fits(page: Page, where: string) {
  await page.waitForTimeout(500); // sheets and cards slide in
  expect.soft(await clipped(page), where).toEqual([]);
}

async function italian(browser: Browser, width: number, height: number, touch: boolean) {
  const context = await browser.newContext({
    viewport: { width, height },
    hasTouch: touch,
    locale: 'it-IT',
  });
  return context.newPage();
}

async function join(page: Page, table: TableServer, deviceClass: string) {
  await page.goto(`${table.lanUrl}/join`);
  const id = page.getByTestId('device-id');
  await expect(id).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
  await fits(page, `${deviceClass}: waiting for the GM`);
  const code = (await id.textContent())!;
  await table.assign(code, deviceClass);
  return (await table.devices()).find((device) => device.shortId === code)!.id;
}

test('no text is clipped in Italian on any surface', async ({ browser, table }, testInfo) => {
  test.skip(testInfo.project.name !== 'iPhone (WebKit)', 'It sets its own sizes: once is enough.');
  test.skip(table.lanUrl === null, table.noLanReason ?? 'No LAN address.');
  test.setTimeout(180_000);
  const make = async (path: string, json: unknown) =>
    idOf(await table.api('POST', `${table.scope}/${path}`, { json }));

  const dungeon = await make('dungeons', { name: 'Torre' });
  const query = new URLSearchParams({ name: 'Cripta', caption: 'La cripta', dungeonId: dungeon });
  const map = idOf(await table.api('POST', `${table.scope}/maps?${query}`, { bytes: MAP }));
  await make(`maps/${map}/areas`, { name: 'Sala', column: 3, row: 2, width: 3, height: 2 });
  const ada = await make('characters', { name: 'Ada' });
  const letter = await make('handouts', {
    title: 'Lettera',
    document: { heading: 'Al molo', sections: [] },
  });
  await table.api('PUT', `${table.scope}/handouts/${letter}/grants/${ada}`);
  const note = await table.api('POST', `${table.scope}/notes`, {
    json: { name: 'Serata', kind: 'session-script', language: 'it' },
  });
  expect(note.status).toBe(201);
  expect((await table.api('POST', `${table.scope}/backups`)).status).toBeLessThan(300);

  // The first map goes on the table by itself.
  await table.api('PUT', `${table.scope}/table/map`, { json: { mapId: null } });

  const phone = await italian(browser, 393, 659, true);
  const tablet = await italian(browser, 1180, 820, true);
  const tv = await italian(browser, 1920, 1080, false);
  await join(phone, table, 'PLAYER');
  await join(tablet, table, 'INTERACTIVE');
  const tvId = await join(tv, table, 'DISPLAY');
  const screens = [
    ['tablet', tablet],
    ['TV', tv],
  ] as const;
  for (const [surface, page] of screens) {
    await expect(page.getByTestId('idle-waiting')).toBeVisible();
    await fits(page, `${surface}: idle`);
  }
  await expect(phone.getByTestId('character-picker')).toBeVisible();
  await fits(phone, 'phone: choosing a character');
  await phone.getByTestId('character-picker').getByRole('button').first().click();
  await expect(phone.getByTestId('phone-header')).toContainText('Ada');
  await fits(phone, 'phone: Character tab, no handouts');

  const pc = (
    (await table.api('GET', `${table.scope}/token-definitions`)).json!.data as {
      definitions: Array<{ id: string; characterId: string | null }>;
    }
  ).definitions.find((definition) => definition.characterId === ada)!;
  await make(`maps/${map}/tokens`, { definitionId: pc.id, column: 1, row: 1, hidden: false });
  await table.api('PUT', `${table.scope}/table/map`, { json: { mapId: map } });
  for (const [surface, page] of screens) {
    await expect(page.getByTestId('map-host')).toHaveAttribute('data-map-state', 'ready');
    await fits(page, `${surface}: the map`);
  }
  await phone.getByRole('tab').nth(1).click();
  await expect(phone.getByTestId('map-host')).toHaveAttribute('data-map-state', 'ready');
  await fits(phone, 'phone: Map tab');

  await table.api('POST', `${table.scope}/handouts/${letter}/publish`);
  await expect(phone.getByTestId('handout-banner')).toBeVisible();
  await fits(phone, 'phone: a new handout');
  await phone.getByTestId('handout-banner').getByRole('button').last().click();
  await expect(phone.getByTestId('handout-reading')).toBeVisible();
  await fits(phone, 'phone: reading a handout');
  await phone.getByTestId('handout-close').click();
  await phone.getByTestId('phone-header').click();
  await expect(phone.getByTestId('character-menu')).toBeVisible();
  await fits(phone, 'phone: the character menu');
  await phone.getByTestId('character-menu').getByRole('button').first().click();
  await expect(phone.getByTestId('character-confirm')).toBeVisible();
  await fits(phone, 'phone: changing character');

  for (const screen of ['interactive', tvId])
    await table.api('PUT', `${table.scope}/table/screens/${screen}/handout`, {
      json: { handoutId: letter },
    });
  for (const [surface, page] of screens) {
    await expect(page.getByTestId('shown-handout')).toBeVisible();
    await fits(page, `${surface}: a handout`);
  }

  const gm = await italian(browser, 1280, 820, false);
  await gm.goto(`${table.planningUrl}/gm/`);
  const consoleFits = async (where: string) => {
    for (const [width, height] of [
      [1280, 820], // the desktop window as it opens
      [900, 600], // and as small as it goes
    ] as const) {
      await gm.setViewportSize({ width, height });
      await fits(gm, `console ${width}×${height}: ${where}`);
    }
    await gm.setViewportSize({ width: 1280, height: 820 });
  };
  const go = async (page: string) => {
    await gm.getByTestId(`nav-${page}`).click();
    await expect(gm.getByTestId(`nav-${page}`)).toHaveAttribute('aria-current', 'page');
  };

  await expect(gm.getByTestId('session-back')).toBeVisible();
  await gm.getByTestId('nav-menu').click();
  await consoleFits('the menu');
  await gm.getByTestId('nav-menu').click();
  for (const page of [
    'library',
    'manager',
    'campaign',
    'maps',
    'charactersTokens',
    'handouts',
    'notes',
    'sessions',
    'settings',
  ]) {
    await go(page);
    await consoleFits(page);
  }
  await go('maps');
  await gm.getByRole('button', { name: 'Cripta' }).first().click();
  await consoleFits('the map editor');
  await go('charactersTokens');
  await gm.getByRole('button', { name: 'Ada' }).first().click();
  await consoleFits('a character');
  await gm.keyboard.press('Escape'); // the sheet is over the rail
  await go('handouts');
  await gm.getByTestId('handout-card').getByRole('button').first().click();
  await consoleFits('a handout');
  await go('notes');
  // The tree starts collapsed: open every folder, as the longest case for the layout.
  for (const folder of await gm.locator('[data-testid^="notes-tree-folder-"]').all())
    await folder.click();
  await gm.getByRole('button', { name: 'Serata' }).first().click();
  await consoleFits('a note');
  await go('sessions');
  await gm.getByTestId('session-1').click();
  await consoleFits('a session');

  await gm.getByTestId('session-back').click();
  await consoleFits('Session mode');
  for (const pane of ['table', 'tokens', 'handouts', 'devices', 'script', 'note', 'sessionNotes']) {
    const dock = gm.getByTestId(`dock-${pane}`);
    if ((await dock.getAttribute('aria-pressed')) !== 'true') await dock.click();
    await consoleFits(`Session mode, ${pane}`);
    await dock.click();
  }

  await table.stopSession();
  for (const [surface, page] of screens) {
    await expect(page.getByTestId('closing-card')).toBeVisible();
    await fits(page, `${surface}: closing`);
  }
  await fits(phone, 'phone: closing');
});
