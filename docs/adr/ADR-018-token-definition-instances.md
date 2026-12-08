# ADR-018: Token definition plus numbered instances

**Status:** Accepted

## Context

Several identical enemies must come from one definition. One record per token (the 1.0 future-extension model) would force N copies of the same data.

## Decision

A `TokenDefinition` holds shared data; a `TokenInstance` holds definition, number, map, grid position and hidden flag. Tokens are position-only; hit points and initiative belong to the Encounters module.

## Consequences

- 'Goblin 1 … Goblin 4' is one definition and four instances.
- Instances can be hidden from non-GM devices through `filter()`.
