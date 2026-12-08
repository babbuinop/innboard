# ADR-019: Table-first release order; the earlier engine frozen until parity

**Status:** Accepted

## Context

Version 1.0 of the plan built campaign, session and content management before maps (maps at 0.8). The GM's notes and NPCs already live in an Obsidian vault; what is missing is the table.

## Decision

Build vertical slices in this order: devices and realtime, maps, tokens and handouts, studio, our campaign on InnBoard (release 0.7), then encounters and content management. The earlier engine stays the live tool and the behavioural and test reference, receiving bug fixes only, until release 0.7.

## Consequences

- Amended by ADR-036: encounters moved to the 1.3 beta, after content management.

- A usable table tool arrives early.
- Content CRUD arrives later than in the original plan.
- Behaviour is ported test by test from the earlier engine.
