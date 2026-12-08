# ADR-001: Electron desktop runtime

**Status:** Accepted

## Context

InnBoard is used by a game master on a laptop, at home or at a venue, often without internet. It must own a local server, open windows, read and write files, and show a QR code, with one TypeScript codebase.

## Decision

Package the application with Electron. The main process owns the application lifecycle, the local backend and native file access. The renderer hosts the React GM interface with `contextIsolation: true`, `nodeIntegration: false` and a restricted preload API.

## Consequences

- One toolchain for desktop and web clients; native modules (the SQLite driver) must be rebuilt for Electron.
- Bundle size and memory use are higher than a native app. Accepted for the reuse.
- IPC payloads are validated; the renderer has no unrestricted Node access (ARCHITECTURE §9).
