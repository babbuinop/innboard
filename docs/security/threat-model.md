# Threat model

What a device on the LAN, a campaign folder or archive, and campaign pack code can reach, and the answer to each threat. Written for release 0.10. Related decisions: ADR-009, ADR-015, ADR-024, ADR-030, ADR-032, ADR-037, ADR-038.

Every threat has one answer:

- **Handled**: the code stops it today, and the named test proves it. Test paths starting with `server/` are under `apps/server/test/`.
- **Accepted**: left as it is, with the reason.

## Assets

| Asset | Why it matters |
| --- | --- |
| Secrets filtered per device (hidden rooms and tokens, drafts, GM notes, names) | A player who learns them spoils the game |
| Join tokens and codes, device cookies | Each makes a device something it was not |
| GM key and GM cookie | Full control of the open campaign |
| The campaign's files (database, uploads, notes, pack) | The GM's work |
| The GM's computer | Everything else the GM owns |

## Entry points and trust

| Entry point | Who reaches it | Trust |
| --- | --- | --- |
| Loopback listener (HTTP, Socket.IO) | Any program on the GM's computer, and pages in its browsers | A loopback connection **is** the GM |
| LAN listener (HTTP, Socket.IO), only during a session | Anyone on the network | None until the GM assigns the device |
| `/join` | Anyone on the network | None |
| Desktop bridge (IPC) | The console page | Only the app's own origin |
| Uploads | The GM (console, or a browser holding the GM key) | The bytes are not trusted, whoever sends them |
| Campaign folder added from disk | The GM chooses it; someone else may have made it | Data is not trusted |
| Backup and export files | The GM chooses the file | Not trusted |
| Pack code | Code inside a campaign folder | Trusted **only after** the GM confirms it |
| Note Markdown | The GM, or whoever made the folder | Text, never markup or code |

## LAN: HTTP and Socket.IO

| # | Threat | Answer |
| --- | --- | --- |
| L1 | A device calls a GM route | Handled. `server/maps/uploaded.test.ts`: "refuses a phone, a TV and a waiting device on every map endpoint, changing nothing"; `server/handouts/library.test.ts`: "only the GM reads or changes the library: a phone, a tablet, a TV and a waiting device are refused"; `server/server.test.ts`: "only the GM can start or end a session, and a phone is refused"; `server/tokens/characters-and-instances.test.ts`: "only the GM manages characters"; `server/tokens/characters-and-instances.test.ts`: "only the GM defines, places, changes or deletes tokens"; `server/devices/join.test.ts`: "is GM only: a waiting device, a phone, a tablet and a TV are each refused" |
| L2 | A client fakes being the GM's computer with headers | Handled. `server/auth.test.ts`: "is not fooled by Host, X-Forwarded-For, Forwarded or X-Real-IP" |
| L3 | A website rebinds a DNS name to the loopback or LAN address | Handled. `server/server.test.ts`: "the loopback listener answers only to localhost and 127.0.0.1"; `server/server.test.ts`: "the LAN listener answers only to an IP literal, never to a name" |
| L4 | A website sends a state-changing request or opens a socket (CSRF) | Handled. `server/devices/join.test.ts`: "refuses a state-changing request without the X-View header, or from another origin"; `server/session/realtime.test.ts`: "refuses a handshake from another origin or under another name" |
| L5 | A website frames the console on the GM's computer and tricks a click (clickjacking) | Handled. `server/server.test.ts`: "every response forbids framing, type sniffing and referrers"; `server/maps/drawn.test.ts`: "may load and run nothing, and cannot be framed" |
| L6 | A snapshot or picture carries a secret to a device | Handled. `server/handouts/release-gate.test.ts`: "every device finds only what is its own to see, and no GM note, label, draft or foreign picture"; `server/session/rehearsal.test.ts`: "plays maps, rooms, an overlay, tokens and handouts on every screen, and keeps every secret from every non-GM device" |
| L7 | A device fetches a picture that is not its own | Handled. `server/maps/uploaded.test.ts`: "the table gets the active map only; any other map, a map that does not exist and a waiting device all get the same plain 404"; `server/handouts/picture-access.test.ts`: "a picture granted only to another character, or not shown on a screen, never reaches a device, nor can it be downloaded" |
| L8 | A player downloads the original picture of a map and sees under the covers | Accepted when the GM gives no player version: the server cannot erase pixels, and the console says so (ADR-025) |
| L9 | A device claims another class, or moves a token that is not its own | Handled. `server/session/realtime.test.ts`: "refuses an unassigned device the table views, and a phone the GM view, saying where to go"; `server/tokens/characters-and-instances.test.ts`: "a forged character, class or device in the message is refused before anything is looked at"; `server/tokens/characters-and-instances.test.ts`: "the same phone cannot move Bran, a goblin or anything but its own: FORBIDDEN, and nothing moves" |
| L9a | A phone lets go of its character, takes another free one and reads its handouts | Accepted: that is the character picker; the GM sees who holds what and can free it |
| L10 | A disconnected or reassigned device keeps receiving | Handled. `server/session/realtime.test.ts`: "disconnecting a device tells its open socket, closes it, and refuses it afterwards"; `server/session/realtime.test.ts`: "changing the class of a connected device tells it the new view and closes the old one" |
| L11 | A flood of token moves | Handled. `server/tokens/characters-and-instances.test.ts`: "a hand can drag a few times a second, but a flood is cut off". The limit is per connection: opening many is accepted, as in L12 |
| L12 | A flood of requests, large bodies (read before the route checks rights) or sockets | Accepted: it needs someone on the GM's network, harms only the running evening, and body sizes are capped (30 MB pictures, framework defaults otherwise) |
| L13 | Someone on the network reads or changes traffic: cookies and the GM key link included | Accepted: plain HTTP is required by the devices (ADR-015). Play on a network you trust; device cookies are revocable |
| L14 | The console on a LAN browser stays signed in for as long as the server runs | Handled. The GM session ends after 12 hours without a change made through it: `server/devices/join.test.ts`: "works before its expiry, is extended by use, and is refused once left unused"; `server/devices/join.test.ts`: "closes an open console socket instead of sending it anything more, and pushes do not extend it" |
| L15 | The session ends but the LAN port stays open | Handled. `server/session/realtime.test.ts`: "disconnects the sockets that came over the LAN, keeps the GM on loopback, and closes the port" |
| L16 | A path in a URL escapes the static folders | Handled. `server/server.test.ts`: "does not let a path escape the static folders" |
| L17 | An error or the log leaks credentials or file paths | Handled. `server/errors.test.ts`: "never leaks the message, path or stack of an unexpected error, yet logs it"; `server/server.test.ts`: "redacts credentials, drops query strings and writes no hostname or key" |
| L18 | The unauthenticated health and generic QR routes give something away | Accepted: they carry a version, a state and the public join address, no secret |

