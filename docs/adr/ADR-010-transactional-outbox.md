# ADR-010: Transactional outbox for critical events

**Status:** Deferred (see ADR-016)

## Context

Version 1.0 of the architecture proposed persisting an outbox row in the same transaction as each mutation and having a dispatcher broadcast it, to survive a crash between commit and broadcast.

## Decision

Do not build the outbox for v1. The application is one process over one SQLite database, and every device receives a complete filtered snapshot when it reconnects, which repairs any lost message.

## Consequences

- Simpler dispatch path.
- Revisit if cloud sync or remote players need ordered, replayable delivery. Events then carry ID, type, aggregate, revision, timestamp, actor and payload, and clients tolerate duplicates.
