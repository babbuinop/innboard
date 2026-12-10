# Demo campaign

A small **fictional** campaign: what a new GM tries first, and what the automated tests play on. Nothing in this folder is generated: `demo.json` holds the inputs, and the builder (`packages/test-utils/src/demo-campaign.ts`) turns them into a real campaign **through the application's HTTP API only**. No database file and no picture file is committed; the pictures are painted by code (`packages/test-utils/src/demo-art.ts`: textured stone, wood, water and lamplight) and the drawn maps by the demo's own pack (`pack/`), with the engine's drawing toolkit.

No real campaign content belongs in this repository: names, places, plots and maps of our own campaign stay outside it.

## What it builds

It builds in English (the default) or Italian: `buildDemoCampaign(url, gmKey, headers, 'it')`, or a third argument to the script. Every text in `demo.json` is `{ "en": …, "it": … }`, so the two share one structure; the pack's labels reach it as `pack/texts.js`, written by the builder. The names below are the English ones.

A campaign named **Demo campaign**, created in the library and opened:

- one dungeon, **The Sunken Archive**, with **three maps**:
  - **Entrance hall** is **on the table**: a picture map with a **player version** (no trapdoor), two **hidden areas** (**Hidden vault**, **Collapsed stair**), two **Archive rats** and a hidden **Water wraith**;
  - **Reading room** is a **drawn map**: the demo's pack (`pack/`, copied into the campaign folder before the campaign opens) draws it from `demo/reading-room`, with three rooms (**Reading room**, **The stacks** and **Archivist's study**, none revealed yet) and no overlay;
  - **The drowned gallery** is a **drawn map** too, from `demo/gallery`, with three rooms (**Gallery**, **Flooded annex** and **Reliquary**, none revealed yet) and one overlay, **Fallen shelves in the annex**;
- **two characters**, **Ada** and **Bram**, free, each with a portrait (each brings its own token definition, as every character does);
- three more token definitions: **Archive rat** (its name shows on the TV), **Water wraith** and **Skeleton**, placed three times on the Reading room: **numbered instances** 1 to 3 of one definition;
- **two handouts**: a document, **A water-stained letter**, published and granted to nobody, and a picture, **A torn plan**, still a draft;
- **ten notes** in the default folders of their kinds, made through the notes routes: two NPCs, an item, a location, two enemies, a free note, **Session 1 - The flooded archive** (a session script of three scenes linking the demo's maps and handouts) and two key moments.

## Using it

- **Server tests:** `bootTestServer({ campaign: 'demo' })` (`apps/server/src/harness/test-server.ts`) boots a throwaway server with the demo campaign built and open. `apps/server/test/campaigns/demo.test.ts` proves the list above and runs a secret search over it; `apps/server/test/session/rehearsal.test.ts` plays a whole evening on it (a tablet, a TV and two phones over real sockets).
- **e2e and the smoke test:** each starts its own throwaway server, then runs `pnpm exec tsx scripts/demo-campaign.mts <server-url> <gm-key>`, or calls `buildDemoCampaign(url, gmKey)` from `@innboard/test-utils`. Never run it against a server that holds real data.
