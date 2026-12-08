# ADR-020: Safari as reference browser; one table-web shell

**Status:** Accepted

## Context

The table uses a Mac, an iPad and iPhones. Version 1.0 proposed separate `player-web` and `display-web` applications.

## Decision

Safari on macOS, iPadOS and iOS is the reference browser: touch targets of at least 44 px, nothing hover-only, no CDN or external fonts. One `table-web` application with one shell serves the join, interactive, display and player views.

## Consequences

- One build pipeline and one realtime client.
- Playwright runs WebKit projects; a real iPad and iPhone check precedes each release.
