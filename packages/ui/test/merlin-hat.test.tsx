import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { MerlinHat } from '../src/index.js';

const theme = readFileSync(
  fileURLToPath(new URL('../src/styles/theme.css', import.meta.url)),
  'utf8',
);
const classesOf = (html: string) =>
  [...html.matchAll(/class="([^"]*)"/g)].flatMap((m) => m[1]!.split(/\s+/)).filter(Boolean);

describe("Merlin's hat (E20-US06)", () => {
  it('takes its size from props and is hidden from screen readers', () => {
    const html = renderToStaticMarkup(<MerlinHat size={96} />);
    expect(html).toMatch(/^<svg[^>]* width="96" height="96"/);
    expect(html).toContain('aria-hidden="true"');
  });

  it('has an idle motion, only when motion is allowed', () => {
    const animations = classesOf(renderToStaticMarkup(<MerlinHat />)).filter((c) =>
      c.includes('animate-'),
    );
    expect(animations, 'an idle motion').not.toHaveLength(0);
    for (const c of animations) {
      expect(c, 'animations run only under prefers-reduced-motion: no-preference').toMatch(
        /^motion-safe:animate-/,
      );
      expect(theme, `the keyframes behind ${c}`).toContain(`--${c.slice('motion-safe:'.length)}:`);
    }
  });

  it('is coloured only by Lamplight token utilities', () => {
    const html = renderToStaticMarkup(<MerlinHat />);
    expect(html).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(|fill="(?!none)|stroke="/i);
    for (const c of classesOf(html)) expect(c, 'no arbitrary value').not.toContain('[');
  });
});
