# Changelog

Releases follow ADR-027. Dates are the day the release was committed.

## v1.0.0-beta.3.1 — Lamplight, the tour (2026-12-10)

Two stories held back from `v1.0.0-beta.3` (ADR-027, amended 2026-12-10). No database migration.

- **Merlin's hat.** A magician's hat in the console's bottom-right corner, on every page, in Planning and in Session mode; never on the tablet, the phone or the TV. Tapping it opens a card with Merlin's teaser line and **Replay the tour**.
- **Merlin's tour.** The first **Try the demo campaign** starts a walk through the console on the new copy: the library, the campaign manager, the session script, a map with hidden rooms, the characters and their tokens, the handouts, then a real session. The session steps wait for the GM to press the real control (Start session, Open TV window in the desktop app, a reveal, publishing a handout, End session); the tour never presses anything itself. Skip always works, and leaves a running session as it is. Scripted text in `en` and `it`: no model, no network. **Replay the tour** makes a fresh demo copy and starts it again.
- **Installers on the GM's Mac.** `publish:public --mac`, `--windows`, `--linux` build a beta's installers locally and upload them to the draft release, since hosted macOS runners never pick a job up (ADR-040).

**Known limits.** Merlin does not answer questions yet (The Assistant, `beta.4`); a reload ends the tour without resuming it.

## v1.0.0-beta.3 — Lamplight (2026-12-10)

- **Lamplight.** One visual language on the console, the tablet, the phone and the TV, in a dark and a light theme: the console has a Theme setting, the tablet a theme button on the map, the phone follows the system with a Theme row in its menu, the TV stays dark.
- **Campaign manager.** The folder tree starts collapsed and opens on click; a preview card shows a note on hover, focus or tap, in the tree, the graph or a link; the graph uses the Lamplight palette and keeps a usable size in small windows.
- **App icon.** A brass d20 on a battle map, with its favicon.
- **Demo art.** Painted pictures and two drawn maps in the demo campaign.
- **Landing page.** Redesigned in Lamplight, with a carousel of screenshots.
- **macOS updates.** The app downloads the new release, checks its signature and replaces itself on quit, still unsigned.

**Known limits.** The in-app tour (E20-US02) is not in this beta.

## v1.0.0-beta.2 — The Demo Table (2026-12-09)

- **The Demo Table.** **Try the demo campaign** in the library (and later in Settings) makes a separate, numbered, ordinary copy of a fictional campaign in the console's language (`en` or `it`) and opens it: a drawn map and a picture map, hidden rooms and tokens, two free characters, one published handout, a session script with linked notes. Its pack code runs without confirmation; a demo exported and imported by hand still asks. Built through the public API at build time and carried by the installers.
- **Manual checks.** Every README check starts from "open the demo", and names its automated test or is marked hand-only; a script test fails when it is neither. The landing page's screenshots are retaken from the demo by a script.

## v1.0.0-beta.1 — First public beta (2026-12-08)

The product is now **InnBoard**, public under the MIT licence (ADR-040).

- **Name.** InnBoard, with its application id and product name pinned.
- **Updates.** Checked once at start. Windows and Linux download the new release and install it on quit; macOS shows a link to the download page. The check can be turned off in Settings.
- **Data safety.** A campaign is backed up the first time a newer release opens it.
- **Public home.** The branches `dev`, `beta` and `stable`, a landing page, a contributing guide with contributor credit. Installers are built from `beta`.

**Known limits.** Unsigned installers; the update path is not yet tried against a published release; performance budgets are deferred; confirmed pack code is not sandboxed.

## v0.10.0 — Stability and portability (2026-12-07)

A campaign can be backed up, moved and installed on another system (ADR-038, ADR-039). No database migration.

