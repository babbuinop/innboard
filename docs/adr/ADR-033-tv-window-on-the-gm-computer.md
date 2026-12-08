# ADR-033: A TV window opened by the console on the GM's own computer (release 0.7.1)

**Status:** Accepted (release 0.7.1)

## Context

In the 0.7 manual check the GM's TV turned out to be **a window on the GM's Mac, mirrored or AirPlayed to the TV**, not a separate device. Today that window is a browser tab: the GM copies the session address into Safari, opens `/join`, and assigns the new device **TV** from the console's Devices panel, every evening (friction log 2026-11-30, 16:57). The GM asked for a link that opens the TV already assigned.

The glossary already says that "a screen opened on the GM's own computer, such as a TV extending the console's display, is the GM's and needs no pairing", and the server already decides whether a request comes from the GM's own computer from the socket address alone (loopback, API §4). Join tokens are secrets: they go only to the GM snapshot and the QR codes the console draws, never into a URL a browser keeps in its history.

## Decision

- In Session mode the console has **Open TV window**. The desktop app (Electron main process) opens its own window on the session listener's loopback address, at the display view. The GM drags it to the TV or mirrors it.
- That window becomes a **display device without pairing**. The server assigns it the display class only when the request is on a loopback socket **and** the window asked for it explicitly through a GM-only action (the console asks the server for a single-use local code and the main process passes it to the window out of band, never in the URL). A browser tab on the same computer that merely opens `/join` still lands on the waiting list as today.
- It is an ordinary display device after that: it gets only the table's snapshot, can show its own handout, appears in Devices with a label (default "TV on this computer"), and **Disconnect** works on it as on any TV.
- Closing the window disconnects it; **Open TV window** while one is open brings it to the front instead of opening a second one.

Alternatives considered:

- **A Safari link with a token in the URL:** rejected, because the token stays in the browser's history and address bar, and a TV mirrors the screen.
- **Auto-assign any loopback device as a TV:** rejected, because every tab the GM opens on the Mac (including tests and the console's own pages) would become a TV.
- **Keep copy and paste:** rejected by the GM; it is the same cost every evening.

## Consequences

- A new HTTP route (GM only, loopback only) for the local code, and its redeem path; documented in `docs/API.md` and covered by a test that a LAN request and a non-GM request are refused.
- The secret-search test includes the TV window's snapshot.
- The idle TV screen shows the **generic** join QR (no token, API §17.7), so phones can join from the TV without any secret on it.
- A browser-only console (no Electron) keeps the manual way; the button is shown only in the desktop app.

## Settled points

- **The local code has its own redeem path** (`POST /api/v1/join/local`, API §17.9), settled in release 0.7.1. The tablet code is on a QR code, lasts five minutes, and makes an `INTERACTIVE` tablet from any address; the local code lasts one minute, never leaves the GM's computer, makes a `DISPLAY` and carries the label. Sharing a path would have let a tablet code open a TV window, or a local code make a tablet; a test checks neither does.
- **Who does what.** The console asks `POST /api/v1/join/local-code` (GM, loopback socket only). Through the one new IPC channel it hands the code and its translated label to the main process, which joins as a device from its own loopback requests, redeems the code, puts the device cookie in the window's own in-memory session and opens `/display`. The window has no preload, so it gets no access to the app's API. The code, the token and the cookie are never in a URL.
- **Closing disconnects.** When the window closes, and when the app quits, the main process disconnects the device (the loopback address is the GM's, API §4), so Devices does not collect stale TVs.
- A second click on **Open TV window** while one is open brings it to the front; the new code it asked for is ignored and expires on its own.
- ~~What the window does when the session ends (show "reconnecting" like any device, or close).~~ Settled 2026-11-30 (TV design, `DESIGN_SYSTEM.md` §9.7.1): it shows a closing card, "Until next time", and stays open until the GM closes it. A TV learns of the end from `session.completed`, sent before the LAN listener closes, whichever listener it came through (API §23.2).
