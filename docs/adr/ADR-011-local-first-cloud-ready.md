# ADR-011: Local-first, cloud-ready architecture

**Status:** Accepted

## Context

The core use is offline at a table. A hosted version may come later.

## Decision

Core workflows must work without internet. Avoid decisions that would block a hosted deployment: configurable host, port and storage, repository interfaces, explicit user and device identities, no desktop globals in domain code. No cloud infrastructure in v1.

## Consequences

- Cloud is a later epic, not a dependency.