## Joining and the GM key

| # | Threat | Answer |
| --- | --- | --- |
| J1 | Many fake devices fill the waiting list | Handled. `server/devices/join.test.ts`: "caps the waiting list, and frees a place when the GM assigns a device"; `server/devices/join.test.ts`: "rate-limits joining, per address, and recovers with time". A full list that keeps a real player out is accepted: the GM is at the table |
| J2 | Two joins at the same instant pass the waiting-list cap | Accepted: one table, very unlikely, and the cost is one extra row |
| J3 | Guessing the GM key or a join token | Handled. `server/devices/join.test.ts`: "rate-limits guessing the GM key and the tablet token"; `server/devices/join.test.ts`: "is rate-limited on the one route that redeems the tablet and character codes". All are 192-bit random |
| J4 | A join token is reused or used late | Handled. `server/devices/join.test.ts`: "turns the device that redeems it into the tablet, once"; `server/devices/join.test.ts`: "expires after five minutes, and a new one replaces the old" |
| J5 | The TV window code is used from the LAN | Handled. `server/devices/join.test.ts`: "refuses to redeem the code from the LAN, and does not burn it" |
| J6 | The GM key or a token reaches a device or a log | Handled. `server/devices/join.test.ts`: "the GM key, the tablet token and other devices cookies never reach phones, TVs or waiting devices"; `server/devices/join.test.ts`: "the /gm?key= link signs in and redirects WITHOUT the key; the key never reaches a log" |
| J7 | A stolen database gives working device cookies | Handled. `server/devices/join.test.ts`: "stores only a hash of the cookie: its value is nowhere in the database files" |
| J8 | A stolen device cookie, valid for a year | Accepted: the GM sees the device and can disconnect it; a longer-lived cookie spares players a rejoin every evening |

## Uploads

| # | Threat | Answer |
| --- | --- | --- |
| U1 | A file that is not a picture, or lies about its type | Handled. `server/maps/uploaded.test.ts`: "refuses what is not a PNG or JPEG, whatever the file is called or declared to be" |
| U2 | A huge file or a huge picture | Handled. `server/handouts/pictures.test.ts`: "a file over 30 MB is refused before it is read (413, or a reset), stores nothing, and the server carries on"; `server/handouts/pictures.test.ts`: "a picture that is too small or has too many pixels is refused for the same reasons as a map" |
| U3 | A client-chosen name becomes a path | Handled. `packages/application/test/map-service.test.ts`: "never builds a storage key from a client-supplied name" |
| U4 | A picture whose data is far larger than its header says exhausts memory when scaled to a portrait | Accepted: only the GM uploads |

