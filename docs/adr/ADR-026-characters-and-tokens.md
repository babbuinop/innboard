# ADR-026: Characters and tokens (release 0.4)

**Status:** Accepted

## Context

Release 0.4 puts tokens on the map: a `TokenDefinition` with N numbered `TokenInstance` rows (ADR-018), the player characters (PCs) that phones hold, and the rule that a phone moves only its own PC. The specification ties characters and token definitions to a campaign, but campaigns arrive in releases 0.6 to 0.9. The same problem was solved for devices (ADR-023) and maps (ADR-025).

## Decision

- **Installation-level for now.** `Character` and `TokenDefinition` have a nullable `campaignId` with no placeholder campaign. The studio (0.6) attaches them to the first campaign in a migration. Decided with the user at the start of 0.4.
- **A minimal `Character`**: a name (1 to 60 characters). Player link, avatar, description and ruleset data stay out until the studio and content releases; the model leaves room for them.
- **A character owns exactly one PC definition**, created with it in one transaction (`characterId` set, a glyph from the first letter, a colour from a fixed palette). Renaming the character renames the definition; the GM may change the glyph and colour; a PC definition is never deleted on its own, only with its character. Deleting a character deletes its definition and instances and frees the phone that held it.
- **A phone holds at most one character, and a character is held by at most one phone.** `Device.characterId` is nullable, with a partial unique index (`character_id` where not null): the database refuses a second holder, so a race between two phones cannot give both the same PC (`CHARACTER_TAKEN`). The character is released when the device is disconnected, when the character is deleted, or on request.
- **Numbers never come back.** The definition keeps a counter (`nextNumber`); deleting "Goblin 4" does not let the next one be "Goblin 4".
- **A PC has at most one instance per map**, and `count` for a PC is 1. Other definitions take `count` up to 20 per request and 200 instances per map. Several instances placed in one request occupy consecutive squares in reading order from the given one, and the request is refused whole if they would leave the grid.
- **Position is a grid square.** A move outside the grid is refused. Recalibrating a map clamps its tokens into the new grid (as areas are clipped), and deleting a map or a definition deletes its instances.
- **Who may move what** (the actor always comes from the session, never from the request):
  - the GM: any instance;
  - an `INTERACTIVE` tablet: only a **visible** instance on the active map whose definition belongs to a character (from 0.7.1, [ADR-034](ADR-034-tablet-moves-pcs-and-closes-its-handout.md); any visible instance before);
  - a `PLAYER` phone: only the visible instance on the active map whose definition's character is the one its device holds;
  - a `DISPLAY` and a waiting device: nothing.

  A hidden instance, one on another map and one that does not exist give a non-GM the same `NOT_FOUND`. For a phone, a visible instance that is not its own (and for the tablet, one that is not a PC) is `FORBIDDEN`: it is already on its screen, so nothing is revealed.
- **What the table receives** is an anonymous list: for each visible instance on the active map, an id, a label, a glyph, a colour, the square and, for a phone, `own`. Never a definition id, a character id, a number, a hidden instance or a count of them. The label is "name number" for non-PC definitions and the name alone for a PC; the GM chooses names knowing a visible token's name is shown. **The table's number is not the stored one:** it counts only the visible copies of that definition on the active map (1, 2, 3, in placement order), because a stored "Goblin 3" would tell the players that two others exist, hidden, on another map, or deleted. The GM view keeps the stable numbers.
- **Moves travel on Socket.IO** (`map.token.move`, acknowledged) and the result reaches everyone through the normal filtered snapshot, not through a separate `map.token.moved` broadcast, so every device receives only its own view. The GM console moves tokens by REST (`PATCH /map-tokens/:id`). The socket applies its own limit on moves (a few per second per socket) on top of the client throttle.
- **Per-character QR codes** are in-memory single-use tokens like the tablet's (five minutes, one outstanding per character, a new one replaces it). Scanning opens `/join?t=…`; redeeming it assigns the device as a `PLAYER` and gives it that character in one step. If the character is taken, the answer is `CHARACTER_TAKEN` and the token is not spent.
- **The phone's picker** reads a `characters` module of the snapshot: the characters with a `taken` flag, and the one the phone holds. It never says which device holds which.

## Consequences

- The studio's migration in 0.6 attaches characters and token definitions to the first campaign, as it does maps.
- Hit points, initiative and dice are still not here (ADR-018). The Encounter module will reference instances.
- Image tokens (`assetId`) and aura radius from the specification are deferred: a glyph and a colour are enough to play, and an image needs the handout work in 0.5.
- The GM sees which phone holds which character; a phone never does.
- A dropped token stays on the square it was dropped on until the server's picture agrees, or says no (the acknowledgement of the move returns `false` and the token goes back), or five seconds pass. Nothing is shown as moved that the server did not accept for longer than that.
- A token is shown or hidden by **its own flag**. A hidden area covers the picture, not the tokens standing on it, and a visible token drawn on a covered square is drawn above the cover. One mechanism per kind of secret keeps the rule easy to state to a GM; hiding a token and hiding an area are two separate acts.

## What building it showed (release 0.4)

- **A table that uses no characters must still show its phones the map.** The first version put the character picker in front of every phone, "nobody to play yet" included, and four older WebKit tests failed on it on every run. The picker now takes over a phone's screen only while there is at least one character and the phone holds none.
- **The database is the last guard against two phones taking one character.** The application checks first, and the unique index on `devices.character_id` catches two requests that pass the check together; the repository turns that violation into `CHARACTER_TAKEN`. Both layers have a test that fails without the other's help (a store without the index, and a real database).
- **A generated migration is not trusted until it has run on data.** Drizzle rebuilt the `devices` table and copied a column that the old table did not have, which would have failed on the GM's own database (the one that already holds devices). The copy now supplies `NULL`, and `upgrade.test.ts` upgrades a database that holds devices.
- **Order by insertion, not by a random id.** Two characters made in the same millisecond tied on `created_at`, and a UUID tiebreak made the list order random. Lists order by `created_at` then `rowid`.
- **The strict contracts are the proof, not the filter alone.** `tableTokenSchema`, `pickerCharactersModuleSchema` and `moveTokenMessageSchema` are `.strict()`: a definition id, a character link, a hidden flag, a holder, or a forged `characterId` in a move fails a test instead of being quietly ignored.
- **A number is a secret too.** The first version sent the stored instance number in the table's label, so "Goblin 3" on its own revealed that Goblin 1 and 2 existed. A review caught it, not the secret search, because that searched for names and ids and never for a count. The table now numbers the copies it can see, and a test hides some copies and reveals one.
- **A palette colour follows what is in use, not how many exist.** Choosing by the count gave a new character the colour of one still on the map after a deletion; it now takes the first palette colour no PC token uses.
- **Where the proof lives for a hidden token:** the application filter (secret search), the strict contracts, the server (every non-GM device's received payloads searched, and the same answer for hidden, missing and other-map tokens), and the browser, which reads the pixels a real WebKit drew and fails with the exact colour (`wanted 10,90,200, saw 34,221,34`) when the server is made to leak.
