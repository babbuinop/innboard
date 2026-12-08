# ADR-005: Fastify HTTP API

**Status:** Accepted

## Context

Commands, queries, uploads and downloads need a typed, validated HTTP interface that can also be served to LAN clients.

## Decision

Use Fastify with route schemas as the source of runtime validation and OpenAPI generation. Handlers call application services and contain no business rules.

## Consequences

- Input validation and documentation come from the same schema.
- The desktop and the LAN clients use the same application services; privileged desktop access is kept separate from browser authentication (API §35).
