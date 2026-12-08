# ADR-003: Modular monolith backend

**Status:** Accepted

## Context

The backend has many areas (campaigns, sessions, maps, tokens, devices) but one user, one machine and one process.

## Decision

Implement a modular monolith: clearly separated modules with their own use cases and repository interfaces, in one process. Modules talk through application services or domain events, never through each other's persistence.

## Consequences

- No operational overhead of services.
- Boundaries are enforced with lint rules and TypeScript project references so a module can be extracted later (ARCHITECTURE §7, §8).
