# ADR-024: Listener topology, URL layout and who counts as the GM

**Status:** Accepted

## Context

The planning mode must be reachable only from the GM's computer, while a session must also serve tablets, TVs and phones on the LAN (ARCHITECTURE §9.1). The GM console and the table views must never be confused: a phone must not be able to open the console, neither as a page nor through the API.

## Decision

- **Two listeners, one application.** The loopback listener exists from start. *Start session* opens a second `http.Server` on the primary LAN address and the session port (default 47821); both hand requests to the same Fastify handler, and the realtime gateway serves both. *End session* closes the LAN listener and disconnects the sockets that came through it.
- **Host rules.** The loopback listener answers only to `localhost` and `127.0.0.1`. The LAN listener answers only to an IP literal, never to a DNS name, which closes DNS-rebinding against the LAN address. `Origin` must match `Host` on state-changing requests and on the realtime handshake.
- **The GM is decided from the socket address.** A connection from loopback is the GM (the Electron window and a browser on the same computer); `Host` and `X-Forwarded-For` are never consulted. Anyone else needs the GM key, exchanged for a `pr_gm` session cookie that lives in server memory, ends after 12 hours without a change made through it (release 0.10), and does not survive a restart.
- **URL layout.** `table-web` is served at `/` (with `/join`, `/interactive`, `/display`, `/player`); the GM console is served only at `/gm/` and only to the GM.
- **The declared view is compared with the capabilities** of the session (`X-View`, and the `view` of the realtime handshake): a phone that declares `gm` is refused with `403`.

## Consequences

- The Electron renderer is built with base `/gm/`, and the window loads `<server url>/gm/`.
- A console opened over the LAN with the key loses access when the server restarts (the GM key is regenerated), as designed.
- The GM key travels in a URL in `/gm?key=…`; the server redirects without it and the logger drops query strings.
- The two ports are separate on purpose: the planning port may be ephemeral, the session port must be stable because QR codes and bookmarks name it.
