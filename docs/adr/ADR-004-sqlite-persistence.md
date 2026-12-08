# ADR-004: SQLite local persistence

**Status:** Accepted

## Context

Campaign data must survive restarts, be easy to back up, and need no database server.

## Decision

Use SQLite through Drizzle ORM with explicit migrations, foreign keys and WAL mode. Binary assets are stored on disk with metadata and a content hash in the database.

## Consequences

- A backup is the database file plus the asset folder, taken as one unit.
- Concurrency of the desktop and LAN activity on one file must be validated (ARCHITECTURE §29).
- A hosted future can swap in PostgreSQL behind repository interfaces.
- **Validated in the foundation (release 0.1):** `better-sqlite3` 13 ships Node-API prebuilds, so one installation loads in plain Node (ABI 127, used by tests and the standalone server) and in Electron 45 (ABI 150) with no rebuild and no `electron-rebuild` step. The Electron smoke test opens the real database. The alternatives that were tried and not needed: `libsql` (also Node-API) and Node's built-in `node:sqlite` (no stable Drizzle driver in the 0.45 line).
