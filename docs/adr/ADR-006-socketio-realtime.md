# ADR-006: Socket.IO realtime transport

**Status:** Accepted

## Context

Tablets, TVs and phones must see changes as they happen, reconnect after sleep or Wi-Fi loss, and send commands back.

## Decision

Use Socket.IO for realtime messages, with acknowledgements for commands. The handshake is authenticated with the device cookie; rooms are per device class. Handlers invoke the same application services as HTTP.

## Consequences

- Built-in reconnection and rooms.
- The earlier engine used Server-Sent Events for the push direction and a POST for commands; the filtered-snapshot behaviour proven there (ADR-016) is kept on top of Socket.IO.
- Client code must work in a non-secure context (ADR-015).
