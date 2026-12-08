# ADR-034: The tablet moves the PCs only, closes its own handout and undoes its last move (release 0.7.1)

**Status:** Accepted

## Context

The tablet design session for 0.7.1 (2026-11-30, `DESIGN_SYSTEM.md` §9.8.1) settled how the shared tablet is used at our table: it lies **flat in the middle**, within everyone's reach. Two rules built in earlier releases do not fit that:

- Since 0.4 (ADR-026) an `INTERACTIVE` tablet may move **any visible** token. Lying in the middle, any hand moves a monster or an NPC, which is the GM's to move.
- Since 0.5 (ADR-028, API §15.9) only the GM's **Back to the map** removes a handout shown on a screen. On the tablet, the table is then stuck with it until the GM looks up. (`DESIGN_SYSTEM.md` §9.8 already said the tablet's handouts "can be dismissed"; the code did not do it.)

A shared screen also gets bumped: a token dropped by mistake should be easy to put back.

## Decision

- **The tablet moves the PCs only**: a visible instance on the active map whose definition belongs to a character (any character, held or not). Any other visible instance is `FORBIDDEN`, as a phone's move of a visible token that is not its own (it is already on the screen, so nothing is revealed); a hidden, missing or other-map instance stays `NOT_FOUND`. The GM, the phones and the TV keep their rules. The tablet's snapshot says which tokens it may move, so its view drags only those; the server's check is the rule.
- **The tablet can close the handout shown on it**: a tablet-only action that sends the `interactive` screen back to the map, as the GM's **Back to the map** for that screen does. It carries no target and no handout: the tablet can only empty its own screen, never show anything, and never touch a TV. The console sees the change in its snapshot (`shownOn`).
- **Undo is the client's**: for six seconds after a move made on the tablet, an **Undo** button sends an ordinary `map.token.move` back to the previous square. It is offered only while the token is still where it was dropped. No new message: it is a move like any other, under the same rule and rate limit.

Alternatives considered:

- **Keep "any visible token" and rely on the table's manners:** rejected by the GM.
- **A console setting for what the tablet may move:** wanted later (the GM may let the table move NPCs on some evenings), not in 0.7.1: a persisted setting is a migration, which a patch may not carry (ADR-027).
- **A server-side undo with a move history:** rejected; the client already knows the previous square, and an undo is just a move.
- **Variant C of the prototypes (text facing both long sides, Turn a handout):** not chosen; the GM picked B (the TV's Stage) for the flat tablet.

## Consequences

- `authorizeMove` (`packages/domain/src/token.ts`) changes for `INTERACTIVE`, with its unit tests; ADR-026's move list, `DOMAIN_MODEL.md` (§3.5 table and the token rules) and API §23.3 are updated in the same change.
- The tablet's token snapshot gains whether each token may be moved (a snapshot field, allowed in a patch), with the strict schema and `API.md`.
- A new tablet-only action for its own screen, documented in `API.md` (§15.9 or §23) with the refusals: a TV, a phone and a waiting device are refused, and it never changes a TV's screen.
- An end-to-end test: on the tablet, dragging a PC moves it, dragging a monster does nothing and the server refuses a forged move, Undo puts the PC back, and closing a handout shows the map on the tablet and updates the console.

## The close action is an HTTP route

Settled when it was built: `DELETE /api/v1/campaigns/:campaignId/devices/me/screen/handout` (API §15.9), not a Socket.IO message. Every handout action is already REST and reaches the devices through their snapshots (ADR-016, ADR-028); `/devices/me/…` is how a device acts on what is its own (the phone's character), so the request has no target and no body to forge; and it is a rare, deliberate tap, with none of the frequency or ordering needs that put `map.token.move` on the socket. The GM's computer may stand in for the tablet, as it may when it opens the view unassigned.

Closing is of **the screen**, not of a handout: if the GM replaces the handout in the instant the table taps, the new one is closed too, and the GM shows it again.
