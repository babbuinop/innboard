import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { Button, cn } from '../src/index.js';

const root = fileURLToPath(new URL('../src', import.meta.url));
const read = (...parts: string[]) => readFileSync(join(root, ...parts), 'utf8');
const tokens = read('styles', 'tokens.css');
const theme = read('styles', 'theme.css');
const designSystem = readFileSync(join(root, '../../../docs/DESIGN_SYSTEM.md'), 'utf8');

function darkVariables(css: string): Record<string, string> {
  const block = /:root\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
  return Object.fromEntries(
    [...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]),
  );
}

describe('tokens match the design system (DESIGN_SYSTEM §3.1 ↔ §16.3)', () => {
  const mapping: Record<string, string> = {
    background: 'background',
    'surface-1': 'card',
    'surface-2': 'secondary',
    'surface-3': 'popover',
    border: 'border',
    'text-primary': 'foreground',
    'text-secondary': 'foreground-secondary',
    'text-muted': 'muted-foreground',
    accent: 'primary',
    'accent-hover': 'primary-hover',
    'accent-subtle': 'accent',
    success: 'success',
    warning: 'warning',
    danger: 'destructive',
    info: 'info',
  };

  it('every dark-theme token of §3.1 has the same value in tokens.css', () => {
    const variables = darkVariables(tokens);
    const section = designSystem.split('## 3.1 Dark theme')[1]!.split('## 3.2')[0]!;
    for (const [designToken, variable] of Object.entries(mapping)) {
      const row = new RegExp('\\|\\s*`' + designToken + '`\\s*\\|\\s*`(#[0-9A-Fa-f]{6})`').exec(
        section,
      );
      expect(row, `DESIGN_SYSTEM §3.1 row for ${designToken}`).not.toBeNull();
      expect(variables[variable]?.toLowerCase(), `--${variable} for ${designToken}`).toBe(
        row![1]!.toLowerCase(),
      );
    }
  });

  it('every colour utility in the Tailwind theme points at a variable that exists', () => {
    const variables = darkVariables(tokens);
    const references = [...theme.matchAll(/--color-[\w-]+:\s*var\(--([\w-]+)\)/g)].map(
      (m) => m[1]!,
    );
    expect(references.length).toBeGreaterThan(15);
    for (const name of references) expect(variables, `--${name}`).toHaveProperty(name);
  });
});

describe('components follow the rules of DESIGN_SYSTEM §16.6', () => {
  // A utility with a bracketed value, such as `bg-[#c6a66b]` or `w-[13px]`. Arbitrary *variants* like `[&_svg]:` are fine.
  const ARBITRARY_VALUE =
    /\b(?:bg|text|border|ring|outline|fill|stroke|p[xytblr]?|m[xytblr]?|w|h|size|min-w|min-h|max-w|max-h|gap|top|left|right|bottom|rounded|shadow)-\[/;
  const dir = join(root, 'components');
  const files = readdirSync(dir).filter((f) => f.endsWith('.tsx'));
  const source = (file: string) => readFileSync(join(dir, file), 'utf8');

  it('uses no raw colours, arbitrary values or dark: variants', () => {
    for (const file of files) {
      const text = source(file);
      expect(text, `${file}: raw colour`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(text, `${file}: arbitrary value`).not.toMatch(ARBITRARY_VALUE);
      expect(text, `${file}: dark variant`).not.toMatch(/\bdark:/);
    }
  });

  it('has no hardcoded user-facing strings (LOCALIZATION §25)', () => {
    for (const file of files) {
      const text = source(file);
      expect(text, `${file}: literal label`).not.toMatch(
        /\b(aria-label|aria-description|title|placeholder|alt)="[^"]+"/,
      );
      expect(text, `${file}: literal JSX text`).not.toMatch(/>\s*[A-Za-z][A-Za-z ,.!?']{2,}\s*</);
    }
  });
});

describe('Button', () => {
  it('renders the primary variant by default and is a non-submitting button', () => {
    const html = renderToStaticMarkup(<Button>x</Button>);
    expect(html).toContain('bg-primary');
    expect(html).toContain('type="button"');
  });

  it('offers a touch size of at least 44 px', () => {
    const html = renderToStaticMarkup(<Button size="touch">x</Button>);
    expect(html).toContain('min-h-11');
    expect(html).toContain('min-w-11');
  });

  it('lets a later class override an earlier one', () => {
    expect(cn('px-2', 'px-4')).toBe('px-4');
  });

  it('can render as another element with asChild', () => {
    const html = renderToStaticMarkup(
      <Button asChild>
        <a href="/join">x</a>
      </Button>,
    );
    expect(html.startsWith('<a ')).toBe(true);
    expect(html).not.toContain('type="button"');
  });
});

describe('QrCode', () => {
  it('draws the server path inside a viewBox with a four-module quiet zone, as SVG elements', async () => {
    const { QrCode } = await import('../src/index.js');
    const html = renderToStaticMarkup(
      <QrCode size={29} path="M0 0h3v1h-3z" label="QR code: Join page" />,
    );
    expect(html).toContain('viewBox="-4 -4 37 37"');
    expect(html).toContain('d="M0 0h3v1h-3z"');
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="QR code: Join page"');
    expect(html).toContain('fill-qr-background');
    expect(html).toContain('fill-qr-foreground');
  });

  it('keeps dark-on-light in every theme: its colours are not theme tokens', () => {
    expect(tokens).toMatch(/--qr-background:\s*#ffffff/);
    expect(tokens).toMatch(/--qr-foreground:\s*#000000/);
    expect(tokens.split("[data-theme='light']")[1] ?? '').not.toContain('--qr-');
  });

  it('escapes hostile path data instead of injecting markup', async () => {
    const { QrCode } = await import('../src/index.js');
    const html = renderToStaticMarkup(
      <QrCode size={21} path={'"><script>alert(1)</script>'} label="x" />,
    );
    expect(html).not.toContain('<script>');
  });
});

describe('Badge and Card', () => {
  it('render their variants', async () => {
    const { Badge, Card } = await import('../src/index.js');
    expect(renderToStaticMarkup(<Badge variant="success">x</Badge>)).toContain('bg-success');
    expect(renderToStaticMarkup(<Card>x</Card>)).toContain('bg-card');
  });
});
