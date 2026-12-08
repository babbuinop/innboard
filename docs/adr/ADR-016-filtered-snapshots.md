# ADR-016: Per-viewer filtered snapshots; outbox deferred

**Status:** Accepted

## Context

Pushing deltas means filtering each delta per viewer, and a missed delta leaves a device silently wrong. The earlier engine sent each client a complete snapshot already filtered for its role, and only when that client's view changed.

## Decision

After every commit, compute each connected device's filtered view through the module `filter(state, viewer)` functions and send it if it changed. A connecting device always gets the full snapshot with its revision. Messages are idempotent. Domain events are kept for history, not as the delivery mechanism.

## Consequences

- Cannot drift; recovery after reconnect is free.
- Costs a few kilobytes per change on a LAN. Per-module deltas can be added after profiling.
- Replaces ADR-010 for v1.
