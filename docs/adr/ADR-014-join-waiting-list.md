# ADR-014: Join waiting list instead of pairing codes

**Status:** Accepted

## Context

Version 1.0 specified a pairing code per device plus GM approval. The earlier engine already ran a simpler flow in real sessions: an unknown device opens `/join`, shows a short ID, appears in the GM console, and the GM says what it is.

## Decision

Use the waiting list (ARCHITECTURE §14.2). There are no pairing codes. The ID identifies the device, not the browser guess. QR codes exist only on the GM console: a single-use five-minute tablet code, one code per character, and a GM-key link. Assignments persist and Disconnect resets them.

## Consequences

- One tap per device for the GM; nothing to type on a TV.
- A TV cannot scan a QR code, so it always uses the list.
- The waiting list is capped and `/join` is rate limited.
