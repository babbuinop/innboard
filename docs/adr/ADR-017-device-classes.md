# ADR-017: Four device classes

**Status:** Accepted

## Context

Version 1.0 had PLAYER and DISPLAY. The table also needs a shared tablet that pans, zooms and drags visible tokens, and a GM console that can be opened from a second device.

## Decision

Four classes: `GM`, `INTERACTIVE`, `DISPLAY`, `PLAYER`. The GM assigns the class; the device only declares the view it wants and the server compares it with its session capabilities. A phone's PC comes from its session.

## Consequences

- A phone asking for the GM view gets `403`.
- The same shell serves all non-GM classes (ADR-020).
