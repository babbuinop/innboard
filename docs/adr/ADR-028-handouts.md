# ADR-028: Handouts (release 0.5)

**Status:** Accepted

## Context

Release 0.5 lets the GM put prepared material in front of the table: a letter, an NPC card, a picture. The material is often secret until a precise moment, and sometimes meant for one character only. The written specification (DOMAIN_MODEL §18–19, API §15) predates the table-first plan (ADR-019): it grants handouts to **players**, which the application does not model, ties them to a session that does not exist yet, and offers content types (`TEXT`, `LINK`, a file `DOCUMENT`) that do not match what the running campaign uses (NPC cards and letters).

This record holds its decisions; the first slice (the library with document handouts) built them into the model.

## Decision

- **Installation-level for now.** A `Handout` has a nullable `campaignId` and no session, like maps (ADR-025), characters and tokens (ADR-026). The studio (0.6) attaches handouts to the first campaign.
- **Two content types, fixed at creation: `IMAGE | DOCUMENT`.** `TEXT`, `LINK` and file documents are dropped ("design, not inventory"); a character sheet becomes a further type when it exists.
  - A `DOCUMENT` holds structured plain text, the shape of an NPC card or a wanted poster: a heading (1–80 characters), an optional subtitle (≤ 160), 0–8 sections, each a label (1–30) and a text (1–600), and an optional quote (≤ 400). These are the earlier engine's card limits. It is stored as one JSON column, always read and written whole.
  - An `IMAGE` holds a PNG or JPEG asset, with the same limits and pixel checks as maps (from the picture slice).