- **Backups.** A zip made at **End session** (or at the next launch, for a session left open) and with **Back up now**, kept outside the campaign folder; backups of one campaign share their uploads. The last ten automatic ones are kept, and every manual one. A restore backs up what it replaces; a campaign whose folder is lost, or that is no longer in the library, is rebuilt from its backups.
- **Export and import.** One file that carries a campaign elsewhere. Importing always makes a new campaign, its pack code off until trusted.
- **Portable names.** One rule on every system for every name that becomes a file or a folder.
- **Security.** A written threat model (`docs/security/threat-model.md`) and its fixes: the GM session ends after 12 hours without a change; no page can frame ours; links inside a campaign folder are not followed; a stored picture is served by its extension; locating a campaign asks about its pack code again.
- **Italian.** Clipped text fixed and checked on the table screens and the console, dates and numbers in the viewer's language, and archived campaigns and handouts are **unarchived** (_Restore_ now means a backup).
- **Installers.** macOS (arm64 and x64), Windows and Linux, unsigned, built by CI from `stable` into a draft release (README, "Installing").

**Known limits.** Performance budgets are deferred to a later release; the GM's reading of the Italian sheet is not recorded; no code signing and no auto-update; confirmed pack code is not sandboxed (to be decided again before the 1.0 beta).

Proven by the end-to-end suite in real WebKit, three runs in a row, and by the secret-search tests. The installers of an earlier 0.10 build were installed on all three systems by hand, a phone joining.

## v0.9.0 — Campaign notes and the GM workspace (2026-12-07)

Campaign content becomes notes the GM writes (ADR-037), and the studio's home becomes the Campaign manager. Two campaign-database migrations (session notes; scene marks).

- **Notes.** Markdown files in the campaign folder, each with a kind (NPC, item, location, enemy, session script, key moment, free note) and a template; `[[links]]` between notes, with rename that follows the links, and search. A note editor and a tree of folders.
- **Campaign manager.** The console's landing screen: the notes in their folders, a self-organising graph of notes, maps and handouts, the session scripts and the timeline.
- **Sessions.** A Sessions screen over 0.8's session records: a default name ("Session N · date") or a title, session notes saved as you type, and delete (refused for the active session).
- **Scenes.** A session script's scenes can be marked **played**, in any order; nothing requires it.
- **Key moments and the timeline.** A key moment has a free-text in-world date and a place in the story's order, lockable per moment; it can be started from any note.
- **Session mode.** Script, Note and Session notes panes beside the map.

**Known limits.** Notes edited outside the app while it runs are not noticed and a save does not detect a conflict; no Obsidian import, no WYSIWYG, no AI, no combat tracking (an enemy note is only read); notes are never given to the table.

Proven by the end-to-end suite in real WebKit, three runs in a row, and by the secret-search tests.

## v0.8.0 — Campaign management and table fixes (2026-12-06)

The two frictions of the first real evening (tablet delay, editing a map without showing it) and the campaign management left over from 0.6. One campaign-database migration (the session record, the portrait and the NPC-name option).

