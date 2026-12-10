/*
 * Renders the app icon (packages/ui/brand/icon.svg) to apps/desktop/build/icon.png in Safari's engine.
 * electron-builder makes the macOS .icns and the Windows .ico from that PNG. Run it by hand when the icon
 * changes: `pnpm icons`. It needs `pnpm e2e:install`.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { webkit } from '@playwright/test';

const root = fileURLToPath(new URL('../../', import.meta.url));
const svg = readFileSync(join(root, 'packages/ui/brand/icon.svg'), 'utf8');

const browser = await webkit.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } });
  await page.setContent(
    `<body style="margin:0">${svg.replace('<svg ', '<svg width="1024" height="1024" ')}</body>`,
  );
  // Transparent around the rounded tile, as macOS expects.
  await page.screenshot({ path: join(root, 'apps/desktop/build/icon.png'), omitBackground: true });
} finally {
  await browser.close();
}
