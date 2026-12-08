# ADR-021: Tailwind CSS and shadcn/ui for the interface

**Status:** Accepted

## Context

The design system (`DESIGN_SYSTEM.md`) defined semantic tokens and a component set but named no implementation, while `TDD.md` §2.1 already chose Tailwind CSS and shadcn/ui. The two documents must describe one approach. The same interface code serves the Electron GM app and `table-web`, which runs in Safari on iPad and iPhone over plain HTTP, offline, with English and Italian.

## Decision

- **Tailwind CSS** for styling, driven by semantic design tokens held as CSS variables in `packages/ui` (single source of truth; dark theme default, light theme as a future `[data-theme="light"]` block).
- **shadcn/ui** for components. They are not a dependency: the CLI copies them into `packages/ui`, where they become InnBoard code, built on Radix UI primitives. Lucide is the icon set and Inter is self-hosted.
- The design system's `accent` (gold) maps to shadcn's `--primary`; shadcn's `--accent` is the subtle highlight (`accent-subtle`). The full mapping is in `DESIGN_SYSTEM.md` §16.3.
- Design tokens win over shadcn defaults. Components use semantic utilities only: no hex values or arbitrary values in class names, no `dark:` variants.
- Tailwind's default type scale and 4px spacing already equal the design tokens, so they are not overridden. Radius and shadow scales are.
- The map canvas, tokens and map tools are PixiJS (`map-engine`), not shadcn. PixiJS reads token values from CSS at runtime so the palette is never duplicated.
- Tailwind **4** needs Safari 16.4 or later. The foundation phase confirms the table's real iPad and iPhone meet that; if not, Tailwind 3.4 is used with the same variable names.

## Consequences

- Components are owned code: no upstream breakage, but upgrades are manual (`shadcn diff`) and local changes are recorded in the file header.
- shadcn components contain English strings (for example the screen-reader "Close" in dialogs and sheets). They must be replaced by i18n keys when added, and a check guards `packages/ui` against string literals (LOCALIZATION §25).
- Radix tooltips depend on hover or focus, so touch views (`table-web`) must not rely on them to explain a control; icon-only controls need an `aria-label` and, where meaning is not obvious, visible text.
- Table views use a `touch` size of at least 44 px.
- Everything works offline: Tailwind is compiled at build time, icons are imported individually, fonts are bundled.