## Campaign folders

A folder added from disk may have been made by someone else. Only the GM's own computer can add or locate one: `server/campaigns/library-safety.test.ts`: "refuses a console holding the GM key over the network, a phone, a tablet, a TV and a waiting device".

| # | Threat | Answer |
| --- | --- | --- |
| C1 | A note name or folder reaches outside the campaign | Handled. `server/notes/notes.test.ts`: "refuses a path escape and every kind of bad name with a stable code, and writes nothing" |
| C2 | A linked folder inside `notes/` reaches outside | Handled. `server/notes/notes.test.ts`: "refuses a folder that is a link leading out of the notes folder" |
| C3 | A link as `notes/` itself, `assets/` or inside it, the database or an upgrade copy: any file of the GM's computer is read, served to a device or overwritten | Handled. `server/campaigns/library-safety.test.ts`: "serves no linked picture, from a linked file or a linked folder"; "neither reads nor writes through a linked notes folder"; "refuses a linked database, or a linked file beside it, when adding and when opening"; "leaves the target of a linked upgrade copy untouched"; `server/campaigns/pack-confirmation.test.ts`: "is not fooled by a marker that is a link to this computer own id" |
| C4 | The database declares a picture as `text/html`, served on the console origin | Handled. `server/campaigns/library-safety.test.ts`: "takes the type from the stored file, not from what the database says" |
| C5 | A newer database is damaged by an older InnBoard | Handled. `server/campaigns/library-safety.test.ts`: "refuses a campaign written by a newer InnBoard, untouched, whether adding or opening" |
| C6 | A crafted SQLite file attacks the database library | Accepted: no extensions are loaded; keeping the pinned library current is the defence |

## Backup and export files

Reading an archive is a trust boundary, whichever folder it comes from. Each rule comes with a test that the refused archive leaves nothing written.

| # | Threat | Answer |
| --- | --- | --- |
| A1 | An entry with an absolute path or `..` writes outside the campaign | Handled. `server/campaign-archive.test.ts`: "refuses %s and writes nothing"; `server/campaigns/export-import.test.ts`: "refuses each bad archive and leaves no folder and no library entry" |
| A2 | A symlink entry | Handled. `server/campaign-archive.test.ts`: "refuses %s and writes nothing"; `server/campaigns/export-import.test.ts`: "refuses each bad archive and leaves no folder and no library entry" |
| A3 | A name that breaks the portable-name rule, or two names equal ignoring case and Unicode form | Handled. `server/campaign-archive.test.ts`: "refuses %s and writes nothing"; `server/campaigns/export-import.test.ts`: "refuses each bad archive and leaves no folder and no library entry" |
| A4 | A zip bomb | Handled. `server/campaign-archive.test.ts`: "refuses %s and writes nothing"; `server/campaigns/export-import.test.ts`: "refuses each bad archive and leaves no folder and no library entry" |
| A5 | A missing or unknown manifest format, or a newer schema | Handled. `server/campaign-archive.test.ts`: "refuses %s and writes nothing"; `server/campaigns/export-import.test.ts`: "refuses each bad archive and leaves no folder and no library entry" |
| A6 | A backup upload pool file that is missing, misnamed or does not match its hash | Handled: the restore is refused. `server/campaigns/backup.test.ts`: "refuses a restore during a session, or from a damaged pool, and changes nothing"; a name that is not a hash: `server/campaign-archive.test.ts`: "refuses %s and writes nothing" |
| A7 | A half-extracted campaign after a failure | Handled. `server/campaign-archive.test.ts`: "refuses %s and writes nothing"; `server/campaigns/export-import.test.ts`: "refuses each bad archive and leaves no folder and no library entry" |
| A8 | An imported campaign, or a campaign without a library entry restored from its backups, runs its pack code | Handled. `server/campaigns/export-import.test.ts`: "makes a second campaign: new id, same content, pack code unconfirmed"; `server/campaigns/backup.test.ts`: "lists the backups of a removed campaign, restores and deletes them" (added unconfirmed). Restore in place and rebuilding a lost folder keep the entry's answer: the backup is of that campaign's own folder |
| A9 | `.pack-confirmed` travels in an export: it hands out this installation id, which would let a folder made by someone else skip the question on this computer | Handled. `server/campaigns/export-import.test.ts`: "makes a second campaign: new id, same content, pack code unconfirmed"; the writer shared with backups leaves it out |
| A10 | A device or the LAN reaches backup, restore, export or import | Handled. `server/campaigns/backup.test.ts`: "no table device and no LAN request reaches a backup"; `server/campaigns/export-import.test.ts`: "no table device and no LAN request reaches export or import" |
| A11 | An export hands the recipient every GM secret | Accepted: that is what an export is for |
| A12 | A manifest's upload paths or campaign id are used to build a path outside | Handled: upload paths are checked like zip entries (`server/campaign-archive.test.ts`: "refuses %s and writes nothing"). A backup folder is named only by a campaign id, and a manifest naming another campaign is refused (`server/campaigns/backup.test.ts`: "refuses a restore during a session, or from a damaged pool, and changes nothing") |

