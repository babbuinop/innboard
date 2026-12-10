import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');
const [dark, lightAndMore] = css.split("\n[data-theme='light'] {");
const light = lightAndMore!.split('[data-surface')[0]!; // the surface overrides come after it

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};
const token = (block: string, name: string) =>
  new RegExp(`--${name}: (#[0-9a-f]{6})`).exec(block)![1]!;

describe('graph colours (DESIGN_SYSTEM §3.4)', () => {
  for (const [theme, block] of [
    ['dark', dark!],
    ['light', light],
  ] as const) {
    it(`each of the six reaches 3:1 on the ${theme} background (WCAG 1.4.11)`, () => {
      for (let i = 1; i <= 6; i++) {
        const ratio = contrast(token(block, `graph-${i}`), token(block, 'background'));
        expect(ratio, `--graph-${i} in ${theme}`).toBeGreaterThanOrEqual(3);
      }
    });
  }
});
