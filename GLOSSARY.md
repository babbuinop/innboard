# InnBoard

A local-first application for running a tabletop RPG session: the game master (GM) prepares on a desktop computer, and at the table a tablet, a TV and the players' phones show the shared state.

## Language

**Installation**:
One copy of InnBoard on the GM's computer. The devices and the campaign library belong to the installation; everything a campaign is made of belongs to the campaign.
_Avoid_: workspace, account

**GM**:
The person running the game, and the only one who sees everything. The GM console is reached from the GM's own computer or with the GM key.
_Avoid_: DM, admin, host

**Campaign**:
A long-running story with its own characters, maps, tokens, handouts and sessions. A campaign is a self-contained folder: moving or copying the folder moves or copies the whole campaign, including where the last evening ended.
_Avoid_: game, adventure

**Archived campaign**:
A campaign the GM has put aside without removing it. It sits in the library's collapsed Archived list and can only be unarchived; it cannot be opened or played until then. The application never deletes a campaign's folder.
_Avoid_: deleted campaign

**Open campaign**:
The one campaign the GM console is working on. A session always plays the open campaign, and it cannot change while a session runs.
_Avoid_: current campaign, active campaign, loaded campaign

**Session**:
One game evening: the time the table is open. Start session opens the table, End session closes it. Nothing is planned ahead: Start session creates the session's record (its start, and its end when the GM ends it). The same word is never used for a device's cookie.
_Avoid_: device session, login, game night

**Planning**:
The time outside a session, when only the GM's computer can reach the application. The GM prepares in the studio. The console's **Planning** mode takes its name from it: its screens for everything that is not live (the campaign library, the open campaign, the studio, settings), which stay reachable while a session runs.
_Avoid_: offline mode, prep mode

**Session mode**:
The console's other mode, for the session that is live: the map on the table in the whole window, the session controls, and the panes. Planning stays reachable from it without ending the session.
_Avoid_: DM screen, play mode, live view

**Pane** and **dock**:
A pane is one of Session mode's floating windows over the map (Table, Tokens and PCs, Handouts, Devices): moved, resized, and opened several at once; where they are is kept between evenings, by the application. The dock is the row of buttons that shows or hides them.
_Avoid_: panel, drawer, sidebar, toolbar