## Pack code

| # | Threat | Answer |
| --- | --- | --- |
| P1 | A folder from someone else runs code on open | Handled. `server/campaigns/pack-confirmation.test.ts`: "opens an unconfirmed campaign without running its pack, then runs it once confirmed"; `server/campaigns/pack-confirmation.test.ts`: "counts a folder this installation marked as confirmed, and asks for one marked by another" |
| P2 | Locate points a confirmed campaign at another folder with the same id, whose pack then runs unasked | Handled. `server/campaigns/pack-confirmation.test.ts`: "asks again when a confirmed campaign is located elsewhere, unless this computer marked that folder" |
| P3 | Confirmed pack code does anything the GM can do | Accepted for 0.x and the 1.0 betas: the code is not sandboxed (ADR-032), and the question tells the GM to allow it only from someone they trust, since it can access their files. A sandbox is to be decided again before v1.0.0 |
| P4 | A confirmed pack is edited later and runs without a new question | Accepted: whoever can edit the folder already has the GM's files |
| P5 | A pack error shows file names or code to a device | Handled. `packages/drawing/test/pack.test.ts`: "keeps the file path and the original message out of the error a caller may forward" |
| P6 | A drawing carries script and runs when the SVG is opened as a page | Handled. `server/maps/drawn.test.ts`: "may load and run nothing, and cannot be framed" |

## Note Markdown and other text

| # | Threat | Answer |
| --- | --- | --- |
| M1 | Markup or script in a note runs in the console | Handled. `apps/desktop/renderer/test/NotePreview.test.tsx`: "shows markup as the text it is"; the console page allows only its own scripts |
| M2 | Markup in a handout runs on a device | Handled. `packages/ui/test/handout-document.test.tsx`: "inserts text as text: markup appears exactly as written" |
| M3 | A note reaches a device | Handled. Notes are in no snapshot and their routes are the GM only: `server/campaigns/secret-gate.test.ts`: "no device but the GM learns the campaign name or the folder path" |

## The GM's computer

| # | Threat | Answer |
| --- | --- | --- |
| G1 | A page in the console reaches Node, or another origin drives the app | Handled: sandboxed, isolated windows with no popups. The desktop smoke test checks the console's isolation, and `apps/desktop/test/electron/security.test.ts`: "rejects a missing, foreign or opaque sender"; `apps/desktop/test/electron/security.test.ts`: "rejects another host, port or scheme" |
| G2 | Another program or user on the GM's computer calls the loopback listener and is the GM | Accepted: a program running there can already read the campaign files (ADR-024) |
| G3 | An environment variable redirects the app to another page or data folder | Accepted: whoever sets it already controls the account |
| G4 | The TV window is on loopback, so its page has the GM's rights | Accepted: it loads only the app's own table pages, which insert text as text, and has no bridge to the desktop app |
| G5 | The update check, the app's one outbound request (to GitHub, once per start), shows the GM's address, the app version and a random id of the installation that electron-updater keeps and sends | Accepted (ADR-040): no campaign data is sent, and the GM can turn it off. `apps/desktop/test/electron/updates.test.ts`: "makes no request with the setting off, which is kept for the next start" |
| G6 | A forged release installs code on Windows or Linux, where installers are unsigned | Accepted until signing: the download is over HTTPS from the project's own releases, checked against the release's hash, and publishing a release is by hand (ADR-040). Answered for macOS, where the app replaces its own bundle (ADR-040, amendment of 2026-12-09): each update is also checked against an Ed25519 signature made with the project's own key, so a forged release on a stolen account is not installed. `apps/desktop/test/electron/mac-update.test.ts`: "verifyUpdate" and "leaves nothing behind for a bad signature, another key or a wrong checksum"; `scripts/release-assets.test.mjs` refuses a release whose zip has no valid `.sig` |
| G7 | The update signing key (`UPDATE_SIGNING_KEY`) is stolen or lost | Held as a repository secret, readable only by the installers workflow on `beta` and `stable`, with a copy kept outside the repository by the GM. Stolen: replace the key and publish a release signed with the new one, which copies on the old key do not accept, so they update by hand once. Lost: the same, since a new key cannot be introduced from inside the app (ADR-040) |
