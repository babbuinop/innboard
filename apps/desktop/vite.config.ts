import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/** The production page may load only its own files. The dev server needs inline scripts, so it is exempt. */
function contentSecurityPolicy(): Plugin {
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; ');
  return {
    name: 'innboard:csp',
    apply: 'build',
    transformIndexHtml: (html) =>
      html.replace(
        '<meta charset="UTF-8" />',
        `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`,
      ),
  };
}

export default defineConfig({
  root: 'renderer',
  // The favicon (DESIGN_SYSTEM §6.1) is shared with table-web.
  publicDir: '../../../packages/ui/brand',
  // The GM console is served at /gm/ and only to the GM (ADR-024).
  base: '/gm/',
  plugins: [react(), tailwindcss(), contentSecurityPolicy()],
  build: {
    outDir: '../dist/gm',
    emptyOutDir: true,
    target: 'chrome140',
    // A font small enough to inline would become a data: URL, which font-src 'self' refuses.
    assetsInlineLimit: (file) => (/\.woff2?$/.test(file) ? false : undefined),
  },
  server: {
    port: 5173,
    strictPort: true,
    // The backend of `pnpm dev`: the planning listener, which treats the dev server's proxy as the GM's own computer.
    proxy: {
      // Not the string shorthand: it rewrites Host, which then no longer matches Origin and every write is a 403.
      '/api': { target: 'http://127.0.0.1:47820' },
      '/socket.io': { target: 'http://127.0.0.1:47820', ws: true },
    },
  },
});
