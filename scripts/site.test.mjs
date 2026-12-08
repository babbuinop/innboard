// The landing page (ADR-040): it names the installers the build really makes, and offers the visitor's own.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { createContext, runInContext } from 'node:vm';
import { repoRoot } from './lib/quiet.mjs';

const read = (path) => readFileSync(join(repoRoot, path), 'utf8');
const html = read('site/index.html');
// electron-builder writes x64 as x86_64 in an AppImage's name.
const INSTALLERS = [
  'InnBoard-arm64.dmg',
  'InnBoard-x64.dmg',
  'InnBoard-x64.exe',
  'InnBoard-x86_64.AppImage',
];
const LATEST = 'https://github.com/babbuinop/innboard/releases/latest/download/';

test('the list links every installer at the latest release', () => {
  assert.match(
    read('apps/desktop/electron-builder.yml'),
    /^artifactName: InnBoard-\$\{arch\}\.\$\{ext\}\r?$/m,
  );
  const links = [...html.matchAll(/href="(https:[^"]*\/releases\/[^"]*)"/g)].map(
    ([, href]) => href,
  );
  assert.deepEqual(
    links,
    INSTALLERS.map((file) => LATEST + file),
  );
});

test('it loads nothing from elsewhere, and every picture is there', () => {
  assert.doesNotMatch(html, /src="(https?:)?\/\/|<link |@import|url\(/);
  for (const [, src] of html.matchAll(/src="([^"]+)"/g))
    assert.ok(existsSync(join(repoRoot, 'site', src)), `missing ${src}`);
});

test("the button offers the visitor's own system, and none to a phone or tablet", () => {
  const button = {};
  const context = createContext({
    navigator: { userAgent: 'Windows', maxTouchPoints: 0 },
    document: { getElementById: () => button },
  });
  runInContext(/<script>([\s\S]*)<\/script>/.exec(html)[1], context);
  assert.equal(button.href ?? '', LATEST + 'InnBoard-x64.exe');
  const file = (agent, touch = 0) => context.pick(agent, touch)?.file ?? null;
  assert.equal(file('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'), 'InnBoard-arm64.dmg');
  assert.equal(file('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'InnBoard-x64.exe');
  assert.equal(file('Mozilla/5.0 (X11; Linux x86_64)'), 'InnBoard-x86_64.AppImage');
  assert.equal(file('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5), null, 'an iPad');
  assert.equal(file('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5), null);
  assert.equal(file('Mozilla/5.0 (Linux; Android 15; Pixel 9)', 5), null);
});
