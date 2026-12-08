# ADR-042: Dungeons from the map editor and the AI are declarative data

**Status:** Accepted

Complements ADR-032 (pack code and drawn maps). Decided with the GM on 2026-12-08.

## Context

Today a drawn map comes from **pack code**: JavaScript in the campaign folder, run in the server process with no sandbox (ADR-032's known limit). The map editor will let the GM draw a dungeon from scratch, and the AI's Dungeon node (ADR-041) will design one. If either produced pack code, InnBoard would run code written by a model, or by whoever shared a campaign.

## Decision

- **A dungeon drawn in the editor or designed by the AI is a declarative description** (rooms, corridors, doors, hidden rooms, walls) validated against a schema, saved in the campaign, and rendered by InnBoard itself. It is a map like the others: reveal, covers and the secret filter work the same way.
- **The editor and the AI share the one format.** The AI's output is a proposal the GM opens in the editor; later, the Room filler node adds details to rooms the GM drew, in the same format.
- **AI-written code never runs.** Pack code stays the path for hand-written drawings (our campaign), with ADR-032's limits.

## Consequences

- The map editor's dungeon format comes before The Dungeon Weaver release.
- The format is a contract: it is versioned and migrated like the database, since campaigns carry it.
