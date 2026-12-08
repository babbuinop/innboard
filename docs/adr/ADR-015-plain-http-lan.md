# ADR-015: Plain HTTP on the LAN

**Status:** Accepted

## Context

Version 1.0 asked for HTTPS with local certificates. iPad and iPhone Safari reject self-signed certificates unless a profile is installed and enabled, and then refuse the WebSocket upgrade.

## Decision

Serve plain HTTP on the LAN. Client code works in a non-secure context (no `crypto.randomUUID`, Service Worker, Wake Lock or clipboard). Validate `Host` and `Origin`. Planning mode listens on loopback only. HTTPS is an optional future for remote play.

## Consequences

- Nothing to install on players' devices.
- Traffic on the LAN is readable by others on that network; credentials are opaque, revocable and only valid for the current assignment.
