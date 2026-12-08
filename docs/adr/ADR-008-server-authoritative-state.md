# ADR-008: Server-authoritative persistent state

**Status:** Accepted

## Context

Several devices act on one table. Clients can be stale, slow or malicious.

## Decision

The backend is the only source of truth. Clients may render optimistically but every persistent change is validated and committed by the server, which returns the committed revision. Conflicts are last write wins in arrival order.

## Consequences

- Clients reconcile with the authoritative snapshot (ADR-016).
- Authorization is always checked on the server.
