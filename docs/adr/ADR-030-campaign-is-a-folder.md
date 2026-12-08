# ADR-030: A campaign is a folder (release 0.6)

**Status:** Accepted

## Context

Until release 0.6 everything the GM prepares (dungeons and maps, characters, token definitions and tokens, handouts) belongs to the installation: one SQLite database, with a nullable `campaign_id` on each content table that is always `NULL` (ADR-025, ADR-026, ADR-028). The studio (E16) makes the campaign real, and asks for a library of campaigns that may live **anywhere on disk** ("add a campaign that lives elsewhere by its path", E16-US03). From release 0.7 a campaign also carries server-side pack code (the drawing code of `DRAWING` maps, ARCHITECTURE "Campaign packs"), and our private campaign must stay outside this repository as a self-contained pack.

Two shapes were considered:

- **One installation database, rows tagged with `campaign_id`.** A "campaign by path" would only be a folder of pictures and pack code the database points to. The campaign's state would be split between that folder and the installation, so moving, copying or backing up a campaign would mean an export.
- **A campaign is a folder** with its own database, its uploads and its pack code. The installation keeps only what serves every campaign.

The GM chose the folder on 2026-11-27.

## Decision

- **A campaign is a self-contained folder:** its own SQLite database, its uploaded files and (from 0.7) its pack code. Moving or copying the folder moves or copies the whole campaign, including where the last evening ended.
- **The installation database keeps only what serves every campaign:** devices with their class and label (ADR-023), and the **campaign library**, the list of campaign folders the console knows. The GM key stays in memory as before.
- **Everything else belongs to the campaign** and lives in its folder: dungeons and maps, uploads, characters, token definitions and tokens, handouts and grants, the reveal state, the active map, what each screen shows, and which phone holds which character (ADR-023, amended).
- **One open campaign at a time.** The console works on the **open campaign**; a session always plays it, and it cannot change while a session runs (Start session is disabled when no campaign is open). The lock covers the campaign, not its content: switching, closing, removing or relocating it is refused with `SESSION_RUNNING`, while every content edit works live through the same services as in planning (E16-US05).
- **Routes are scoped, yet only one campaign answers.** Campaign content is served under `/api/v1/campaigns/:campaignId/…`. A campaign in the library that is not open answers `409 CAMPAIGN_NOT_OPEN`; an id not in the library answers `404 CAMPAIGN_NOT_FOUND`. Device-wide routes (`/join`, the device's own record) stay unscoped. The scope makes every request say which campaign it means, so a stale console or phone can never write into the campaign that replaced it.
- **The table learns the campaign's id, never its name.** A table device's snapshot carries the open campaign's id, so it can build scoped URLs; the name can spoil like a map's name, and the secret search looks for it.
- **The library.** *New campaign* creates the folder under the application's data folder (`<data>/campaigns/<name>/`); *Add from folder* adds an existing folder anywhere (Electron's native picker, or a path typed in a browser on the same computer). *Remove from library* forgets the path and never deletes files. The library is reachable **only from the GM's own computer**, never with the GM key over the LAN, because a folder may carry code that runs in the server.
- **Identity and copies.** A campaign carries its id inside its folder. Adding a folder whose id is already in the library is refused, naming the campaign that has it: a copy is a backup, not a fork (real duplication is export and import, E11).
- **Versions.** A folder written by a newer InnBoard is refused. A folder from an older one is upgraded when it is opened, after a copy of its database is taken, as for the installation database.
- **Unavailable folders.** A library entry whose folder is missing (an unplugged drive, a renamed folder) is shown as unavailable, with *Locate…* and *Remove from library*. At start-up the console reopens the last open campaign, or starts on the library when there is none or it is unavailable.
- **One writer.** An open campaign holds a lock in its folder; a campaign another running InnBoard holds is refused, and a stale lock left by a crash is taken over.
- **No migration of the old rows.** Nobody plays on InnBoard before release 0.7, so the installation-level content rows (`campaign_id` `NULL`) are dropped, not moved into a first campaign.

## Consequences

- Two databases with two migration sets: the installation's and the campaign's. A campaign database is migrated when it is opened, not at start-up, so a campaign left unopened for several releases is upgraded in one step.
- The `campaign_id` columns of the content tables lose their purpose: the folder is the scope. The `campaigns` table of the installation database becomes the library.
- Every content route, the client API and the e2e specs move under `/api/v1/campaigns/:campaignId/`. The tests build a demo campaign folder with a script (no SQLite file is committed) and open it from a throwaway folder; the fixture of E17-US04 arrives with it.
- Device references stored in a campaign (holds, a TV showing a handout) may name a device the installation no longer knows: a disconnected device, or a folder brought from another computer. They are dropped when the campaign is opened.
- Exporting a campaign (E11) becomes little more than packing its folder; the private pack is a folder outside this repository, as ARCHITECTURE requires.
- "Installation-level until the studio" in ADR-025, ADR-026 and ADR-028 is closed by this record: maps, characters, tokens and handouts belong to the campaign.
- Deferred to the betas: choosing a location when creating a campaign; several writers on one folder in a synced directory (iCloud, Dropbox), beyond the lock; stopping and resuming a session.

## What building it showed