**Player view**:
The GM's look, on the console only, at a map as the players see it: the map on the table in Session mode, any map in the studio's map editor (where the button reads _Players' view_). It changes nothing on any other screen.
_Avoid_: preview, player mode

**Studio**:
The GM console's screens for preparing the open campaign: the campaign manager, notes, characters, maps, tokens and handouts. It is reachable in planning and stays available while a session runs.
_Avoid_: editor, planning dashboard, prep screen

**Campaign library**:
The list of campaigns the GM console knows, wherever their folders are. Removing a campaign from the library forgets where it is and never deletes it.
_Avoid_: campaign list, recent campaigns

**Demo campaign**:
The fictional campaign that ships with InnBoard, in English and Italian, for a new GM to explore the app and for the checks done by hand. **Try the demo campaign** makes a fresh copy, which from then on is an ordinary campaign.
_Avoid_: sample campaign, tutorial, example campaign

**Table**:
Everything the players see during a session: the shared screens and the phones.
_Avoid_: game view, player side

**Device**:
A browser that has joined the table, recognised by its cookie and assigned a class by the GM. A screen opened on the GM's own computer, such as a TV extending the console's display, is the GM's and needs no pairing.
_Avoid_: client, terminal, session

**Device class**:
What a device is allowed to be and do: interactive (tablet), player (phone) or display (TV). A device is never the GM by assignment.
_Avoid_: role, type

**Waiting list**:
The devices that have joined but have no class yet, shown to the GM with their short ID.
_Avoid_: queue, pending devices

**Short ID**:
Four unambiguous characters shown on a waiting device, so the GM can tell which physical device is which.
_Avoid_: code, PIN

**Label**:
An optional name the GM gives a device, such as "TV soggiorno", so two screens of the same kind can be told apart. It is never an identifier: the short ID is.
_Avoid_: nickname, device name

**Disconnect**:
The GM's action that makes the table forget a device. If it comes back, it joins again as a new device on the waiting list.
_Avoid_: revoke, kick, ban

**GM key**:
The secret that lets another browser act as the GM. It is generated at every start and never reaches a table device.
_Avoid_: password

**Tablet code**:
The single-use QR code that turns the device scanning it into the interactive tablet. It expires after five minutes.
_Avoid_: join link

**Local code**:
The single-use code behind Open TV window: the console asks for it and the desktop app hands it to the window it opens on the GM's own computer, which becomes a TV with no pairing. It lasts one minute, works only from that computer, and is never in a URL.
_Avoid_: TV code, join link

**View**:
The screen a page asks to open: GM console, interactive, display, player or join. A device's class decides which views it may open.
_Avoid_: page, mode

**Snapshot**:
The part of the table state that one device is allowed to see, sent whole on connect and again whenever it changes.
_Avoid_: state, sync

**Curtain**:
The GM console's instant cover, for when a TV is mirroring the GM's screen.
_Avoid_: blackout, privacy screen

## Maps

**Map**:
One picture the table can show, with its grid and its areas. It belongs to exactly one dungeon. An **image map** is a picture the GM uploaded; a **drawn map** is produced by the campaign's drawing code.
_Avoid_: level, floor, scene

**Drawing** and **pack code**:
Pack code is the code a campaign folder carries, as trusted as the GM's own files; it runs only on the GM's computer and never reaches a device. A drawing is the part of the pack code that produces one drawn map, already cut to what each device class may see. A drawing backs at most one map.

**Broken map**:
A drawn map whose pack did not load, or whose drawing is missing or throws. The campaign still opens. The GM sees it marked, with the translated error `DRAWING_UNAVAILABLE`; the table sees only "map not available", never a reason, path or drawing id.
_Avoid_: script, plugin, procedural map

**Overlay**:
An element of a drawn map that the GM switches on or off, such as a barricade or an opened gate. While off it does not exist for the table.
_Avoid_: reveal, layer, feature

**Display options**:
The GM's switches for what a drawn map shows besides its rooms: the grid, the coordinates and the lighting.
_Avoid_: settings, view options

**Dungeon**:
A named, ordered group of maps for one place. The place need not be a dungeon: a city or a region is a dungeon too. The GM's writing about the place is a location **note**, which links its dungeon.
_Avoid_: location (that is the note), adventure

**Name** and **caption**:
A map's name is for the GM only, because it may spoil. Its caption is the title the table sees.
_Avoid_: title

**Active map**:
The one map the whole table shows. The first map ever created becomes active by itself; the active map cannot be deleted, and the GM can switch it at any time.
_Avoid_: current map

**Area**:
A named part of a map, hidden by default. On an image map it is a rectangle of grid squares; on a drawn map it is a room whose shape the drawing decides.
_Avoid_: zone, room, region

**Cover**:
The opaque rectangle that hides a hidden area of an image map from the table. It shows where, never what. A drawn map needs no cover: its hidden areas are drawn as solid wall, so the table cannot tell where they are.
_Avoid_: fog

**Reveal**:
The GM's action that makes a hidden area visible. It is an action, never a thing on the map: what the GM switches on is an overlay.
_Avoid_: uncover

**Player version**:
An image of the same size as the map with its secrets erased. When one exists, the table receives only that image; without it the table receives the original file.
_Avoid_: censored copy

**Grid calibration**:
The square size and origin that map a picture's pixels to grid squares. A drawn map starts from the drawing's own grid; the GM may still adjust it, which changes how tokens snap and how big they are, never the drawing.
_Avoid_: grid setup

## Characters and tokens

**Character**:
A player character. For now it is only a name, and it always comes with a token of its own.
_Avoid_: PC sheet

**Character sheet**:
The ruleset data a player brings for a Character (abilities, class, equipment). It belongs to a Character but is not the Character: the name, portrait and token stay the Character's own.
_Avoid_: PC sheet, character (for the sheet)

**Token**:
One numbered disc on a map, such as Goblin 3.
_Avoid_: piece, miniature, counter

**Token definition**:
What identical tokens share: a name, a glyph and a colour. Four goblins are one definition and four tokens.
_Avoid_: token type, template

**Place**:
The GM putting one or more tokens of a definition on a map. Without a chosen square, on a drawn map they go on the drawing's spawn square; the studio's **+1** takes the first square with no token on it. The studio calls each token placed from a definition a **copy**.
_Avoid_: spawn (as the action), drop

**Take off**:
The GM removing one token from a map: by dragging it off the map, in Session mode and in the studio's map editor, or with the editor's remove button. Its number is not given to another.
_Avoid_: delete (that is the definition's), kill

**Spawn square**:
The square a drawing proposes for new tokens, in the drawing's own grid. After the GM calibrates the grid it means the square holding the same spot of the picture, kept inside the grid.
_Avoid_: start square

**Hidden token**:
A token only the GM sees. The table cannot tell that it exists, or how many there are.
_Avoid_: invisible token

**Hold** and **Free**:
A phone holds at most one character, and a character is held by at most one phone. The GM can free a held character. Each campaign remembers its own holds, so switching to another campaign and back puts every phone back on the character it held.
_Avoid_: claim, own, assign

**Character code**:
The single-use QR code that makes the device scanning it a phone holding that character. It expires after five minutes.
_Avoid_: player link

**Phone**:
A device of the player class. A **player** is the person at the table, which the application does not model.
_Avoid_: mobile, client

## Handouts

**Handout**:
A document the GM prepares in advance and can give to the table, such as a letter, an NPC card or a picture. It belongs to a campaign.
_Avoid_: entry, document, material

**Publish**, **Archive** and **Unarchive**:
A handout reaches the table only while it is published; publishing is the moment of the reveal. Archiving takes it off every phone and screen at once and puts it away; unarchiving brings it back as a draft. **Unpublish**, on the studio's board, is archive then unarchive in one tap: off every phone and screen, and a draft again.
_Avoid_: release, hide, delete

**Grant** and **Revoke**:
The GM giving a handout to a character, or taking it back. A granted handout reaches whichever phone holds that character, and only while it is published. Grants can be prepared on a draft.
_Avoid_: send, share, withdraw

**Show** and **Back to the map**:
The GM putting one published handout on a screen, in front of the map, and taking it off again. The table can also take it off the tablet, never off a TV, and never put one on. The tablet shows at most one handout, and each TV shows its own, independently of the other TVs. Phones are never affected.
_Avoid_: cast, display, project

**Screen** and **target**:
A screen is where a handout can be shown: the **tablet** (every tablet shares one) or one **TV**. Its target is how the server names it: `interactive` for the tablet, or the TV's device id. A screen is not a phone, and a phone is never a target.
_Avoid_: monitor, output, display device (for the TV, use TV)

**New** (handout):
A handout that reached a phone while it was already playing that character, and has not been read there. What the character held when the phone opened or took it is never new.
_Avoid_: unseen

**Handout banner**:
What announces a new handout on a phone instead of opening it, with **Read** and **Later**. It names the newest one not yet read or put off. **Later** puts the handouts off: they stay new, and are no longer announced. Not the Stage's caption **banner**.
_Avoid_: popup, notification, toast

**Stage**:
What a TV and the tablet show: the map, its caption, and a shown handout as a card with the map behind it. On the TV the whole map with nothing to press; the tablet is the same with hands on it (pan, pinch, drag the PCs' tokens, **Whole map**, and **Undo** for a few seconds after a move made there).
_Avoid_: presentation, kiosk

**Idle screen**:
What a TV and the tablet show with no map on the table: the generic join QR code, "Scan to join", the table's address and the names of the characters no phone holds yet, each with its portrait when it has one.
_Avoid_: lobby, waiting room, screensaver

**Title card** and **banner**:
The two forms of a caption on the Stage. A map just put out is announced by its title card, large and over the dimmed map, which then settles into the banner across the top.
_Avoid_: splash, header

**Closing card**:
What a TV and the tablet show once the GM ends the session, "Until next time", until the next session or until its window is closed. A connection that only drops never brings it up.
_Avoid_: goodbye screen, end screen

**Portrait**:
The picture the GM gives a character in the studio. The phone shows it in place of the initial, and the Idle screen shows it next to the character's name; the Stage and the map tokens do not.
_Avoid_: avatar, profile picture

**GM notes**:
What only the GM reads about a handout, such as where its text comes from.
_Avoid_: DM note, source, private description

## Notes

**Note**:
One thing the GM writes down to plan a campaign, such as an NPC, an item, an enemy or a session script: one note per thing. Notes are the GM's alone and never reach the table; giving something to the table is a handout's job.
_Avoid_: entry, page, document, content item

**Kind**:
What a note is about (NPC, item, location, enemy, session script, key moment, or a free note), which decides the template it starts from.
_Avoid_: type, category

**Key moment**:
A note that marks a turning point of the story, past or planned, with an in-world date written freely and a place in the story's order, which the GM can lock so it isn't moved by accident. It can be started from any note, which it then links.
_Avoid_: event (that word is the system's), milestone

**Timeline**:
The key moments of a campaign in story order.
_Avoid_: history, chronology

**Campaign manager**:
The studio's home screen: the open campaign's notes in their folders, the graph of how notes, maps and handouts link, the timeline and the session scripts, all at a glance. Not the **campaign library**, which lists campaigns.
_Avoid_: dashboard, hub, overview

**Link**:
A reference from a note to another note, written by its name in double brackets.
_Avoid_: reference, relation

**Session script**:
A note that plans part of the story as scenes. The scenes are written in an order but may be played in any order. It belongs to the campaign, never to a session: an evening may end partway through one, and the next evening carries on from there or in the next script.
_Avoid_: script (alone: that word is the pack's), adventure, chapter

**Scene**:
One step of a session script, linking what it needs, such as the maps and handouts. The GM may mark a scene **played** to remember where the story is; nothing requires it.
_Avoid_: beat, encounter, map

**Session notes**:
What the GM writes on a session's record about what happened that evening, such as a deal a character struck. Not a handout's **GM notes**.
_Avoid_: log, recap, journal

## Backups and export

**Backup**:
A saved copy of a campaign at one moment, kept by the installation outside the campaign's folder. It keeps the campaign's identity: restoring it replaces the campaign in place (or rebuilds a campaign whose folder is lost) and never makes a second campaign. Made when the GM ends a session, on demand, or before a newer release migrates the campaign. Backups of one campaign share their uploads, so a backup alone is not a portable file: to carry a campaign elsewhere, export it.
_Avoid_: snapshot, save, archive

**Restore**:
To bring a campaign back to the state saved in a backup, after taking a backup of the state it replaces. Used only for backups; an archived campaign is unarchived, not restored.
_Avoid_: roll back, revert

**Orphan backups**:
Backups of a campaign the library no longer has. Restoring one rebuilds the campaign in an empty folder and adds it back; as for a lost folder, there is no state to back up first.
_Avoid_: stray backups

**Export** and **import**:
To export is to pack a campaign into one file to hand to someone or keep elsewhere. To import is to make a **new** campaign from such a file, with its own identity, even when the original is already in the library. An imported campaign's pack code stays off until the GM trusts it.
_Avoid_: share, duplicate, clone

## Merlin and the tour

**Merlin**:
The GM's AI assistant, as the GM meets it: one helper, shown as a small magician's hat, however many parts work behind it. GM-only, off until the GM turns it on, and it only proposes. Before it can answer anything it still lives in the console's corner and guides the tour.
_Avoid_: AI, bot, the assistant (in what the GM reads)

**Tour**:
Merlin's guided walk through the GM console, on a copy of the demo campaign: fixed steps in the console's language, with no AI behind them. It starts by itself the first time a demo copy is opened and can be replayed; the GM can skip it at any step. Other surfaces are named, not driven.
_Avoid_: tutorial, onboarding, walkthrough

## Sharing the project

**Public branch**:
One of the three branches, `dev`, `beta` and `stable`, that are generated from the private `master` and are the only ones ever sent to a remote. `dev` takes every publish, `beta` every beta release, `stable` only releases the GM declares stable.
_Avoid_: release branch, mirror

**Topic branch**:
A contributor's branch for one change, started from `dev` and sent to the remote for review.
_Avoid_: fork, feature fork

**Port** and **landed**:
To port a change is to apply a contributor's commits to `master` as patches, keeping them as author. Once ported, the change is landed, and its pull request is closed without being merged.
_Avoid_: merge (a pull request is never merged), cherry-pick

**Beta**:
A public release not yet declared stable (`v1.0.0-beta.n`, or `v1.0.0-beta.n.m` for a story held back from milestone `n`). Every 1.x release is a beta until the GM declares one stable.
_Avoid_: preview, prerelease

**Update**:
A newer release replacing the installed application on the GM's computer. It never touches the installation's data; the first time a newer release opens a campaign it backs the campaign up first.
_Avoid_: upgrade (a campaign's schema is migrated, the application is updated), patch

**Landing page**:
The public web page a visitor reaches first: what the product is, its download links and how to open it the first time. The source code is one link away, never the first thing shown.
_Avoid_: website, homepage, repo page

## Building the product

**User story**:
The unit of work: one change a GM or a player can see, with its ID in the backlog (`E18-US03`). It is finished only when it meets the Definition of Done; a ticket is an optional technical step inside it.
_Avoid_: feature, ticket (for the whole change), task
