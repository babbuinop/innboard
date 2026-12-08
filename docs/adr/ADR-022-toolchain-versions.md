# ADR-022: Toolchain and pinned versions

**Status:** Accepted

## Context

ARCHITECTURE §4 asks for pinned versions updated through controlled upgrades. The foundation (release 0.1) had to choose concrete versions, and some of the newest releases do not work together yet.

## Decision

- **Every dependency is pinned to an exact version** in each `package.json` (no `^` or `~`); the lockfile is committed. A helper step strips ranges after `pnpm add`, because pnpm 11 still writes `^` by default.
- **TypeScript 6.0.x, not 7.** `typescript-eslint` supports TypeScript below 6.1, so 7 would leave the project without type-aware linting. Revisit when `typescript-eslint` supports 7.
- **pnpm 11.29** through corepack (`packageManager` in the root `package.json`). The corepack shipped with Node 22.20 (0.34) cannot unpack pnpm 12. The workspace uses `allowBuilds` to let only esbuild run an install script.
- **Node 22** (`engines >= 22.12`, `.nvmrc`). Electron 45 bundles its own Node; both load the same `better-sqlite3` binary (ADR-004).
- **Internal packages are TypeScript sources** (`exports` points at `src/index.ts`), consumed directly by Vitest and Vite, and bundled by `tsup` into the server and the Electron main process. There is no per-package build step.
- **Native and heavy runtime dependencies stay external to bundles** (`better-sqlite3`, `fastify`, `@fastify/static`, `pino`, `socket.io`, and `i18next` in the desktop app); everything else is bundled.
- **Electron does not download its binary on install.** `pnpm --filter @innboard/desktop run download-electron` fetches it, and `pnpm dev` does it on first run. The script is deliberately not named `setup`, because `pnpm setup` is a built-in command that edits the shell profile.
- **Tests:** Vitest 5; layer boundaries are lint rules (`eslint.config.mjs`), each proven to fire.

## Consequences

- Upgrades are deliberate: bump one tool, run `pnpm exec turbo run build typecheck lint test --force`, and run the Electron smoke test.
- A new package that imports another must declare it; pnpm's strict resolution and the typecheck catch a missing declaration.
- Tailwind 4 requires Safari 16.4 or later; `table-web` builds with the target `safari16.4`. The check on the real iPad and iPhone is still open.