- **Studio ticket 02 (the folder and a minimal library).**
  - *Two schemas, two migration sets.* `schema.ts` is the installation (devices, `campaign_library`) and `campaign-schema.ts` the campaign folder; drizzle-kit generates each with its own config (`db:generate`, `db:generate:campaign`). The installation upgrade had to be **hand-ordered**: drizzle drops tables alphabetically, and inside the migrator's transaction foreign keys stay enforced, so dropping `assets` before the maps that restrict it failed. The upgrade test runs each migration in a transaction, as the migrator does, and proves devices keep their class and label while every content row goes.
  - *No transaction spans the two databases.* Deleting a character used to free its phone in the same transaction through a foreign key. Now the character goes first, in the campaign's transaction, and the phone is freed afterwards in the installation's. A crash in between leaves a phone naming a character that no longer exists, which every view already treats as holding nothing.
  - *Holds until ticket 05.* The hold stayed on the device row, without its foreign key, and was freed whenever the open campaign changed, except at start-up. Ticket 05 replaced that (below).
  - *Reading through the snapshot hides "no campaign".* The GM's list routes (maps, characters, token definitions, handouts) answer from the GM snapshot, which is empty with none open; they check for an open campaign first, so they answer `CAMPAIGN_NOT_OPEN` like every service-backed route. The scoped routes of ticket 04 replace this check.
  - *The snapshot's campaign is a module.* `campaign` sits in `modules` like any other slice, so the envelope and every client fixture stay as they were; a waiting device does not get it.
  - *The library's own sweep.* Unused asset files were swept at start-up; they belong to a campaign now, so the sweep runs each time a campaign is opened.

- **Studio ticket 05 (each campaign remembers where the last evening ended).**
  - *The device lost a field, so every reader changed.* `Device.characterId` is gone (migration `0011` rebuilds `devices`; an old installation's holds are discarded, which the open-campaign rule already did on every switch). Everything that read it now asks the open campaign: the phone's own picker, the GM's lists, the handouts a phone receives, the picture gate, the token mover's actor and the devices slice. Three slices (characters, tokens, handouts) read the holds with the rest of their campaign data, so no slice needs the device list to know a phone's character.
  - *The sweep runs on every open, not only on a switch.* A hold or a screen can name a device the installation has forgotten whenever the campaign was closed: a disconnect, a reclassification, or a folder from another computer. So the one rule (hold: an assigned phone; screen: an assigned TV; the tablets' shared screen names nobody) runs after every open, start-up included, in one transaction of the campaign.
  - *A disconnect or a reclassification clears the open campaign inside the same service call,* before the device row changes, so a failure leaves the device as it was with no hold missing. The other campaigns cannot be reached without opening them; the sweep is how they catch up. The one hole is knowing: a phone given another class and given `PLAYER` again before a closed campaign opens keeps its hold there, since the sweep sees only the class it has now.
  - *The hold is written in the campaign's unit of work, not the device's.* Claiming replaces the phone's earlier hold and refuses a held character with `CHARACTER_TAKEN` from the key, so two simultaneous claims cannot both win and a refusal leaves the earlier hold in place. A character QR code writes the device first and the hold second: a failure in between leaves a phone holding nothing, never a hold on a tablet.
  - *Backups are named after the schema version.* The campaign's schema went from 1 to 2, so the copy made when an older campaign is opened is `campaign.sqlite.bak-<its version>`; one safety test pinned the number.

- **Studio ticket 08 (the studio and the release).**
  - *The Studio is a place, not a screen.* The three preparation screens are one labelled section of the console, shown only with a campaign open and kept during a session; with none open the library takes its place, so there is no half-empty studio to misread.
  - *The secret gate puts the path marker in the folder, not the name.* The campaign is created, forgotten, its folder moved under a directory carrying the second marker and added again from there, so name and path are told apart when one leaks. The gate was shown to fail with the snapshot's `campaign` slice giving a table device the name.
  - *The demo builder needs no key from the GM's own computer.* `buildDemoCampaign` takes `null` for the key and skips the exchange, which is how the e2e specs (whose server's key is random) build it.
  - *The smoke test is two runs on one folder.* The first starts on the library, makes a campaign and prepares it; the second starts the app again and expects that campaign open with its map. It reopens the campaign the first run made, not the demo, because the demo builder needs a server address and key that the app's main process does not expose; the demo is covered by the server and e2e tests.

- **Studio ticket 04 (scoped routes).**
  - *One gate, in front of every content route.* The content routes are registered in one Fastify plugin under `/api/v1/campaigns/:campaignId`, whose `onRequest` hook asks the library service whether that id is the open campaign (`CAMPAIGN_NOT_OPEN` or `CAMPAIGN_NOT_FOUND` otherwise). A hook runs before any handler resolves the device, so the gate cannot be forgotten by a new route, and a refusal never depends on who asks. The per-route "is a campaign open" check from ticket 02 is gone.
  - *Picture addresses carry the campaign.* The maps and handouts snapshot modules read the id from the open campaign, so every `imageUrl` and handout picture `url` is already scoped when it reaches a page; a page never builds one.
  - *The client takes the id from a getter, not a value.* `createApi({ campaignId })` reads the id on every call: the console from its last GM snapshot, table-web from its own. With none it refuses a content call as `CAMPAIGN_NOT_OPEN` without sending it.
  - *The old paths simply do not exist.* They answer the ordinary `404`; a test lists every scoped route at its old address.
