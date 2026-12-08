# ADR-002: React and TypeScript frontend

**Status:** Accepted

## Context

The GM interface and the browser views for tablets, TVs and phones are rich, stateful interfaces. They share types with the backend.

## Decision

Use React with TypeScript in strict mode, built with Vite. Business rules stay out of components; they live in the domain and application layers (ARCHITECTURE §6).

## Consequences

- Shared contracts (`packages/contracts`) give end-to-end types.
- Components stay presentational; tests for rules run without a DOM.
