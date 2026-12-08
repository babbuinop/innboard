# ADR-032: Pack code and drawn maps (release 0.7)

**Status:** Accepted

## Context

Release 0.7 moves our campaign from the earlier engine to InnBoard (E17). Its floors are not pictures. They are **drawings**: JavaScript that the campaign carries (`drawings({ draw })`) and that the server runs to produce an SVG per role. Hidden rooms are drawn as solid wall, and some elements (a barricade, an opened gate) exist only while the GM switches them on. A parity test in the private pack pins the result byte for byte against the original single-file tool, as SHA-256 hashes taken in Chrome.

InnBoard so far has only image maps (ADR-025): an uploaded picture, a grid calibration, rectangular areas hidden by anonymous covers, drawn in PixiJS. `MapSource` `DRAWING` and `drawing_ref` already exist in the schema, waiting for this release. A campaign is a folder (ADR-030), and that folder was always meant to carry the pack code.

The questions were where the code lives and what contract it follows, where it runs, how its output reaches the screens, and how hiding works on a drawn map. The GM settled them on 2026-11-27.

## Decision

- **Pack code lives in the campaign folder** and is as trusted as the GM's own files. It is loaded **only when the campaign is opened**, from a folder that only the GM's own computer can add to the library (ADR-030). It never reloads during a session: to pick up an edited drawing, the GM reopens the campaign in planning. It is never served to any device, and no device can upload it.
- **The earlier engine's contract is kept unchanged for now.** Pack code is plain ESM JavaScript exporting `drawings({ draw })`, which returns the drawings keyed by id (for example `castle/floor-2`). The engine supplies the `draw` toolkit, ported to TypeScript in a server-only package. A map's `drawingRef` is that id. Keeping the contract means the existing drawing file and the golden hashes carry over unchanged. A typed contract can come later, once a second campaign needs one.
- **It runs in the server process,** with no sandbox, worker or timeout in 0.7. A sandbox becomes worth having only when packs are shared between people (the betas).
- **The server draws, per device class.** A drawn map is rendered to SVG for the GM and separately for the table. Hidden areas are drawn as solid wall, and overlays that are off are not drawn at all. The table's SVG therefore holds neither what a hidden room contains nor where it is, so **a drawn map needs no cover**.
- **The SVG is a picture in the existing map view.** Each client fetches the SVG for its class from a gated route and loads it as a texture into the same PixiJS view as image maps, so pan, zoom, tokens and the console flow stay one code path. The snapshot carries only a **render key** (a hash of the map, its areas, overlays, display options and the viewer's class). A client fetches again when the key changes, so the SVG never travels inside a snapshot.
- **Drawn maps add two things the GM switches:** **overlays** (drawn elements switched on or off) and **display options** (grid, coordinates, lighting), stored with the map. An **area** on a drawn map is a room whose shape the drawing decides. Revealing it uses the same action as on an image map.
- **The grid starts from the drawing and stays calibratable.** The drawing proposes columns, rows and square size. The usual calibration screen stays available and changes only how tokens snap and how big they are, never the drawing. **Place** puts new tokens on the drawing's spawn square.
- **A broken drawing does not stop the campaign opening.** If the pack fails to load, or a drawing throws or is missing, the map is marked broken for the GM with a stable error code, the table sees "map not available", and no error detail reaches a device.

Alternatives considered:

- **A separate SVG view for drawn maps** (DOM SVG instead of a Pixi texture): rejected, because it means two map views and two token layers to keep in step.
- **Sending the drawing code or the GM's SVG to clients and hiding on the client:** rejected, because secrets are filtered on the server.
- **Covers on drawn maps, as on image maps:** rejected, because a cover shows *where* something is hidden, and the drawing can remove even that.
- **A new typed pack contract now:** deferred. It would break byte-level parity on day one, for no gain to the one campaign that uses it.

## Consequences

- A campaign folder may contain code that runs in the server. That is why the library stays reachable only from the GM's own computer (ADR-030), and it is the first thing to revisit before packs are ever shared.
- Safari has to rasterise SVGs of 220–260 KB with filters as textures. This is checked early on the real iPad, before the rest of the release builds on it.
- The render key makes every drawn-map change a snapshot change: `pnpm e2e:release` is its gate (ADR-029).
- **Overlay** and **Display options** join the glossary. **Reveal** stays the GM's action and never names a thing on the map.
- The parity and rehearsal tests of our campaign stay in the private pack and drive InnBoard through a test harness the repository exports. The repository proves drawn maps with a fictional drawing in the demo campaign.
- Image maps are unchanged: no overlays, no display options, covers as before.
- **Pack code runs only after the GM's yes (audit-fixes/06).** A campaign's pack is loaded when the campaign opens only if the library entry has `packConfirmed`. Without it the campaign opens, drawn maps are `DRAWING_UNAVAILABLE`, and none of the pack's code runs. The answer is stored in the installation's library (not the folder, so a copied folder asks again) and is set at once for a campaign created here. Confirming reopens the open campaign so the pack loads. Declining is only not answering: the console asks again at the next open.
