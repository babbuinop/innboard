# ADR-025: Maps are dungeon levels, installation-level, with one active map and anonymous covers

**Status:** Accepted. Amended in the pre-0.5 review: the word "level" is retired. A **map** is one image of a **dungeon**, and a dungeon is any named, ordered group of maps (GLOSSARY.md). The decisions below are unchanged.

## Context

Release 0.3 puts maps on the table. The specification tied a map to a campaign, but campaigns arrive in releases 0.6 to 0.9. A table also shows one map at a time, and a hidden area must never reveal what it hides. The legacy engine already settled the behaviour in play: a campaign has dungeons made of levels, the GM picks the one active level and every screen follows it.

## Decision

- **Installation-level for now.** `Dungeon` and `GameMap` have a nullable `campaignId`, with no placeholder campaign. When the studio (release 0.6) creates the first campaign it attaches the existing maps in a migration. This is the same approach as ADR-023 for devices.
- **A map is a level of a dungeon**, ordered by `position`. A map has a GM-only `name` and a player-facing `caption`, because a name can be a spoiler.
- **One active map**, stored in `table_state` and chosen by the GM. Every device follows it. A non-GM device receives only that map, and any other map answers exactly as if it did not exist. The first map created becomes the active one.
- **Hidden areas travel as anonymous cover rectangles** (`column`, `row`, `width`, `height`). Names, identifiers and the visible areas never reach a non-GM device.
- **The image a non-GM device may fetch** is the player version if there is one, else the original. Without libraries the server cannot erase pixels, so without a player version the cover hides the secret on screen but the file itself can be downloaded. The GM console says so.
- **Images are judged by their bytes**: PNG or JPEG by signature, dimensions read from the header, never from the file name or the declared type. Upload is the raw request body (no multipart).
- **PixiJS renders the map** (ADR-007), verified before building on it: PixiJS 8 draws on WebGL 2 in WebKit under the desktop, iPhone and iPad profiles, and pixels read back exactly.
- **The grid is calibrated in pixels of the image** (`cellSize`, `offsetX`, `offsetY`); columns and rows are derived and never stored.

## Consequences

- The studio's migration in 0.6 has one job to do here: set `campaign_id` on existing dungeons and maps.
- A level of a dungeon can be activated without the dungeon having been "opened" first; activating a map brings its dungeon along.
- A cover rectangle reveals that *something* is hidden there and where. It does not reveal what, or its name.
- Tokens (release 0.4) and drawn maps (0.7) attach to the same map and grid model.
- Safari on iPad and iPhone fails to decode images above about 16 megapixels; the console warns above that.

## What building it showed (release 0.3)

- **The console runs under a strict Content-Security-Policy** (`script-src 'self'`, no eval). PixiJS builds its shaders with `new Function` unless its eval-free build is loaded, and without it the map never starts in the console. `map-view.ts` therefore imports `pixi.js/unsafe-eval`, and a test keeps that import (and the CSP) from drifting apart. Weakening the policy was rejected. The table pages have no policy today; the same import keeps one code path.
- **A map that fails to start leaves its reason** on the page (`data-map-error`) and shows a message, instead of failing silently.
- **The upload limit is enforced twice**: the client refuses an oversize file before sending, because the server answers it by closing the connection (see API §14.3).
- **Closing the server closes every connection** (`forceCloseConnections`). The default closes only idle ones and misses a keep-alive connection that has just finished a response, which then holds the shutdown for its 72 s timeout. This showed up as quitting hanging right after a picture had been served, about once in thirty closes.
- **Where the proof lives:** the secret never reaching a table device is checked at four levels: the application filter (secret search), the strict contracts (`.strict()`), the server (secret search over what each device received, and the image route), and the browser, which reads the pixels a real WebKit drew and requires the player version's grey where the original has red. The last one fails, with the exact colours, when the server is made to leak.

