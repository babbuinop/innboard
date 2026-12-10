// The landing page (ADR-040, E20-US03): it names the installers the build really makes, offers the visitor's own,
// speaks English and Italian, and its carousel follows the autoplay rules.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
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
const REPOSITORY = 'https://github.com/babbuinop/innboard';
const LATEST = REPOSITORY + '/releases/latest/download/';
const SURFACES = ['console', 'tablet', 'tv', 'phone'];
const BUDGET = 250 * 1024;

// The page's script without a document: its texts and pure functions only.
const app = createContext({});
runInContext(/<script id="app">([\s\S]*?)<\/script>/.exec(html)[1] + ';this.TEXT = TEXT;', app);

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

test('it loads nothing from elsewhere, and every file it names is there', () => {
  for (const [url] of html.matchAll(/(https?:)?\/\/[^\s"'<>)]+/g))
    assert.ok(url.startsWith(REPOSITORY), `an outside address: ${url}`);
  assert.doesNotMatch(html, /@import/);
  const local = [...html.matchAll(/(?:src|srcset|href)="([^"#:]+)"|url\('([^']+)'\)/g)].map(
    ([, attribute, font]) => attribute ?? font,
  );
  assert.ok(local.length > 10);
  for (const path of local) assert.ok(existsSync(join(repoRoot, 'site', path)), `missing ${path}`);
});

test('the icon is the app icon', () => {
  for (const name of ['icon.svg', 'favicon.svg'])
    assert.equal(
      read('site/' + name),
      read('packages/ui/brand/' + name),
      name + ' differs from the brand',
    );
});

test('the eight screenshots are there, in the page, and within the budget', () => {
  for (const surface of SURFACES)
    for (const theme of ['dark', 'light']) {
      const name = `screenshots/${surface}-${theme}.jpg`;
      assert.ok(html.includes('"' + name + '"'), 'the page does not show ' + name);
      const size = statSync(join(repoRoot, 'site', name)).size;
      assert.ok(
        size <= BUDGET,
        `${name} is ${Math.round(size / 1024)} KB, over ${BUDGET / 1024} KB`,
      );
    }
});

test('without JavaScript the screenshots stack and the controls stay hidden', () => {
  // The carousel's layout and its controls exist only under the class the first script sets.
  assert.match(html, /<head>[\s\S]*document\.documentElement\.className = 'js'[\s\S]*<\/head>/);
  const css = /<style>([\s\S]*)<\/style>/.exec(html)[1];
  const rules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)];
  for (const property of ['scroll-snap-type', 'aspect-ratio', 'flex: 0 0 100%'])
    for (const [, selector, body] of rules)
      if (body.includes(property))
        assert.match(selector.trim(), /^\.js /, `${property} outside .js: ${selector.trim()}`);
  assert.match(css, /\n\s*\.controls \{\s*display: none;/);
  // The hero button still leads to the downloads.
  assert.match(html, /id="download" href="#downloads"/);
});

test('English and Italian have the same keys, and the page names only keys that exist', () => {
  const { en, it } = app.TEXT;
  assert.deepEqual(Object.keys(it).sort(), Object.keys(en).sort());
  for (const [key, value] of Object.entries(en))
    if (!['note.win', 'note.linux'].includes(key)) assert.ok(value && it[key], key + ' is empty');
  for (const [, key] of html.matchAll(/data-t(?:-label|-alt|-content)?="([^"]+)"/g))
    assert.ok(key in en, 'no text for ' + key);
});

test('without JavaScript the page reads the same English as the script', () => {
  const plain = (text) =>
    text
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, '&');
  let checked = 0;
  for (const [, key, text] of html.matchAll(/data-t="([^"]+)"[^>]*>([^<]*)</g)) {
    assert.equal(plain(text.replace(/\s+/g, ' ').trim()), app.TEXT.en[key], key);
    checked++;
  }
  assert.ok(checked > 40);
});

test('the language starts from the browser, and a remembered one wins', () => {
  assert.equal(app.startLanguage(null, 'it-IT'), 'it');
  assert.equal(app.startLanguage(null, 'it'), 'it');
  assert.equal(app.startLanguage(null, 'en-GB'), 'en');
  assert.equal(app.startLanguage(null, 'fr'), 'en');
  assert.equal(app.startLanguage(null, undefined), 'en');
  assert.equal(app.startLanguage('en', 'it-IT'), 'en');
  assert.equal(app.startLanguage('de', 'it-IT'), 'it');
});

test("the button offers the visitor's own system, and none to a phone or tablet", () => {
  const file = (agent, touch = 0) => app.pick(agent, touch)?.file ?? null;
  assert.equal(file('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'), 'InnBoard-arm64.dmg');
  assert.equal(file('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'InnBoard-x64.exe');
  assert.equal(file('Mozilla/5.0 (X11; Linux x86_64)'), 'InnBoard-x86_64.AppImage');
  assert.equal(file('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5), null, 'an iPad');
  assert.equal(file('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5), null);
  assert.equal(file('Mozilla/5.0 (Linux; Android 15; Pixel 9)', 5), null);
  for (const system of ['mac', 'win', 'linux']) assert.ok(app.TEXT.en['download.' + system]);
});

// A clock the test turns by hand.
function fakeTimers() {
  const live = new Map();
  let next = 1;
  return {
    set: (fn, ms) => (live.set(next, { fn, ms }), next++),
    clear: (id) => live.delete(id),
    live,
    fire: () => [...live.values()].forEach(({ fn }) => fn()),
  };
}

test('the slideshow plays every few seconds and stops for good on an interaction', () => {
  const timers = fakeTimers();
  let ticks = 0;
  const clock = app.autoplay(() => ticks++, false, timers, 6000);
  assert.equal(clock.running, true);
  assert.equal([...timers.live.values()][0].ms, 6000);
  timers.fire();
  timers.fire();
  assert.equal(ticks, 2);
  clock.stop();
  assert.equal(clock.running, false);
  // Pointing at it and leaving afterwards does not bring it back.
  clock.hold('pointer');
  clock.release('pointer');
  clock.hold('focus');
  clock.release('focus');
  assert.equal(clock.running, false);
  assert.equal(timers.live.size, 0);
  clock.play();
  assert.equal(clock.running, true, 'the play button restarts it');
});

test('the slideshow pauses while the pointer is over it or focus is inside, then goes on', () => {
  const timers = fakeTimers();
  const clock = app.autoplay(() => {}, false, timers, 6000);
  clock.hold('pointer');
  assert.equal(clock.running, false);
  clock.hold('focus');
  clock.release('pointer');
  assert.equal(clock.running, false, 'focus still holds it');
  clock.release('focus');
  assert.equal(clock.running, true);
  assert.equal(timers.live.size, 1, 'one clock, never two');
});

test('pressing play starts the slideshow at once, even with focus on the button', () => {
  const timers = fakeTimers();
  const clock = app.autoplay(() => {}, false, timers, 6000);
  clock.stop();
  clock.hold('focus');
  clock.play();
  assert.equal(clock.running, true);
});

test('the slideshow does not start under reduced motion', () => {
  const timers = fakeTimers();
  const clock = app.autoplay(() => {}, true, timers, 6000);
  assert.equal(clock.running, false);
  assert.equal(clock.playing, false);
  clock.hold('focus');
  clock.release('focus');
  assert.equal(timers.live.size, 0);
});