- **Public and private text.** The title (1–80) and the description (≤ 1,000) are public; the **GM notes** (≤ 1,000) are the GM's and never reach another device. Optional texts are stored as `''`, never `NULL`. Every text is kept exactly as written (spacing, line breaks, anything that looks like markup); only white space at its ends is dropped, so a title of spaces counts as empty. Everything is plain text and inserted as text.
- **Status: `DRAFT | PUBLISHED | ARCHIVED`.** A new handout is a draft. Publish (draft → published), archive (draft or published → archived), restore (archived → draft). **There is no direct unpublish:** the GM archives and then restores. (Release 0.7.1: the studio board's **Unpublish** does those two moves in one tap, from the console; the server has no new transition, and if the second is refused the handout stays archived.) Editing is allowed in every status, so a typo can be fixed while a handout is on the table.
- **Grants are per character, not per player or device.** A `HandoutGrant` is the unique pair (handout, character), with no timestamps and no history: revoking deletes the row. Grants may be prepared on a draft, take effect only while the handout is published, and **survive archive and restore**. Deleting a handout or **a character** deletes its grants. A grant reaches whichever phone holds the character, so it follows the character when it changes phone.
- **Shown handouts** belong to a screen target: the interactive class as a whole, or one display device. Each target holds at most one published handout, is persisted, and is cleared when the handout is archived or deleted or the display is disconnected.
- **One snapshot module, `handouts`, decides what each viewer receives.** The GM gets the whole library with GM notes. A phone gets the published handouts granted to its character; a tablet or a TV gets only what its target shows; nobody else gets anything, not even an empty list. A non-GM never receives GM notes, status, grants, targets, asset ids or file names. **Each handout carries its `updatedAt`**, so a phone can tell an edit (update in place) from a newly received handout (open full screen; since 0.7.1 it is announced by a Read / Later banner instead, `DESIGN_SYSTEM.md` §9.6.1). No realtime command is added: every handout action is REST, and the result arrives in the snapshot.
- **The picture route is gated and not cacheable.** `GET /api/v1/handouts/:id/image?k=<fingerprint>` answers a device that may not see the picture exactly as it answers an unknown id (`404`), and every answer is `Cache-Control: private, no-store`, so a phone does not keep a revoked picture. This deliberately differs from maps, whose pictures are cached as immutable.
- **Every handout route is GM only** except the picture route. Errors use the standard envelope: `HANDOUT_NOT_FOUND` (`404`) for an unknown id, `VALIDATION_ERROR` with a field and a stable code per problem (all problems of a request at once, so the editor can mark every field), `BUSINESS_RULE_VIOLATION` for a forbidden transition or showing an unpublished handout.

The GM confirmed on 2026-11-24 the decisions the spec had derived rather than discussed: no direct unpublish; grants survive archive and restore; a description of up to 1,000 characters; `no-store` for the picture route; `updatedAt` per handout in the snapshot; deleting a character removes its grants.

## Consequences

- Handout grants need characters, which already exist (ADR-026); the grant table (ticket 04) cascades from both sides, so no grant ever points at nobody.
- A GM who wants a published handout off the table without losing it archives it; restoring it makes it a draft again, and its grants are still there for the next publish.
- Picture requests cannot be served from a phone's cache, so a picture handout is downloaded again each time it is opened. Pictures are few and the network is local.

## What building it showed (release 0.5, library slice)

- **A slice a viewer must not see must not even exist for it.** The gateway sends a device a snapshot only when its own view changes, so a non-GM device receives nothing at all while the GM writes drafts. The secret search therefore checks both that no marker (a GM note, a draft's title and text, a handout id) reaches a phone, a tablet, a TV or a waiting device, and that their snapshots have no `handouts` key; a filter that leaked only titles fails it with `Secret leaked in "player socket: state.snapshot"`.
- **The database is the last guard on the limits too.** A service made to write before validating was caught by the `CHECK` on the title's length (a `500` instead of the `400`), and the validation test fails on it.

## What building it showed (release 0.5, grants slice)

- **The phone's slice is the first non-GM view of handouts, and it is a filter on three inputs:** the handout (published, a document), the grant (to the character) and the device (which character it holds). The module therefore loads the grants and the devices as well as the library, and the character is read from the device's record, never from a request. Dropping the grant check or the published check each fails the secret search and the phone tests (mutation-checked), and a leaked GM note fails it with `Secret leaked in "player socket: state.snapshot"`.
- **A phone has a `handouts` key; a tablet, a TV and a waiting device still have none.** A phone without a character gets `{ handouts: [] }`. Because the gateway sends a device a snapshot only when its own view changes, a phone is sent nothing while the GM writes drafts or edits grants of other characters; a test pins that.
- **The status moves bump `updatedAt`**, and an unknown handout is always `HANDOUT_NOT_FOUND` before an unknown character is `NOT_FOUND`. Grants cascade in the database from both sides (`handout_grants`, migration `0006`), so deleting a character needs no service code, and a test that deletes a character holding grants fails with a `500` if the cascade is removed.
- **The phone's shape leaves room for pictures:** `contentType` is a literal `'DOCUMENT'` today, with the document beside it; a picture is a further variant carrying its address and pixel size, so documents keep their shape.

## What building it showed (release 0.5, picture slice)

- **One rule keeps a file, whoever uses it.** `AssetRepository.isReferenced` counts maps (original and player version) and picture handouts, and `AssetService.releaseIfUnused` is the only thing that deletes a file. Two handouts, or a handout and a map, can hold the same bytes (the asset is de-duplicated by checksum); the file goes with the last one. The foreign key from `handouts.asset_id` to `assets` is the second guard: when the rule is broken on purpose, the request fails with a `500` instead of leaving a handout without its picture.
- **Check before storing, undo after.** A picture is judged (`checkImage`, the title) before its file is written, so a refused upload leaves nothing on disk; a failure after the file is written releases it again.
- **The picture route answers by who is asking, before it looks anything up.** A device that may not have a picture gets `NOT_FOUND` without the handout being read, so a hidden picture, a document, and an unknown id cost the same and say the same. Only the GM's own unknown id says `HANDOUT_NOT_FOUND`. `Cache-Control: private, no-store` is set before anything can throw, so refusals are not cacheable either.
- **Pictures cross the wire as a raw body, so one parser serves maps and handouts.** Fastify allows one parser per content type: it is registered once for the app (`registerImageBodies`), not by each route file.
- **No `CHECK` on `asset_id`, so the migration is a plain `ADD COLUMN`.** A `CHECK` (a picture has its asset) made drizzle-kit rebuild the table, and the rebuild is unsafe twice over: its copy statement selected `asset_id` from the old table, which has no such column, and dropping the old handouts table deletes every row of `handout_grants` through its `ON DELETE CASCADE`, because the real migrator runs a migration inside a transaction, where the foreign-keys pragma cannot be turned off. `upgrade.test.ts` applies migrations the same way and keeps a grant across the upgrade. The rule "a picture handout has its asset" lives in the domain (`createImageHandout` requires one, the content type never changes).
