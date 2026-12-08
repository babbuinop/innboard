# ADR-038: Backups, export and portable campaigns

**Status:** Accepted

Builds on ADR-030 (a campaign is a folder) and ADR-037 (notes are files in it). Answers open question 5 of the backlog (the export format).

## Context

Release 0.10 brings backup and export (E11). A campaign is already a self-contained folder, so "copying the folder" protects it, but nothing makes those copies, a lost folder takes any copies inside it, and a copied folder cannot be added next to its original (ADR-030: a copy is a backup, not a fork). InnBoard is also about to run on Windows and Linux, and a campaign must move between systems: the names a campaign holds become file names (notes, folders, uploads), and macOS accepts names that Windows refuses.

Decided with the GM on 2026-12-06 and 2026-12-07. The alternatives were a custom file extension, an unzipped folder as the export, backups kept inside the campaign folder, separate formats for backup and export, full copies at every backup (decided first, then revised the same day: ten copies of the same pictures), and checking names only against the system the app runs on.

## Decision

- **One archive format** for backups and exports: a plain `.zip` of the campaign folder with a `manifest.json` (format version, kind, campaign id and name, schema and app versions, creation time). The database goes in as a consistent snapshot, never a copy of the live file, so a backup can be made during a session. Any zip tool, and any agent, can open it.
- **Backups share their uploads.** An export holds everything. A backup's zip holds everything except the uploads, which go once into a per-campaign pool next to the backups, named by their content hash; the backup's manifest lists the uploads it needs and their hashes. Evenings are mostly additive, so the next backup adds only the new pictures. A pool file is deleted when no backup lists it any more.
- **Backup and export differ in meaning, not in format.** A backup keeps the campaign's identity: restoring it replaces the campaign in place, or rebuilds it when its folder is lost, and never makes a second campaign. Importing an archive of either kind always makes a **new** campaign with a new identity: the fork ADR-030 promised.
- **Backups live in the installation's data folder**, not in the campaign folder, so losing the folder does not lose its backups. They are made when a session ends (including a session closed at the next launch after a crash) and on demand; the last ten automatic ones are kept, and manual ones until the GM deletes them. Restoring first takes a backup of the state it replaces.
- **Pack code from an archive is never trusted by itself.** An imported campaign opens with its pack off until the GM confirms it on this computer, as for any folder added from elsewhere (ADR-032). Backup, restore, export and import are reachable only from the GM's own computer, never over the LAN.
- **Reading an archive is a trust boundary**: path escapes, symlinks, unsafe names, oversized content and newer schemas are refused before anything is written, and extraction completes in a temporary folder before it is moved into place.
- **One portable-name rule on every system.** Every name that becomes a path must be valid on macOS, Windows and Linux at once (no `< > : " / \ | ? *`, control characters, trailing dot or space, or Windows reserved names; a length cap), and names are compared case-insensitively after Unicode normalisation. The rule is the same whatever system the app runs on.

## Consequences

- On a Mac, a note called `Session 3: The Tower` is refused, with the reason. This is surprising there; it is the price of a campaign that opens on someone else's Windows computer.
- Names already on disk that break the rule are reported and block export, but InnBoard never renames them for the GM.
- A backup is not one self-contained file: restoring it needs its campaign's pool too, and a damaged pool file breaks every backup that lists it. Pool files are checked against their hash on restore, and a missing or damaged one refuses the restore before anything is written. To carry a campaign elsewhere, the GM exports it.
- Only exports are imported: a backup's zip alone lacks its uploads.
- The database, notes and pack code are still copied whole in every backup: they are small, and they change every evening.
- The same reader serves restore and import, so both get the same archive checks.
- Remote or cloud backups (E12) can reuse the archive as their unit.

## Amendment: the shipped demo campaign (2026-12-08)

The demo campaign ships inside the app as one export per language, built at release time by running the demo builder through the public API; neither a database nor a zip is committed. **Try the demo campaign** is an ordinary import of that export, with one exception: its pack code is on without a confirmation, because it is part of the application the GM already runs. The exception belongs to that action alone. The same demo exported and imported by hand is confirmed like any other archive.

The alternative was running the builder inside the app when the button is pressed, which would put the builder and its fixtures into the product.
