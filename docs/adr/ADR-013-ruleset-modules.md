# ADR-013: Generic core with optional ruleset modules

**Status:** Accepted

## Context

InnBoard should serve different tabletop systems.

## Decision

Keep the core system-agnostic. A ruleset module may provide character schemas, attributes, skills, validation and sheet rendering through an explicit extension interface, and must not redefine campaign, session, map or handout behaviour.

## Consequences

- No universal rules engine until a supported system needs one.
