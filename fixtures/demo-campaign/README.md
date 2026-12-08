# Demo campaign

A small **fictional** campaign used by automated tests. Nothing in this folder is generated: `demo.json` holds the inputs, and the builder (`packages/test-utils/src/demo-campaign.ts`) turns them into a real campaign **through the application's HTTP API only**. No database file and no picture file is committed; the pictures are drawn by the builder.

No real campaign content belongs in this repository: names, places, plots and maps of our own campaign stay outside it.

## What it builds

A campaign named **Demo campaign**, created in the library and opened:

- one dungeon, **The Sunken Archive**, with **three maps**:
  - **Entrance hall** has a **player version** (a picture of the same size) and one **hidden area**, **Hidden vault**;
  - **Reading room** has no player version and no area;
  - **The drowned gallery** is a **drawn map**: the fictional pack (`packages/test-utils/src/fictional-pack/`, copied into the campaign folder's `pack/` before the campaign opens) draws it from `fictional/rooms`, with three rooms (Entrance hall, Annex and a **Hidden vault**, none revealed yet) and one overlay, **Barricade in the annex**;
- **two characters**, **Ada** and **Bram** (each brings its own token definition, as every character does);
- one token definition, **Skeleton**, placed three times on the Reading room: **numbered instances** 1 to 3 of one definition;
- **two handouts**, both drafts: a document, **A water-stained letter**, and a picture, **A torn plan**;
- **ten notes** in the default folders of their kinds, made through the notes routes: two NPCs, an item, a location, two enemies, a free note, **Session 1 - The flooded archive** (a session script of three scenes linking the demo's maps and handouts) and two key moments.

## Using it

- **Server tests:** `bootTestServer({ campaign: 'demo' })` (`apps/server/src/harness/test-server.ts`) boots a throwaway server with the demo campaign built and open. `apps/server/test/campaigns/demo.test.ts` proves the list above and runs a secret search over it; `apps/server/test/session/rehearsal.test.ts` plays a whole evening on it (a tablet, a TV and two phones over real sockets).
- **e2e and the smoke test:** each starts its own throwaway server, then runs `pnpm exec tsx scripts/demo-campaign.mts <server-url> <gm-key>`, or calls `buildDemoCampaign(url, gmKey)` from `@innboard/test-utils`. Never run it against a server that holds real data.
