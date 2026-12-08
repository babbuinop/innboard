# ADR-009: Separate desktop and browser security contexts

**Status:** Accepted

## Context

The GM's computer has full privileges; LAN devices are not trusted just because they are on the network.

## Decision

Keep the privileged desktop context (Electron main and GM renderer) apart from browser devices. Browser devices hold opaque, revocable credentials and a class assigned by the GM (ADR-017). The GM console can also be opened on the LAN with a key generated at every start.

## Consequences

- A browser can never obtain GM permissions by changing a request.
- The GM key and join tokens are secrets (ARCHITECTURE §14).