- **Latency.** A development-only instrument (`INNBOARD_LATENCY=1`, README "Measuring latency") splits a change's time into server, network and render; the Devices pane shows each device's round-trip time and reads **Slow link** above 300 ms; rapid changes are merged before they are published (30 ms, up to 150 ms for a device other than the GM's console in a burst), and the last change of a burst is never dropped.
- **Campaigns.** A description, edited from the campaign's header and shown under its name in the library; **Archive** and **Restore** in the library (a flag on the library entry; nothing is ever deleted from disk, and an archived campaign cannot be opened, renamed or played).
- **Session record.** Start and End session write a record with a start and an end; one left open by a crash or sleep is closed on the next open with its last heartbeat. No screen shows it yet (0.9).
- **Show on table.** In Session mode, picking a map edits it without showing it; only **Show on table** changes what the table sees, and a badge says which map is on it.
- **Portrait and NPC names.** A square portrait per character, shown on the phone and on the Idle screens of the TV and the tablet; an option on a token definition writes its name under every instance on the TV.
- **Fix.** A console off the GM's computer no longer asks the library, which ended in a 403 on the iPad.

**Known limits.** The GM's own iPad measurement of the delay, before and after merging, and the decision it leads to are not recorded yet (tickets 01 and 03). Diffs instead of full snapshots stay out (ARCHITECTURE §11.1). Editing a portrait from the phone is not built.

Proven by the end-to-end suite in real WebKit, three runs in a row, by the secret-search tests and by the Electron smoke test.

Still to do by hand on real hardware: the iPad, iPhone and TV check (README, "Checking on the real devices", items 23 to 25).

## v0.7.1 — Console and screens redesign (2026-12-02)

The friction list from the 0.7 check (2026-11-30), answered by a new layout for every surface (an ADR-027 patch: no new module, no new realtime command, no database migration). The colour and type tokens are unchanged.

- **Console.** Planning is an icon rail and a top bar with **Start session**; the language is under **Settings**. A session switches to **Session mode**: the map on the table fills the window, rooms are revealed and hidden by clicking them, tokens are placed, moved and taken off by dragging (or from the keyboard), and the **Table**, **Tokens and PCs**, **Handouts** and **Devices** panes float, move, resize and are remembered between evenings by the desktop app.
- **TV window.** **Open TV window** opens the table's TV on the GM's computer, already assigned (ADR-033).
- **Phone.** A header with the character (changing always asks first), **Character** and **Map** tabs, handouts as tiles, a **Read / Later** banner instead of a handout opening by itself, and **Find me** beside **Whole map**. **Change character** no longer covers **Show the whole map**.
- **TV.** The caption as a title card that settles into a banner, PC names under their tokens, gliding tokens and fading rooms, a shown handout as a card over the dimmed map, an idle screen with the generic join QR and the characters no phone holds, and "Until next time" when the session ends.
- **Tablet.** The TV's screen with touch; it moves **PCs only**, offers **Undo** for six seconds after a move, and can close the handout shown on it (ADR-034).
- **Studio.** Galleries and a board to browse, editing in place: a full-screen map editor with a strip of every map, NPC tokens placed on any map while planning (hidden by default, 1 to 20 at once), characters and tokens as cards, and handouts edited at phone or TV size. A tap on **Hidden at start** right after typing an area’s name is no longer lost.

**The friction log, line by line.**

| 0.7 check                                                 | Outcome                                                                                                                                                                                                                                                                                            |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Starting a session stays on the landing page              | Fixed: Session mode                                                                                                                                                                                                                                                                                |
| The table map's controls are far from the map             | Fixed: rooms and tokens on the map, the rest in panes over it. **Deferred:** a drawn map's overlays and display options stay on the Maps page (one step through the menu, the session keeps running): they are not part of the Session layout chosen on 2026-11-30, and no release is set for them |
| Campaigns and language wanted in a side menu              | Fixed: the rail and Settings                                                                                                                                                                                                                                                                       |
| The phone should lead with the character and its handouts | Fixed: the Character tab. **Deferred to 0.8:** the portrait (a database migration, which a patch may not carry); the character's initial stands in                                                                                                                                                 |
| "Change character" covers "center map"                    | Fixed                                                                                                                                                                                                                                                                                              |
| The TV needs the address copied into Safari               | Fixed: Open TV window, in the desktop app; a console in a plain browser keeps the manual way                                                                                                                                                                                                       |
| The phone graphics need a review                          | Fixed: the phone layout                                                                                                                                                                                                                                                                            |

Also deferred by the design sessions: NPC names on the TV (0.8, a migration), and a console option to let the tablet move NPCs (a migration, no release set).

**Known limit: the spawn square.** The console now always places a token on a chosen square (dragged there, from the keyboard, or the first free one with **+1**), so nothing in it puts new tokens on a drawn map's spawn square any more, as **Place** did in 0.7.0 (ADR-032). The server still does for a request without a square.

Repository work in the same range: the check is cached between tickets, the end-to-end suite runs three times in a row only for a release, and one heavy run holds the machine at a time (ADR-035); tests live in `test/` folders; encounters moved to the 1.3 beta and cloud foundations are last (ADR-036).

Proven by the end-to-end suite in real WebKit, three runs in a row, by the secret-search tests (which cover the TV window, the new tablet and TV snapshots and the hidden copies placed while planning) and by the Electron smoke test, updated for the Maps gallery.

Still to do by hand on real hardware: the iPad, iPhone and TV check, updated for the new layouts (README, "Checking on the real devices").

The first real evening on InnBoard is played on this release; a good one is recorded here afterwards.

**First real evening (2026-12-02, on `v0.7.1`): good.** Played on an iPad (8th generation); no iPhone was used. The earlier engine is retired for play. Two frictions, both for 0.8:

- **Tablet latency:** the iPad was slow to follow updates.
- **Map changes need the table:** the GM could not change a map's settings (for example which areas show at the start) without putting it on the table from the **Session** tab, so the players saw it.

## v0.7.0 — Our campaign on InnBoard (2026-11-28)

A campaign folder can carry its own **pack code** (ADR-032): plain ESM JavaScript exporting `drawings({ draw })`, the earlier engine's drawing contract unchanged, run in the server process and drawn with a server-only port of its toolkit. A map can be a **drawn map**: the server draws it per viewer class as SVG, and every screen shows it as a picture under the same pan, zoom and tokens as an image map. The GM reveals and hides its rooms, switches its overlays and its display options (grid, coordinates, lights) from the console, each change reaching every screen at once; a table device never receives a room, an overlay, an option, the drawing's id or the pack's path, and a hidden room is already solid wall in its picture (no covers). Tokens placed without a square start on the drawing's spawn square, and calibrating the grid keeps the drawing. The studio's **Add drawn map** offers the drawings no map uses yet. A pack that does not load, or a drawing that is missing or throws, never stops the campaign opening: that map is marked unavailable for the GM and shows "map not available" on the table, and the cause stays in the server's log.

The server also exports a **test harness** (`apps/server/dist/harness.js`, README, "Testing a campaign pack") so a pack outside this repository can prove its own evening on InnBoard. The fictional demo campaign has a drawn map and a rehearsal of a whole evening on it. ADR-032; ADR-028 amended.

Proven by golden-hash parity (the drawing toolkit's output is byte-identical to the earlier engine's on the private pack's floors), by the drawn-map flow in real WebKit (`drawn-maps.spec.ts`), by the secret-search tests (no room, overlay, drawing id or path reaches a non-GM device) and by the demo rehearsal. The private pack's own `parity` and `rehearsal` tests, run on InnBoard through the harness, are green; they live outside this repository.

Known limits: the pack contract is the earlier engine's untyped one and runs in the server process with no sandbox, worker or timeout (a typed contract and a sandbox wait for a second campaign and for packs shared between people, the betas); an image map has no rooms, overlays or display options. By hand on real hardware: the iPad, iPhone and TV check, with the drawn-map items 12 to 17 (README, "Checking on the real devices").

## v0.6.0 — Studio (2026-11-27)

A campaign is a folder (ADR-030): its own database, pictures and, from 0.7, its pack code. The console starts on the campaign library (create by name, add from a folder anywhere on disk with the system's folder picker or a typed path, open, rename, Locate…, remove without deleting), and exactly one campaign is open at a time and reopened at the next start. The console's preparation screens (maps, characters and tokens, handouts) are the **Studio** of the open campaign, available in planning and during a session. Content moves under `/api/v1/campaigns/:campaignId/…` and only the open campaign answers. Each campaign remembers which phone holds which character, the active map, what is revealed and what each screen shows; devices stay installation-wide. A campaign from a newer InnBoard is refused, an older one is copied then upgraded, a second InnBoard on the same folder is refused, and a crash's lock is taken over. While a session runs the campaign is locked (content edits stay live), and quitting asks first, ending the session cleanly on a yes. A fictional demo campaign is built by a script through the HTTP API; no database file is committed. ADR-030, ADR-023 amended.

Proven by the final secret-search pass (`campaign-secret-gate.test.ts`: two phones holding different characters, a phone without one, the tablet, two TVs and a waiting device never receive the campaign's name or folder path, and the gate fails when the name is made to leak), by "prepare, then play" in real WebKit (a map, a character and a handout prepared in the studio; a phone joins, holds the character, sees exactly that map and handout, and holds it again after the campaign is closed and opened), by the library flow, and by the Electron smoke test, which starts on the library with no campaign and, started again, reopens the campaign it left.

Known limits: the smoke test reopens a campaign it made itself rather than the demo campaign, which the server and e2e tests build; no choice of location when creating a campaign, several writers on one folder in a synced directory, and stop and resume of a session are for the betas. By hand on real hardware: the iPad, iPhone and TV check, the native folder picker and the quit dialog (README, "Checking on the real devices").

## v0.5.0 — Handouts (2026-11-27)

Device labels (the GM names any device; GM only). A handout library in the console: document handouts (heading, subtitle, up to eight labelled sections, quote) and picture handouts (PNG or JPEG, served through a gated, uncached route), each with a public title and description and private GM notes. Draft, published and archived, with restore; grants to characters that take effect only while published and follow the character, not the phone. The phone opens a newly published handout full screen and keeps the others in a list. The GM shows a published handout on the tablet or on one TV at a time, and sends it back to the map; what a screen shows survives a restart. ADR-028.

Proven by the final secret-search pass (`handout-release-gate.test.ts`: GM notes, a draft, an archived handout, a handout granted to another character, a picture's address and file, and labels never reach any phone, tablet, TV or waiting device) and by the console flow in real WebKit (create, grant, publish, show).

Known limits: handouts belong to the installation until the studio attaches them to a campaign (0.6); no text, link or PDF handouts; no grant history; letters are pictures until the 0.7 importer. By hand on real hardware: the iPad, iPhone and TV check (README, "Checking on the real devices").

## v0.4.0 — Tokens and characters (2026-11-24)

Characters (a name, and a token of their own); token definitions with numbered instances (four goblins are one definition and four rows); hidden instances that never reach a non-GM device; move rules (GM anything, tablet any visible token, a phone only its character's token, a TV nothing), acknowledged over Socket.IO with the actor taken from the session. The phone picks its character on the table's screen or by a per-character QR code. ADR-026.

Known limits: characters and token definitions belong to the installation until the studio (0.6); a character is only a name; a token is a coloured disc with a letter; a hidden area covers the picture but not the tokens on it; hit points and initiative are the Encounter module's (0.8). By hand on real hardware: dragging with a finger, scanning a character QR code.

## v0.3.0 — Maps (2026-11-24)

Dungeons made of maps, image maps with an optional player version, grid calibration with live preview, hidden and revealed areas sent as anonymous covers, one active map every device follows, and the PixiJS map view with pan, zoom, pinch and fit. ADR-025.

Known limits: without a player version the table receives the original file; maps belong to the installation until the studio (0.6); drawing maps and importing are 0.7. By hand on real hardware: pinch, and a 10 to 16 megapixel picture.

## v0.2.0 — Devices and realtime (2026-11-23)

Join waiting list, four device classes, GM key, generic and tablet QR codes, Start and End session on a second listener, per-viewer filtered snapshots over Socket.IO, the GM console (Devices, session controls, Curtain) and the table views. ADR-014, 017, 023, 024.

By hand on real hardware: the iPad, iPhone and TV check, which is also the Safari 16.4 check for Tailwind 4.

## v0.1.0 — Technical foundation (2026-11-23)

Monorepo, Electron shell, loopback Fastify backend, SQLite with Drizzle, React with Tailwind and shadcn/ui, i18n with key parity, lint, type and test pipeline, Electron smoke test.
