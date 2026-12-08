# ADR-007: PixiJS map rendering

**Status:** Accepted

## Context

Maps need smooth pan, zoom and token dragging on iPad Safari, including large images.

## Decision

Render maps with PixiJS in the `map-engine` package. The engine renders what the server sent for that viewer and emits structured commands; it never writes to storage and never holds layers the viewer may not see (ARCHITECTURE §12).

## Consequences

- GPU rendering and texture management for large maps.
- Image size limits for iOS Safari apply (about 16 megapixels).
- Rendering stays separated from map data.
