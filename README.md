# InnBoard

A local-first desktop application (Electron) with a LAN server for running tabletop RPG sessions: the GM prepares in private, then opens the table to a shared tablet, a TV and the players' phones. The specification is in [`docs/`](docs/). This is release 0.10: backups, export and import, portable campaign names, security fixes and installers for macOS, Windows and Linux (see the [CHANGELOG](CHANGELOG.md)).

## Requirements

- Node.js 22 (`nvm use` reads `.nvmrc`)
- [pnpm](https://pnpm.io) 11 through corepack. Corepack ships with Node, so nothing is installed globally:

  ```sh
  corepack pnpm@11.29.0 install
  ```

  If `pnpm` is already on your PATH, use it directly. **Do not run `pnpm setup`**: it is a built-in command that edits your shell profile.

## Run it

For building from source on macOS:

1. **Install** Node.js 22 (for example with [nvm](https://github.com/nvm-sh/nvm): `nvm install`, then `nvm use`, which read `.nvmrc`). pnpm comes with Node through corepack, so nothing else is installed globally.
2. **Get the code and its dependencies:** `git clone <this repository>`, `cd` into it, then `corepack pnpm@11.29.0 install`.
   (If `pnpm` is not on your PATH, put `corepack pnpm@11.29.0` in its place in every command below.)
3. **Build and start the app:** `pnpm build`, then `pnpm --filter @innboard/desktop run download-electron` (once), then `pnpm --filter @innboard/desktop start`. macOS asks once whether to allow incoming connections: allow it, or phones cannot join. For hot reload while changing code, use `pnpm dev` instead.
4. **Run the checks:** `pnpm check` runs build, typecheck, lint and the tests, quietly, and prints one verdict line (the whole output is in `.logs/check.log`). For the browser tests, run `pnpm e2e:install` once, then `pnpm e2e:ticket <spec>` for the spec you touched.
5. **Propose a change:** make a topic branch from `dev` (`git switch -c my-change dev`), keep commits small, make sure `pnpm check` is green, push the branch and open a pull request against `dev`. `dev` is where work lands; `beta` only moves to a `dev` that has been checked, and `stable` only to a `beta`. [CONTRIBUTING.md](CONTRIBUTING.md) says what happens to the pull request; the code is under the [MIT licence](LICENSE).

## Installing

The installers are not signed, so each system asks once before it runs them. They need macOS 13 or later (`.dmg`: `arm64` for Apple silicon, `x64` for Intel), Windows 10 22H2 or 11 (`.exe`), or a 64-bit Linux with glibc 2.35 or later (`.AppImage`).

- **macOS:** open the `.dmg` and drag InnBoard into Applications. The first start is blocked: go to **System Settings → Privacy & Security** and press **Open Anyway**. Allow incoming connections when asked.
- **Windows:** run the installer. When SmartScreen appears, press **More info**, then **Run anyway**. When the firewall asks, allow InnBoard on **private** networks. If phones still cannot join, check that the Wi-Fi is set as a private network, then allow the app under **Windows Security → Firewall & network protection → Allow an app through firewall**.
- **Linux:** make the file executable (`chmod +x InnBoard-*.AppImage`) and run it. If it does not start, install FUSE 2 (`libfuse2` on Ubuntu 22.04, `libfuse2t64` on 24.04). With a firewall on, allow the TCP port in the address the app shows, for example `sudo ufw allow 47820/tcp`.

Phones, the tablet and the TV must be on the same network as the computer. There is no automatic update: install the newer version over the old one.

## Commands

| Command                                                 | What it does                                                                        |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `pnpm install`                                          | Install the workspace                                                               |
| `pnpm build`                                            | Build every package and app (Turborepo)                                             |
| `pnpm typecheck` / `pnpm lint` / `pnpm test`            | TypeScript, ESLint (including the layer boundaries) and Vitest                      |
| `pnpm dev`                                              | Desktop app with hot reload (downloads the Electron binary on first run)            |
| `pnpm --filter @innboard/desktop run download-electron` | Download the Electron binary                                                        |
| `pnpm --filter @innboard/desktop start`                 | Open the built desktop app (run `pnpm build` first)                                 |
| `pnpm --filter @innboard/desktop smoke`                 | Start the built app hidden, in a folder of its own: backend, IPC, a session, a map  |
| `pnpm package`                                          | Build the unsigned macOS installers in `apps/desktop/out/`                          |
| `pnpm e2e:install`                                      | Download WebKit for the end-to-end tests (once)                                     |
| `pnpm e2e`                                              | End-to-end tests in WebKit (iPhone, iPad, desktop Safari) at this computer's LAN IP |
| `pnpm check` / `pnpm check:full`                        | The whole check, quiet: cached, or rebuilt from nothing (`--force`, for a release)  |
| `pnpm e2e:ticket --all` / `pnpm e2e:release`            | The whole e2e suite once, or three times in a row with the release proof            |
| `pnpm --filter @innboard/server dev`                    | Backend alone on `127.0.0.1:47820`                                                  |

Before a change is done, run `pnpm check`, then the end-to-end tests it touches; a release runs `pnpm check:full` and `pnpm e2e:release` (ADR-035). These heavy runs wait for each other across worktrees, one at a time.

## Layout

See `docs/ARCHITECTURE.md` §5.

```text
apps/
  desktop/      Electron shell + the GM console (React), served at /gm/
  server/       Fastify + Socket.IO backend: loopback listener, and a LAN listener during a session
  table-web/    Browser shell for tablet, TV and phones: join, interactive, display, player
  e2e/          Playwright tests in WebKit against the real server on the LAN address
packages/
  domain/       Entities, enumerations, error codes, invariants (Device, Campaign, Dungeon, Map, images)
  application/  Ports and services (devices, join tokens, GM access, session, maps, assets, snapshots)
  contracts/    Zod schemas shared by server and clients
  client/       Typed API client and the realtime connection, shared by the browser apps
  database/     Drizzle schema, migrations, repositories (SQLite), transactions
  i18n/         English and Italian catalogs, locale resolution
  ui/           Design tokens, Tailwind theme, shadcn/ui components, QR code, the map stage
  map-engine/   Coordinate systems, view maths (fit, pinch, area drag), the PixiJS map view
  test-utils/   Secret-search assertion, PNG builders and a PNG decoder for pixel checks
  config/       Shared tsconfig bases
```

## How the table works

1. The GM presses **Start session** at the top of the console (the library, the open campaign, the studio and **Settings**, which holds the language, are in the rail on its left). A second listener opens on this computer's LAN address (port 47821 by default), and the console goes to **Session mode**: the map on the table fills the window, the table's address, **Cover the screen** and **End session** float at the top right, and the dock at the bottom left opens the **Table**, **Tokens and PCs**, **Handouts** and **Devices** panes. Panes are moved by their title bar and resized by their bottom-right corner, and the app remembers which are open and where, from one evening to the next; the menu button leads back to Planning without ending the session. Clicking a room on the map reveals or hides it. A token is dragged from the **Tokens and PCs** pane onto a square, moved on the map, and taken off by being dropped anywhere that is not the map. The keyboard does the same: `Tab` to the map, arrows, `Enter`, `Delete` (DESIGN_SYSTEM §11.2).
2. A tablet, TV or phone opens `http://<that address>:47821/join` (or scans the join QR code). It shows a short **ID** and waits.
3. The console's **Devices** pane lists it as waiting, with the same ID. The GM taps **Tablet**, **TV** or **Phone**, and the device moves to its view by itself.
4. **Disconnect** makes a device unknown again. **End session** closes the LAN listener; assignments are kept.
5. The **Curtain** (Esc twice, or **Cover the screen** in Session mode) covers the console at once, for when a TV mirrors this computer.
6. **Maps** (in the console's rail) holds dungeons made of maps. Upload a picture for a map, calibrate its grid until the lines match the squares, draw areas on it, and put it on the table. Every device follows the map on the table. Hidden areas are covered for the players until revealed.
7. A map can have a **player version**: the same picture, same size, with the secrets painted over. Players only ever receive that one. **Without it, the players receive the original file**: the cover hides the secret on screen, but not in the file. The console says so.

The GM console is served only to the GM: a connection from this computer, or a browser that opened the "another GM screen" QR code.

**The table's wifi.** A slow device is usually a wifi problem, not an application one. Use a **5 GHz** network, put the router **in the room** (not behind a wall or a floor), and connect the **TV by cable** if you can. The **Devices** pane shows each connected device's round-trip time next to **Online**; above 300 ms it says **Slow link** in words. The value comes from the connection's own heartbeat, which runs every 15 seconds, so it appears within 15 seconds of a device connecting, and only the GM's console ever receives it.

## Testing a campaign pack

A campaign pack outside this repository proves its evening on InnBoard with the **test harness** the server exports. It is built with the server, to `apps/server/dist/harness.js`, a plain ES module a pack imports by path (the source is `apps/server/src/harness/`; it carries no campaign content, and the repository tests it with a made-up pack in `apps/server/test/harness/index.test.ts`):

```sh
pnpm --filter @innboard/server build          # once, and after changing the server
```

```js
import { startCampaignHarness, loadPack } from '<innboard>/apps/server/dist/harness.js';

const harness = await startCampaignHarness({ folder: 'path/to/campaign-folder' }); // a real server on a throwaway copy, a session running
const { evening, gm } = harness; // gm: the GM's HTTP client (paths scoped to the open campaign)
const tablet = await evening.tablet(); // also evening.tv(), evening.phone(label, characterName)
tablet.tableMap();
tablet.tableTokens();
await tablet.picture(); // what that device sees; moveToken(), handoutTitles(), shownTitle()
await evening.everyDevice('the map is shown', (d) => d.tableMap() !== null); // names the beat and the devices that fail
evening.expectNoSecrets(['a secret']); // searches everything every device received
await harness.restart(); // stops and starts the server on the same data; returns new devices (the old ones are dead)
await harness.close();
```

`loadPack(folder)` is the drawing toolkit and pack loader, for a golden-hash parity test (`pack.render(id, state, 'gm' | 'table', texts)`). The pack finds the harness at `../project-r` next to it, or at `INNBOARD_DIR`.

## Checking on the real devices

The automated tests run in WebKit on this computer. They cannot replace the real thing, and this is also the check for **Safari 16.4 or later**, which Tailwind 4 needs.

1. `pnpm build`, then `pnpm --filter @innboard/desktop start`.
2. macOS asks once whether to allow incoming connections. **Allow it**, or phones cannot connect.
3. Press **Start session**. Note the address it shows.
4. On the iPhone, open that address followed by `/join`. You should see a 4-character ID and a QR code.
5. Open the **Devices** pane from the dock and assign it **Phone**. The phone should move to its view on its own.
6. Do the same with the iPad (or use **New tablet QR** and scan it) and the TV.
7. Try **Disconnect**, then **End session**: the iPhone should say it is reconnecting, the iPad and the TV should show **Until next time** within a second, and all of them should recover after **Start session**.

8. Maps: in **Maps**, press **Upload a picture map** (try one of 10 to 16 megapixels as well); the full-screen editor opens. Calibrate it in the **Grid** tab, **Draw an area**, check that **Hidden at start** is on, check **Players’ view**, and put it on the table (**Map** tab, **Show on table**). On the iPhone and the iPad, check that the picture appears, that **pinching** zooms and one finger moves it, and that **Whole map** brings it back (a phone in a campaign with no characters yet shows the map alone, and the button is **Show the whole map**; with a character, the map is on the **Map** tab). Clicking the area on the console's session map removes its cover at once (clicking it again covers it). The TV shows the same map with no buttons.

9. Characters and tokens: in **Characters and tokens**, add two characters and a token called Goblin. In a session, drag them from the **Tokens and PCs** pane onto the map: both characters and four goblins, then press **Hide** on one goblin. With the phone assigned as **Phone**, check that it asks who it is playing and then opens on the **Character** tab (the map is on the **Map** tab), that another phone sees that character as taken, and that tapping the header, then **Change character…** and **Change character**, gives it back (**Keep playing** changes nothing). Then check with **fingers**, not the mouse: on the phone, dragging its own token moves it, dragging any other only pans the map, and **Find me** centres on its own; on the iPad, dragging a character's token moves it on every screen and offers **Undo** for six seconds, while dragging a goblin does not move it; on the TV nothing can be moved. The hidden goblin must appear nowhere but the console. Finally, open a character's card, press **QR code** (only while a session runs) and scan it with the iPhone's camera: the phone should open straight onto that character, and a second scan of the same code should get nowhere.

10. Folder picker (desktop app only, with no campaign open): in the library press **Choose folder…** under **Add from folder** and pick an existing campaign folder from another place on disk. The system's own folder dialog must open, and the campaign must appear in the library. Pick a folder that is not a campaign and check that the console refuses it with a clear reason. Then move that campaign's folder in Finder, check that it shows **Folder missing**, and use **Locate…** to pick its new place. Last, **Remove from library** must say that nothing is deleted, and the folder must still be on disk afterwards.

11. Quit guard (desktop app only): with a campaign open, press **Start session** and connect a phone. Then close the window with the red button, and again with **Cmd+Q**: each time a dialog must ask whether to end the session and quit, with **Keep playing** as the default. Press **Keep playing**: nothing must happen and the phone must stay connected. Ask again and press **End session and quit**: the phone must say it is reconnecting, and the app must close. Last, with no session running, closing the window must quit at once, asking nothing. While a session runs, **Close campaign** on the Campaign page and every change in the Library must be disabled and say why.

12. **Drawn map on every screen.** Put the demo campaign's drawn map on the table. The iPad, the TV and the iPhone each show it, with tokens on top. Pinching, one-finger panning and **Whole map** behave exactly as on an image map.
13. **Reveal and overlay at the table.** Click a room on the console's session map: it appears on all three screens within a second. Click it again: it goes back to solid wall. Switch an overlay on and off in **Maps**, in the map's **Display** tab (the menu button leads there without ending the session), and compare the TV and the iPad side by side: same picture.
14. **Display options.** Switch grid, coordinates and lights off and on: the change reaches every screen. After a calibration, tokens still snap to the grid.
15. **Nothing leaks by looking.** With a hidden room present, look on the iPad and iPhone for any hint of where it is (a seam, a gap in a wall, a label, a different texture). A hint the eye can see is a defect.
16. **Placing on a drawn map.** Drag four goblins onto the drawn map: each lands on the square it is dropped on, in the place the drawing shows, and can be dragged apart.

17. **Failure on the table.** Break the drawing in a copy of the demo campaign and put that map on the table: the players see "map not available" and nothing else, and nothing in their view mentions a file, a path or an error.

18. **Session mode with a finger.** Open the console on the GM's own tablet (**Devices** pane, **Another GM screen**). Tap a room to reveal and hide it; drag a pane by its title bar and resize it by its corner; drag a pane towards the bottom and the sides, and turn the tablet: no pane covers the dock or leaves the screen. A drag that starts on a room must move the map and reveal nothing, and two fingers must zoom without revealing anything. Then, still with a finger, drag a coin from **Tokens and PCs** onto a square, move it on the map and drop it on the dock: neither the page nor the pane may scroll under the finger, the square under it is highlighted, and the TV and the iPad follow.

19. **TV window** (desktop app only). In a session press **Open TV window**: a TV opens already assigned, listed in **Devices** as **TV on this computer**. Move it to the TV (mirrored or AirPlayed). Press the button again: the same window comes to the front. Close it: it leaves **Devices**. From the sofa, check that putting out a captioned map shows a title card and then a top banner, that the PCs' names are readable, and that with no map on the table (**Clear the table**) the QR scans from a phone and the name of a free character disappears when a phone takes it.

20. **Handouts at the table.** Publish a handout and grant it to the iPhone's character: a banner offers **Read** or **Later**, and nothing opens by itself. Show a handout on the TV and on the iPad: a card over the dimmed map, readable from the seat. On the iPad, **Back to the map** closes it and the console sees it close; the TV keeps its own until the console takes it down.

21. **Console between evenings** (desktop app). Move and resize two panes, quit, reopen and start a session: the panes are where they were. With the keyboard alone, reveal a room and move and take off a token (Tab to the map, arrows, Enter, Delete).

22. **Studio.** In planning, open a map that is not on the table and, in its **Tokens** tab, place four goblins (**How many** 4, **New copies start hidden** on). Put the map on the table: no screen shows them until you make them **Visible**. Jump between maps with the strip at the bottom. On the **Handouts** board, publish and unpublish with the one-tap buttons, and edit a handout in place at **A phone** and **The TV** size.

23. **Round-trip time.** With the iPad, the iPhone and the TV connected, open the **Devices** pane: within 15 seconds each shows a time in milliseconds next to **Online**. Walk the iPhone to the far end of the house, or turn its wifi off and on: the time grows (above 300 ms it reads **Slow link**), and after **Disconnect** or a lost connection it shows no time at all.

24. **Portrait and NPC names.** In **Characters and tokens**, give a character a portrait and a token definition **Show its name on the TV**. The phone's header, **Character** tab and picker show the portrait, and the Idle screen of the TV and the iPad shows it beside the names of the characters no phone holds. In a session, the TV shows the token's name under every copy, with no number. A character with no portrait still shows its initial.

25. **Show on table.** In a session, pick another map in the strip: the console edits it and the table does not change. Press **Show on table**: every screen switches, and the badge names the map on the table.

Tell us the iOS and iPadOS versions you tested on. The reference set (0.7 check, 2026-11-30) is an iPad (8th generation) on iPadOS 26 and an iPhone SE (2nd generation) on iOS 27. The reference **TV** is a window on the GM's Mac, mirrored or AirPlayed to the TV: press **Open TV window** and move that window to the TV; from a console in a plain browser, open the session address in a Safari window, assign it **TV**, and move it instead.

## Data

The desktop app keeps its data in the OS user-data folder (`InnBoard/data`: the SQLite database, the map pictures in `assets/images`, logs). For development, `INNBOARD_DATA` points elsewhere; the standalone server defaults to `./data` (git-ignored).

Other settings: `INNBOARD_PORT` (planning listener, default 47820), `INNBOARD_SESSION_PORT` (LAN listener, default 47821), `INNBOARD_LOG_LEVEL`, `INNBOARD_JOIN_PER_MINUTE` (default 5 per address), `INNBOARD_SECRETS_PER_MINUTE` (default 10), `INNBOARD_LATENCY` (development only, see below).

### Measuring latency (development only)

To see where the time goes between a GM action and the tablet's picture, start the server with `INNBOARD_LATENCY=1` (for the desktop app: `INNBOARD_LATENCY=1 pnpm dev`). It is off unless that exact value is set, and it is never set by a build. While it is on, the server asks each connected page to acknowledge every snapshot after drawing it, and writes one `latency` line per device and change to `<data folder>/logs/server.log`:

| Field                                      | Meaning                                                                                                                                                                                                    |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `prepareMs`                                | the change committed, until the server sent this device its snapshot (the wait that merges rapid changes (30 ms; up to 150 ms for a device other than the GM's console in a burst), loading and filtering) |
| `renderMs`                                 | measured on the device: snapshot received, until two frames later (React committed, the browser painted)                                                                                                   |
| `oneWayMs`                                 | (round trip − `renderMs`) / 2: the network, one way, so the two clocks are never compared                                                                                                                  |
| `roundTripMs`, `bytes`, `view`, `revision` | the whole round trip; the size of the snapshot; which screen; which snapshot                                                                                                                               |

Run it on the real iPad with the real map, tokens and table wifi, make a few changes (reveal an area, move a token, toggle several in a row), and read the lines: `grep '"latency"' server.log`. Write the numbers into the spec's Further Notes (`docs/specs/0.8-campaign-management-and-table-fixes.md`).
