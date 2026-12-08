# InnBoard
# Domain Model
**Document:** `DOMAIN_MODEL.md`  
**Revision:** 2026-11-27 (specification revision, not a product release; ADR-027)  
**Status:** Initial Specification, amended with field experience from an earlier engine  
**Language:** English  
**Database:** SQLite  
**ORM:** Drizzle ORM  
**Runtime:** Node.js / TypeScript

> **Design, not inventory.** This is the target model. A type, enum or error code appears in the code only when something uses it (`SessionId`, `PlayerId`, `SessionStatus`, `DeviceRole` and the codes `CAMPAIGN_NOT_FOUND` and `PERMISSION_DENIED` do not yet). The word **session** means a game session, the time the table is open; a device is recognised by its cookie and has no "session" of its own. `MapSource` `DRAWING` and `GameMap.drawingRef` are the one exception: they are in the database schema, where removing a column costs a migration on a real installation, and drawn maps arrive in release 0.7. See `GLOSSARY.md`.

> **Changes from 1.0**
>
> - Product renamed from "Chronicle" to **InnBoard**.
> - Release 0.2: devices belong to the installation, not a campaign (§21, ADR-023).
> - Release 0.3: maps are levels of dungeons, installation-level until campaigns exist; typed grid columns, a player-facing `caption`, one active map, anonymous covers for hidden areas (§15, ADR-025).
> - Release 0.4: characters and token definitions are installation-level too; a character owns exactly one PC token definition; a phone holds at most one character and a character is held by at most one phone (from release 0.6 per campaign, in `character_holds`, §21.2a); numbers of token instances are never reused (§10, §21, §34, ADR-026).
> - Release 0.6: a campaign is a folder with its own database and files; the installation keeps the devices and the **campaign library**; one campaign is open at a time; holds and shown handouts belong to the campaign (§5, §19.3, §20.3, §21, ADR-030, ADR-023 amended).
> - `DeviceRole` gains `INTERACTIVE`; `DeviceStatus` is `WAITING | ASSIGNED | REVOKED`; the `Device` entity follows the join waiting list instead of pairing codes (§3.5, §3.6, §21, ADR-014, ADR-017).
> - Maps have a `MapSource` (`IMAGE` or `DRAWING`), an optional player version, and **map areas** for reveal (§3.14, §15).
> - Tokens are a v1 entity: `TokenDefinition` plus numbered `TokenInstance` (§34, ADR-018).
> - Permission matrix covers the interactive tablet and token movement; a player's character comes from the device (§28).
> - New implementation rules on secret filtering (§36, §37).

---

# 1. Purpose and Scope

This document defines InnBoard's core domain model.

It establishes the canonical definitions for:

- Domain entities.
- Entity relationships.
- TypeScript interfaces.
- Database tables and constraints.
- Enumerations.
- Validation rules.
- Content ownership and visibility.
- Device authorization.
- Session lifecycle.
- Map data structures.
- Asset management.
- Domain events.
- Localization preferences.
- Future synchronization compatibility.

This document is intended to be the authoritative reference for the implementation of the domain layer.

Developers and AI coding agents must not independently invent alternative entity structures or duplicate existing domain concepts.

If a requirement cannot be represented by the current model, the model must be explicitly updated before implementation.

## 1.1 Design Principles

1. The domain must remain independent of React, Electron, Fastify, and PixiJS.
2. All persistent entities must have stable identifiers.
3. Campaign data must remain independent of the selected application language.
4. Permissions must be enforced by the backend.
5. Domain events must contain language-independent data.
6. The database must support local-first operation.
7. The model must remain extensible for future cloud synchronization.
8. Ruleset-specific data must not contaminate the generic domain model.
9. Large binary assets must not be stored directly in relational tables.
10. Deletion and archival must have explicit semantics.

---

# 2. Naming Conventions

## 2.1 General Conventions

| Element | Convention | Example |
|---|---|---|
| TypeScript interfaces | PascalCase | `Campaign` |
| TypeScript types | PascalCase | `CampaignStatus` |
| TypeScript functions | camelCase | `createCampaign` |
| Database tables | snake_case, plural | `campaigns` |
| Database columns | snake_case | `created_at` |
| Enum values | UPPER_SNAKE_CASE | `ACTIVE` |
| Domain events | dot notation | `campaign.created` |
| API identifiers | UUID strings | `campaignId` |

## 2.2 Identifier Strategy

All persistent domain entities use UUID v4 identifiers.

```ts
type UUID = string;

type EntityId = UUID;
type CampaignId = EntityId;
type SessionId = EntityId;
type PlayerId = EntityId;
type CharacterId = EntityId;
type NPCId = EntityId;
type ItemId = EntityId;
type LocationId = EntityId;
type MapId = EntityId;
type MapLayerId = EntityId;
type HandoutId = EntityId;
type AssetId = EntityId;
type DeviceId = EntityId;
type DisplayId = EntityId;
```

IDs must be generated by the application, not by the UI.

Use UUID strings consistently across SQLite, API contracts, and domain objects.

## 2.3 Common Entity Fields

All persistent entities should include:

```ts
interface BaseEntity {
  id: UUID;
  createdAt: string;
  updatedAt: string;
}
```

The timestamps use ISO 8601 UTC strings at the application boundary.

The database stores timestamps as integer Unix milliseconds.

Entities that support soft deletion additionally include:

```ts
interface SoftDeletableEntity {
  deletedAt: string | null;
}
```

Not every entity should support soft deletion. The relevant tables are specified individually.

---

# 3. Enumerations

All enum values must be stable and language-independent.

Never use translated UI strings as enum values.

## 3.1 CampaignStatus

```ts
type CampaignStatus =
  | "ACTIVE"
  | "ARCHIVED";
```

## 3.2 SessionStatus

```ts
type SessionStatus =
  | "ACTIVE"
  | "COMPLETED";
```

Decided 2026-12-06: nothing is planned ahead, so `PLANNED` and `CANCELLED` are dropped. Start session creates the record as `ACTIVE`; End session makes it `COMPLETED`. A record left `ACTIVE` by a crash is closed when its campaign next opens, with the server's last heartbeat (`last_alive_at`) as its end.

A session can only have one status at a time.

## 3.3 NoteKind

```ts
type NoteKind = "npc" | "item" | "location" | "enemy" | "session-script" | "key-moment" | "free";
```

The kind of a note (§11). It replaces the generic `ContentType` of earlier revisions (ADR-037). The list is fixed; kinds the GM defines come later.

## 3.4 Visibility

```ts
type Visibility =
  | "PRIVATE"
  | "CAMPAIGN"
  | "SESSION"
  | "SHARED";
```

Definitions:

| Value | Meaning |
|---|---|
| PRIVATE | Only the GM can access the content |
| CAMPAIGN | Authorized campaign participants can access it |
| SESSION | Accessible in the context of a specific session |
| SHARED | Explicitly granted to selected recipients |

`PUBLIC` is intentionally excluded from the initial model. Access to a campaign should always require an authorized participant or device.

## 3.5 DeviceRole and DeviceClass

```ts
type DeviceRole =
  | "GM"
  | "INTERACTIVE"
  | "PLAYER"
  | "DISPLAY";

// The classes the GM can assign to a browser device. A device is never GM by assignment:
// the GM console is the desktop app, or a browser holding the GM key.
type DeviceClass = Exclude<DeviceRole, "GM">;
```

| Class | Device | Capabilities |
|---|---|---|
| `INTERACTIVE` | the shared tablet | pan, zoom, drags the PCs' tokens (ADR-034), shows handouts |
| `DISPLAY` | a TV or projector | read-only presentation |
| `PLAYER` | a player's phone | holds one character (PC), moves only its token, receives handouts |

## 3.6 DeviceStatus

```ts
type DeviceStatus =
  | "WAITING"    // opened /join, shown in the GM's waiting list, no access to any content
  | "ASSIGNED"   // the GM assigned a class
  | "REVOKED";   // the GM disconnected the device; it is unknown again at its next request
```

## 3.7 MapLayerType

```ts
type MapLayerType =
  | "BACKGROUND"
  | "TERRAIN"
  | "OBJECTS"
  | "TOKENS"
  | "FOG_OF_WAR"
  | "ANNOTATIONS";
```

## 3.8 AssetType

```ts
type AssetType =
  | "IMAGE"
  | "DOCUMENT"
  | "AUDIO"
  | "VIDEO"
  | "OTHER";
```

## 3.9 HandoutStatus and HandoutContentType

```ts
type HandoutStatus =
  | "DRAFT"      // a new handout; never reaches the table
  | "PUBLISHED"  // reaches the characters it is granted to, and can be shown on a screen
  | "ARCHIVED";  // off every phone and screen, kept in the library

type HandoutContentType =
  | "IMAGE"
  | "DOCUMENT";
```

Transitions: publish (draft → published), archive (draft or published → archived), unarchive (archived → draft). There is no direct unpublish (ADR-028). The content type is fixed at creation.

## 3.10 RulesetStatus

```ts
type RulesetStatus =
  | "AVAILABLE"
  | "DISABLED";
```

## 3.11 DisplayWidgetType

```ts
type DisplayWidgetType =
  | "MAP"
  | "IMAGE"
  | "HANDOUT"
  | "TEXT"
  | "INITIATIVE_TRACKER"
  | "SESSION_INFO"
  | "CUSTOM";
```

## 3.12 SyncOperationType

```ts
type SyncOperationType =
  | "CREATE"
  | "UPDATE"
  | "DELETE";
```

## 3.13 SyncOperationStatus

```ts
type SyncOperationStatus =
  | "PENDING"
  | "SYNCED"
  | "FAILED"
  | "CONFLICT";
```

## 3.14 MapSource

```ts
type MapSource =
  | "IMAGE"     // an uploaded raster image, optionally with a player version
  | "DRAWING";  // a scene produced by campaign-provided drawing code, rendered per viewer class
```

---

# 4. Domain Model Overview

The domain is divided into the following modules.

| Module | Responsibility |
|---|---|
| Campaign | Campaign lifecycle and metadata |
| Session | Session scheduling and lifecycle |
| Player | Campaign participants |
| Character | Player-controlled characters |
| Note | The GM's notes: NPCs, items, locations, enemies, session scripts, key moments |
| Map | Maps, layers, reveal areas, revisions |
| Token | Token definitions and numbered instances |
| Handout | Content shared with players |
| Asset | Files and media |
| Device | LAN connections and authorization |
| Display | Presentation screens and layouts |
| Ruleset | RPG system integration |
| Preferences | Application and device preferences |
| Events | Domain event definitions |
| Synchronization | Future cloud synchronization |

## 4.1 Main Relationships

```mermaid
erDiagram
    CAMPAIGN ||--o{ SESSION : contains
    CAMPAIGN ||--o{ PLAYER : includes
    CAMPAIGN ||--o{ CHARACTER : contains
    PLAYER ||--o{ CHARACTER : controls

    CAMPAIGN ||--o{ NOTE : contains
    CAMPAIGN ||--o{ MAP : contains
    CAMPAIGN ||--o{ HANDOUT : contains

    SESSION ||--o{ MAP : uses

    MAP ||--o{ MAP_LAYER : contains
    MAP ||--o{ MAP_REVISION : records

    HANDOUT ||--o{ HANDOUT_GRANT : grants
    CHARACTER ||--o{ HANDOUT_GRANT : receives

    CHARACTER ||--o| CHARACTER_HOLD : "held through"
    DEVICE ||--o{ CHARACTER_HOLD : "holds (one per campaign)"
    CAMPAIGN ||--o{ DISPLAY : contains

    ASSET ||--o{ CONTENT_ASSET : referenced_by
```

---

# 5. Campaign

A Campaign represents a complete tabletop RPG campaign.

It is the primary organizational container for sessions and campaign content.

## 5.1 TypeScript Interface

```ts
interface Campaign extends BaseEntity {
  name: string;
  description: string | null;
  status: CampaignStatus;

  rulesetId: string | null;

  settings: CampaignSettings;
}

interface CampaignSettings {
  defaultVisibility: Visibility;
  allowPlayerCharacterEditing: boolean;
  defaultLocale: SupportedLocale;
}
```

`defaultLocale` describes the preferred language for campaign-specific presentation in future features. It does not determine the application's interface language.

## 5.2 Database Table: `campaigns`

| Column | Type | Constraints |
|---|---|---|
| id | TEXT | PK |
| name | TEXT | NOT NULL |
| description | TEXT | NULL |
| status | TEXT | NOT NULL |
| ruleset_id | TEXT | NULL |
| settings_json | TEXT | NOT NULL |
| created_at | INTEGER | NOT NULL |
| updated_at | INTEGER | NOT NULL |
| deleted_at | INTEGER | NULL |

## 5.3 Validation

- Name is required.
- Name must contain between 1 and 120 characters.
- Description is optional.
- Description must not exceed 500 characters, trimmed; none or blank is stored as `NULL` (release 0.8).
- Status defaults to `ACTIVE`.
- Settings must conform to `CampaignSettings`.

## 5.4 A Campaign Is a Folder (release 0.6)

ADR-030. Release 0.6 builds only what the studio needs: a campaign is a **name and an id** (release 0.8 adds the **description**, below); `description`, `status`, `rulesetId` and `settings` above stay the target model of release 0.9.

- **The campaign folder** holds its own SQLite database (`campaign.sqlite`), its uploaded files (`assets/`) and, from release 0.7, its pack code. Its database has one `campaign` row (id, name, created and updated times) and every content table: dungeons and maps, areas, the active map, characters, token definitions and tokens, handouts, grants, shown handouts (§19.3) and character holds (§21). These tables lose their `campaign_id` column: the folder is the scope.
- **Pack confirmation (ADR-032):** a library entry has `packConfirmed`. The campaign's pack code is loaded only when it is true; the installation, not the folder, remembers the GM's yes, so a folder copied from another computer asks again. A campaign created here is confirmed; a folder added from elsewhere is not. The column is installation data and never reaches a table device.
- **The installation database** keeps the devices (§21) and the **campaign library**. The installation-level content rows of releases 0.3 to 0.5 are dropped by the upgrade, not moved into a campaign.
- **Identity:** the id lives inside the folder. Two library entries never share an id; a copied folder cannot be added next to its original.
- **Versions:** each campaign database records the schema version that wrote it. A newer one is never opened; an older one is backed up (an automatic backup holding the old schema version) and copied (`campaign.sqlite.bak-<version>`), then migrated when it is opened; if the backup fails the open is refused (`BACKUP_FAILED`) and nothing is migrated (ADR-040). The campaign's migrations are a set of their own, separate from the installation's. *As built:* the version is SQLite's `PRAGMA user_version`, set to the number of campaign migrations after they run; the set lives in `packages/database/campaign-migrations/`.
- **The campaign row** is the table `campaign`, with a `slot` key that is always 1, so the database holds one campaign and never two.
- **One writer:** an open campaign holds a lock file in its folder (`.innboard.lock`, with the process id and the installation's id). A lock held by a live process of another InnBoard refuses the open; a lock whose process is gone is taken over.
- **One open campaign** per installation. Every campaign-scoped service works on the open campaign, and a session plays it (§6). While a session runs it cannot be changed, closed or forgotten.

### Campaign library entry

```ts
type CampaignAvailability = "AVAILABLE" | "MISSING" | "TOO_NEW" | "LOCKED";

interface CampaignLibraryEntry {
  id: CampaignId;           // the id stored inside the folder
  path: string;             // absolute path of the folder
  name: string;             // copied from the folder when last read, so a MISSING entry still has a name
  open: boolean;            // at most one entry; the campaign reopened at start-up
  archived: boolean;        // release 0.8: put away by the GM; can only be unarchived or removed
  lastOpenedAt: string | null;
}
```

`CampaignAvailability` is worked out when the library is read, never stored.

### Database Table: `campaign_library` (installation database)

| Column | Type | Constraints |
|---|---|---|
| id | TEXT | PK |
| path | TEXT | NOT NULL, UNIQUE |
| name | TEXT | NOT NULL, 1–120 characters |
| description | TEXT | NULL; copied from the folder (release 0.8) |
| is_open | INTEGER | NOT NULL, 0 or 1; a partial unique index allows one row with 1 |
| last_opened_at | INTEGER | NULL |
| archived | INTEGER | NOT NULL, 0 or 1, default 0 (release 0.8) |
| created_at | INTEGER | NOT NULL |

**Archive (release 0.8).** Archiving is tidying the GM's list, so the flag is the library entry's `archived` column, not the folder's: it works on an unavailable campaign, a copied folder added to another library arrives unarchived, and unarchiving changes nothing else about the entry. This is the `ARCHIVED` value of `CampaignStatus` (§3.1) as built: the library entry's status, not a field of the campaign. An archived entry is never open: the open campaign cannot be archived (`CAMPAIGN_IS_OPEN`), and open, locate, confirm-pack and rename are refused (`CAMPAIGN_ARCHIVED`). Migration: installation database 0014 (a plain `ADD COLUMN`).

**Description (release 0.8).** The folder's `campaign` row gains a nullable `description` (the truth, so it travels with the folder); the library row copies it whenever the folder is read (open, add, locate, rename), as it copies the name, so an unavailable campaign still shows its last known one. The cap is `CAMPAIGN_DESCRIPTION_MAX` = 500 characters. It is set only on the open campaign, may be cleared, and is GM-only: the `campaign` snapshot slice gives it to the GM and a table device only the id. Migrations: campaign database 0003, installation database 0013 (a plain `ADD COLUMN`, no check: the domain enforces the cap).

It replaces the unused `campaigns` table of the installation database. Forgetting an entry deletes the row and never a file.

Validation: a new campaign's name is trimmed and follows the portable rule (§11.2a), so at most 80 characters (a rename keeps the 120 limit: it moves no folder). Its folder is `<data>/campaigns/<name>/`, without leading dots or dashes; creating it fails if that folder exists (`FOLDER_EXISTS`).

---

# 6. Session

A Session represents a single game evening, created by Start session. Release 0.8 writes its start and end; release 0.9 adds the title, the session notes and browsing (API §13.5).

Each session belongs to exactly one campaign.

## 6.1 TypeScript Interface

```ts
interface GameSession extends BaseEntity {
  campaignId: CampaignId;

  /** The GM's own name for it (at most 80 characters); `null` shows the default "Session N · date". */
  title: string | null;
  /** What happened, in the GM's words (at most 50,000 characters). Saved as the GM types. */
  notes: string;

  status: SessionStatus;

  startedAt: string;
  endedAt: string | null;
}
```

## 6.2 Database Table: `sessions`

| Column | Type | Constraints |
|---|---|---|
| id | TEXT | PK |
| title | TEXT | NULL |
| notes | TEXT | NOT NULL, default `''` |
| status | TEXT | NOT NULL |
| started_at | INTEGER | NOT NULL |
| ended_at | INTEGER | NULL |
| last_alive_at | INTEGER | NOT NULL |
| created_at | INTEGER | NOT NULL |
| updated_at | INTEGER | NOT NULL |

The table lives in the **campaign database** (ADR-030): the folder is the campaign, so there is no `campaign_id`, and nothing is soft-deleted, so no `deleted_at`. `last_alive_at` is written when the session starts and about once a minute while it runs (through the application's clock). It is what a crash leaves: when a campaign opens, a record still `ACTIVE` becomes `COMPLETED` with `ended_at = last_alive_at`. A `CHECK` ties `ended_at` to the status (null exactly while `ACTIVE`). Migration 0006 (release 0.9) added `notes` and dropped the unused `description`.

**N** is not stored: it is the record's position by `started_at` among the campaign's sessions, computed on every read, so deleting one renumbers the later ones. The default name is "Session N · date". The `ACTIVE` session cannot be deleted (`SESSION_ACTIVE`).

## 6.2a Database Table: `scene_marks` (release 0.9)

| Column | Type | Constraints |
|---|---|---|
| script | TEXT | NOT NULL, part of the PK: the session script's note name |
| scene | TEXT | NOT NULL, part of the PK: the scene's `##` heading |
| session_id | TEXT | NOT NULL, FK → `sessions.id`, `ON DELETE CASCADE` |
| marked_at | INTEGER | NOT NULL |

The scenes the GM marked **played** (migration 0007, campaign database). A mark can be set only while a session runs; it can be taken away any time; marking again moves it to the running session. Renaming a script renames its marks; a scene whose heading changes, or a script that is deleted, leaves an orphan mark, which is dropped the next time the campaign opens. Deleting a session deletes its marks. The **current session script** is the one with the most recently set mark; with none, the first by name; with no scripts, none (`currentSessionScript` in the domain). Nothing here requires marking, and nothing reaches a snapshot.

## 6.3 Session Lifecycle

```mermaid
stateDiagram-v2
    [*] --> ACTIVE
    ACTIVE --> COMPLETED
    COMPLETED --> [*]
```

Rules:

- Only one active session per campaign is allowed.
- Starting a session sets `startedAt`.
- Ending a session sets `endedAt`.
- Completed sessions cannot be restarted in the initial release.
- A cancelled session cannot become active.
- An active session must have a corresponding `ActiveSession` record.

## 6.4 Database Constraint

Use a partial unique index to prevent multiple active sessions within a campaign. The campaign database is the campaign (ADR-030), so the index needs no `campaign_id`:

```sql
CREATE UNIQUE INDEX sessions_one_active_idx
ON sessions(status)
WHERE status = 'ACTIVE';
```

---

# 7. Active Session

An ActiveSession represents the runtime state of a currently running session.

It is separate from the persistent session record because runtime state may include temporary UI and presentation information.

## 7.1 TypeScript Interface

```ts
interface ActiveSession extends BaseEntity {
  sessionId: SessionId;

  currentMapId: MapId | null;

  runtimeState: ActiveSessionRuntimeState;
}

interface ActiveSessionRuntimeState {
  currentDisplayLayoutId: string | null;
  initiativeOrder: string[];
  metadata: Record<string, unknown>;
}
```

The initial implementation should keep runtime state minimal.

## 7.2 Database Table: `active_sessions`

| Column | Type | Constraints |
|---|---|---|
| id | TEXT | PK |
| session_id | TEXT | UNIQUE, FK sessions |
| current_map_id | TEXT | NULL |
| runtime_state_json | TEXT | NOT NULL |
| created_at | INTEGER | NOT NULL |
| updated_at | INTEGER | NOT NULL |

The active session record must be removed or archived when the session ends.

---

# 8. Session Notes

Session notes are not an entity of their own: since release 0.9 they are the `notes` field of the session (§6). They are the GM's alone and never enter a snapshot.

---

# 9. Player

A Player represents a participant in a campaign.

Players are campaign-specific in the initial release.

The model does not require online user accounts.

## 9.1 TypeScript Interface

```ts
interface Player extends BaseEntity {
  campaignId: CampaignId;

  displayName: string;

  notes: string | null;

  isActive: boolean;
}
```

## 9.2 Database Table: `players`

| Column | Type | Constraints |
|---|---|---|
| id | TEXT | PK |
| campaign_id | TEXT | FK campaigns |
| display_name | TEXT | NOT NULL |
| notes | TEXT | NULL |
| is_active | INTEGER | NOT NULL |
| created_at | INTEGER | NOT NULL |
| updated_at | INTEGER | NOT NULL |
| deleted_at | INTEGER | NULL |

Rules:

- A player belongs to one campaign.
- A player may control multiple characters.
- A player can be deactivated without deleting their historical data.
- Display names must be unique within a campaign among non-deleted players.

---

# 10. Character

A Character represents a player-controlled entity.

The core character model must remain generic.

Ruleset-specific attributes belong in structured extension data.

**Release 0.4 (ADR-026).** A character is only `id`, `campaignId` (`null` until campaigns exist), `name` (1 to 60 characters) and timestamps. The player link, avatar, description, visibility and `systemData` above arrive with the studio and content releases; the avatar (the portrait, `avatarAssetId`) arrives in release 0.8: the GM uploads, replaces or removes it in the studio, the server crops it square from the middle and scales it to at most 256 px (a PNG), and deleting the character deletes the picture. The campaign database's migration `0005` adds it, with the token definition's `nameOnTv`. Creating a character creates its PC token definition in the same transaction; renaming it renames the token; deleting it deletes the token and every placement and frees the phone that held it. At most 20 characters.

**Release 0.7.1.** Nothing new is stored. The snapshot of a TV or the tablet derives two things (API §22.6): the `name` under a player character's token, which is its definition's name, and the list of characters as `{ name, held }`, where `held` says that a hold of the open campaign names the character (§21.2a). Neither carries an id of a character or of a device. The tablet's tokens also carry `movable`, true for a player character's token (ADR-034): it tells the view what to drag, and the server's check stays the rule.

## 10.1 TypeScript Interface

```ts
interface Character extends BaseEntity {
  campaignId: CampaignId;
  playerId: PlayerId | null;

  name: string;
  description: string | null;

  avatarAssetId: AssetId | null;

  visibility: Visibility;

  systemData: Record<string, unknown>;
}
```

## 10.2 Database Table: `characters`

| Column | Type | Constraints |
|---|---|---|
| id | TEXT | PK |
| campaign_id | TEXT | FK campaigns |
| player_id | TEXT | FK players, NULL |
| name | TEXT | NOT NULL |
| description | TEXT | NULL |
| avatar_asset_id | TEXT | FK assets, NULL |
| visibility | TEXT | NOT NULL |
| system_data_json | TEXT | NOT NULL |
| created_at | INTEGER | NOT NULL |
| updated_at | INTEGER | NOT NULL |
| deleted_at | INTEGER | NULL |

The `system_data_json` field is validated by the selected ruleset module.

The generic application must not assume a specific character schema.

---

# 11. Note

A note is something the GM writes about the campaign: an NPC, an item, a location, an enemy, a session script, a key moment, or anything else. Decisions: ADR-037; spec: `docs/specs/0.9-campaign-notes.md`. This section replaces the former NPC, Item, Location and content-link sections (§11 to §14): the generic `ContentType` and the per-type tables are gone.

## 11.1 What a Note Is

A note is **one Markdown file** with YAML frontmatter, under the campaign folder's `notes/` (§5.4), in any subfolders the GM makes. The files are the source of truth: there is no table, and nothing about a note enters any snapshot. Notes are the GM's alone.

```ts
type NoteKind =
  | "npc"
  | "item"
  | "location"
  | "enemy"
  | "session-script"
  | "key-moment"
  | "free";

interface NoteSummary {
  name: string;   // the file name without `.md`: the note's identity
  folder: string; // folders under notes/ joined by "/"; "" is the top
  kind: NoteKind;
}

interface Note extends NoteSummary {
  content: string; // the whole file, frontmatter included, exactly as written
}
```

## 11.2 Rules

| Rule | Value |
|---|---|
| Name | the portable rule (§11.2a), and also: no `[ ]` (they would break a link), not starting with a dot (a hidden file) |
| Uniqueness | across **all folders**, compared without case and in Unicode NFC form: `Mira` and `MIRA` are one name |
| Folder | `""` or up to 6 names joined by `/`, each following the name rules |
| Size cap | **256 KiB** per note, frontmatter included (`PAYLOAD_TOO_LARGE`, `NOTE_TOO_LARGE`) |
| Kind | the `kind:` line of the leading `---` block. Missing or unknown reads as `free`. It is never inferred from the folder, so moving a note never changes it |
| Everything else in the frontmatter | kept byte for byte: the app never rewrites a note's text except to save what the GM sent |
| Path | every path is built from validated names and resolved inside `notes/`; a link on disk is never followed |

Frontmatter fields (read by later tickets of 0.9): `aliases`, `tags`, `summary`; an enemy's `stats` (an ordered list of free name-and-value pairs); a key moment's `when` (free text), `order` (a number) and `locked`.

## 11.2a Portable Names (ADR-038)

One rule for every name that becomes a path (a note, a note folder, a new campaign's name), the same on every system:

- 1 to **80** characters and at most **200** bytes of UTF-8;
- none of `< > : " / \ | ? *`, no control character (U+0000–U+001F, U+007F);
- no leading or trailing space, no trailing dot (so never `.` or `..`);
- not `CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`, `LPT1`–`LPT9`, in any case, with or without an extension.

Names are compared without case, after Unicode NFC normalisation; a note put in a folder that differs only in that way goes into the folder already there. Uploaded files are stored under the application's own identifiers, so no name from outside reaches the disk.

A name **already on disk** that breaks the rule, or collides with another, is listed on the campaign's page (`GET …/name-problems`) and is never renamed by InnBoard.

## 11.2b Backup (ADR-038, release 0.10)

A backup is `<data>/backups/<campaign-id>/<date-time UTC> <auto|manual>.zip` (the date-time is ISO 8601 with `-` for `:`): the campaign folder as on disk, plus `manifest.json`. The database goes in as a `VACUUM INTO` snapshot. Left out: `campaign.lock`, `.pack-confirmed`, `campaign.sqlite.bak-*`, symlinks, and the uploads (`assets/`), which go once each into `uploads/<sha256>` beside the zips.

Manifest: `format` (1), `kind` (`backup` | `export`), `campaignId`, `campaignName`, `schemaVersion`, `appVersion`, `createdAt`, `sessionId` (after a session), `uploads` (backups: path in the folder to SHA-256).

The newest ten automatic backups are kept, manual ones until deleted. After one is dropped, pool files no remaining backup lists are deleted; if any remaining backup cannot be read, none is.

**Restore** builds the backup in `.restore-*` beside the campaign folder, then moves the folder's entries out to `.replaced-*` and the new ones in; both are removed afterwards. Links inside subfolders are in no backup and are lost by a restore (their targets are not touched).

**Rebuild** (a lost folder, or a campaign removed from the library) is the same build and move into a folder that is empty or not there yet; the identity is the backup's, so it never makes a second campaign.

An **export** is the same archive with `kind: export`, the uploads inside the zip and no `uploads` field. **Import** gives the extracted database a new campaign id before the folder joins the library.

**Caps** on reading an archive: 20,000 entries, 4 GiB uncompressed, 8 MiB of manifest.

## 11.3 Starting a Note

A new note starts from its kind's **template** in the console's language (`en` or `it`, from the `notes` catalog), in the kind's **default folder** (named in that language, made on first use) unless the GM names a folder. Once created it is the GM's text and is never translated.

## 11.4 Files Dropped In

The folder is read each time it is asked, so a file dropped into `notes/` appears the next time the campaign opens (edits made while the app runs are not watched, and a save may overwrite them). A file whose name is not a valid note name, a link, and a dot file are not listed.

## 11.5 Errors

`VALIDATION_ERROR` with the field and `REQUIRED`, `TOO_LONG`, `BAD_NAME` (`{ character }`), `BAD_EDGE`, `RESERVED` (`{ word }`), `TOO_MANY` or `INVALID` (an unknown kind); `CONFLICT` with `NAME_TAKEN`; `NOTE_NOT_FOUND`; `PAYLOAD_TOO_LARGE`; `BAD_REQUEST` with `PATH_ESCAPE` for a path that would leave the folder (unreachable through the routes, kept as the last line of defence).

---

# 15. Map

A Map is one image in a **dungeon**: a game area with a calibrated grid and the areas the GM can hide. The table shows one map at a time, the **active map**, and every device follows it.

In release 0.3 maps and dungeons belong to the **installation**, not to a campaign (ADR-025): campaigns arrive in releases 0.6 to 0.8, and the studio then attaches the existing maps to the first campaign it creates. Until then `campaignId` is `null`. `IMAGE` maps and, from release 0.7, `DRAWING` maps (§15.2a) exist. `sessionId` and `locationId` arrive with sessions and locations.

## 15.1 TypeScript Interface

```ts
interface Dungeon extends BaseEntity {
  campaignId: CampaignId | null;
  name: string;
  position: number;                   // order among dungeons
}

interface GameMap extends BaseEntity {
  campaignId: CampaignId | null;
  dungeonId: DungeonId;
  position: number;                   // map order inside the dungeon

  name: string;                       // GM only: it may spoil ("Vault of the lich")
  caption: string;                    // what the table sees as the title; may be empty

  source: MapSource;

  // IMAGE source
  backgroundAssetId: AssetId | null;  // the GM's original image
  playerAssetId: AssetId | null;      // same size, secrets erased; non-GM devices receive only this

  // DRAWING source (release 0.7, §15.2a)
  drawingRef: string | null;
  drawn: DrawnSettings | null;        // null on an image map

  width: number;                      // pixels of the image
  height: number;

  grid: MapGrid;
}

interface MapGrid {
  enabled: boolean;
  cellSize: number;                   // side of a square, in pixels of the image
  offsetX: number;                    // top-left corner of the first square, in pixels of the image
  offsetY: number;
}
```

The number of squares is **derived**, never stored: `columns = floor((width - offsetX) / cellSize)` and `rows = floor((height - offsetY) / cellSize)`. The grid is square; hexagonal grids are a later feature.

## 15.2 Database Tables

`dungeons`: `id` PK, `campaign_id` NULL, `name` NOT NULL, `position` NOT NULL, timestamps.

`maps`:

| Column | Type | Constraints |
|---|---|---|
| id | TEXT | PK |
| campaign_id | TEXT | NULL (FK campaigns once they exist) |
| dungeon_id | TEXT | FK dungeons, NOT NULL |
| position | INTEGER | NOT NULL |
| name | TEXT | NOT NULL, 1 to 80 characters |
| caption | TEXT | NOT NULL, up to 80 characters |
| source | TEXT | NOT NULL (`IMAGE` or `DRAWING`) |
| background_asset_id | TEXT | FK assets, NULL |
| player_asset_id | TEXT | FK assets, NULL |
| drawing_ref | TEXT | NULL |
| drawn_settings | TEXT | NULL: a drawn map's settings as JSON (§15.2a) |
| width | INTEGER | NOT NULL, positive |
| height | INTEGER | NOT NULL, positive |
| grid_enabled | INTEGER | NOT NULL |
| grid_cell_size | INTEGER | NOT NULL |
| grid_offset_x | INTEGER | NOT NULL |
| grid_offset_y | INTEGER | NOT NULL |
| created_at, updated_at | INTEGER | NOT NULL |

`table_state`: a single row, `active_map_id` FK maps (`ON DELETE SET NULL`), `updated_at`. From release 0.6 it lives in the campaign's database (§5.4): each campaign has its own active map, and reopening it shows that map again. "The first map ever created" means the first in that campaign.

Rules:

- **Images:** accepted by their **signature**, never by file name or `Content-Type`: PNG and JPEG only, at most 30 MB, each side at least 64 px, at most 100 megapixels. Above about 16 megapixels Safari on iPad and iPhone may fail to decode the image, so the GM console warns.
- **Calibration:** `cellSize` from 8 px up to the shorter side of the image; the offset inside the image; between 1 and 200 columns and rows.
- An `IMAGE` map requires `backgroundAssetId`; `playerAssetId` must have exactly the pixel size of the original. A `DRAWING` map requires `drawingRef`.
- **The first map ever created becomes the active map**: there is nothing else to show. After that the GM chooses.
- **The active map cannot be deleted**; a dungeon can be deleted only when it has no maps.
- Recalibrating clips each area to the new grid and removes one that no longer fits.

## 15.2a Drawn Maps

A `DRAWING` map is drawn by the campaign's pack code (ADR-032). It requires `drawingRef` (the id of a drawing the pack provides), has no `backgroundAssetId` and no `playerAssetId`, and has no areas: its rooms are the drawing's own.

```ts
interface DrawnSettings {
  revealed: Record<string, boolean>;  // room id -> revealed to the table; a room that is absent is hidden
  overlays: Record<string, boolean>;  // overlay id -> switched on; an overlay that is absent is off
  options: { grid: boolean; coords: boolean; lights: boolean };  // all on by default
}
```

- Stored as one JSON document in `maps.drawn_settings`. A document that does not read counts as the default settings.
- **A new room never shows by accident:** the table's drawing draws a room only when `revealed` says `true`.
- The map's `width` and `height` are the size of the drawing's picture and its grid starts from the drawing (`cellSize` is the drawing's square, the offset is zero). The grid stays calibratable like an image map's.
- Place on a drawn map without a square starts from the drawing's **spawn square**: with the drawing's own grid it is that square; after a calibration it is the square holding the same spot of the picture (`spawnOnGrid`), kept inside the grid. Several tokens then take consecutive squares as usual. On an image map, or with only a column or only a row, the request is refused.
- **What a non-GM device receives:** the same `map` as for an image map, with an empty `covers` and a picture address whose render key depends on what the table sees. Never a room or overlay id or label, a room's place in the picture, the drawing's id, the GM's name for the map, or the pack's path (API §14.7a).
- **What the GM also receives** (not stored, derived from the drawing): for each room its rectangles in the picture, in the map's own units, and the address of the table's drawing of any drawn map, for the console's Player view.
- Overlays and display options belong to drawn maps only. Image maps have neither: switching them (`updateDrawnSettings`) is refused (`NOT_A_DRAWN_MAP`).
- The GM changes rooms, overlays and options in one all-or-nothing command. A room or overlay id the drawing does not have, a value that is not a boolean and an unknown option are `VALIDATION_ERROR`s.

## 15.3 Map Area (reveal)

A map area is a rectangle of grid squares that the GM hides or shows. In v1 this is how a map is revealed; free-form fog of war is a later feature.

```ts
interface MapArea extends BaseEntity {
  mapId: MapId;
  name: string;     // GM only
  column: number;   // top-left square, zero-based
  row: number;
  width: number;    // in squares, at least 1
  height: number;
  hidden: boolean;
}
```

Database table `map_areas`: `id` PK, `map_id` FK maps (`ON DELETE CASCADE`), `name`, `column`, `row`, `width`, `height`, `hidden`, timestamps.

Rules:

- The areas must lie inside the grid.
- **What a non-GM device receives** of a map: only the active one; its `caption`, never its `name`; its size and grid; an image address; and, for each hidden area, an **anonymous cover rectangle** (`column`, `row`, `width`, `height`). Never an area's name, its identifier, the list of other maps or dungeons, or the visible areas.
- On an `IMAGE` map **without** `playerAssetId`, a hidden area *covers* the map for players but does not *censor* the original file, which stays downloadable. The GM console must say so, clearly.
- On an `IMAGE` map **with** `playerAssetId`, non-GM devices receive only the player version; the original is never served to them.
- A non-GM device that asks for the image of any map other than the active one gets the same answer as for a map that does not exist.

---

# 16. Map Layers

A map contains multiple layers.

Layers define how visual and interactive elements are organized.

## 16.1 TypeScript Interface

```ts
interface MapLayer extends BaseEntity {
  mapId: MapId;

  name: string;
  type: MapLayerType;

  order: number;

  isVisible: boolean;
  isLocked: boolean;

  data: MapLayerData;
}

type MapLayerData = Record<string, unknown>;
```

The initial implementation may use JSON-based layer data.

Layer-specific schemas must be defined separately.

## 16.2 Database Table: `map_layers`

| Column | Type | Constraints |
|---|---|---|
| id | TEXT | PK |
| map_id | TEXT | FK maps |
| name | TEXT | NOT NULL |
| type | TEXT | NOT NULL |
| sort_order | INTEGER | NOT NULL |
| is_visible | INTEGER | NOT NULL |
| is_locked | INTEGER | NOT NULL |
| data_json | TEXT | NOT NULL |
| created_at | INTEGER | NOT NULL |
| updated_at | INTEGER | NOT NULL |
| deleted_at | INTEGER | NULL |

---

# 17. Map Revisions

Map revisions provide a foundation for undo/redo, recovery, and future synchronization.

## 17.1 TypeScript Interface

```ts
interface MapRevision extends BaseEntity {
  mapId: MapId;

  revisionNumber: number;

  snapshot: Record<string, unknown>;

  description: string | null;
}
```

## 17.2 Database Table: `map_revisions`

| Column | Type | Constraints |
|---|---|---|
| id | TEXT | PK |
| map_id | TEXT | FK maps |
| revision_number | INTEGER | NOT NULL |
| snapshot_json | TEXT | NOT NULL |
| description | TEXT | NULL |
| created_at | INTEGER | NOT NULL |
| updated_at | INTEGER | NOT NULL |

Unique constraint:

```sql
UNIQUE(map_id, revision_number)
```

Revisions are immutable after creation.

---

# 18. Handout

A Handout is something the GM prepares in advance and can give to the table: a picture (a portrait, a drawn letter, scenery) or a document (an NPC card, a wanted poster, a rumour sheet). Decisions: ADR-028.

**Release 0.5 (ADR-028).** Handouts belong to the installation (`campaignId` is `null` until the studio attaches them to a campaign, release 0.6; from then they live in the campaign's folder and the column is gone, §5.4) and have no session. The earlier `TEXT`, `LINK` and file `DOCUMENT` content types and `sessionId` are removed. The title and description are public; the GM notes never leave the GM. Editing is allowed in every status.

## 18.1 TypeScript Interface

```ts
interface Handout extends BaseEntity {
  campaignId: CampaignId | null;    // null until campaigns exist

  title: string;                    // 1..80, public
  description: string;              // 0..1000, public; '' when there is none
  gmNotes: string;                  // 0..1000, GM only; '' when there are none

  contentType: HandoutContentType;  // fixed at creation
  status: HandoutStatus;            // a new handout is a DRAFT

  document: HandoutDocument | null; // set for DOCUMENT
  assetId: AssetId | null;          // set for IMAGE (PNG or JPEG, same limits as maps)
}

interface HandoutDocument {         // plain text only
  heading: string;                  // 1..80
  subtitle: string;                 // 0..160
  sections: Array<{
    label: string;                  // 1..30
    text: string;                   // 1..600
  }>;                               // 0..8
  quote: string;                    // 0..400
}
```

Every text is kept exactly as written (spacing, line breaks, anything that looks like markup); only white space at its ends is dropped, so a title of spaces counts as empty. A refused request answers `VALIDATION_ERROR` with one detail per field (for example `document.sections.2.label`, `TOO_LONG`, `{ max: 30 }`; nine sections are `document.sections`, `TOO_MANY`) and changes nothing.

## 18.2 Database Table: `handouts`

| Column | Type | Constraints |
|---|---|---|
| id | TEXT | PK |
| campaign_id | TEXT | NULL until campaigns exist |
| title | TEXT | NOT NULL, length 1..80 |
| description | TEXT | NOT NULL DEFAULT '', length ≤ 1000 |
| gm_notes | TEXT | NOT NULL DEFAULT '', length ≤ 1000 |
| content_type | TEXT | NOT NULL, `IMAGE` or `DOCUMENT` |
| status | TEXT | NOT NULL, `DRAFT`, `PUBLISHED` or `ARCHIVED` |
| document_json | TEXT | JSON `HandoutDocument`; NOT NULL for a `DOCUMENT` |
| asset_id | TEXT | FK assets, NULL; set for an `IMAGE` (kept by the domain, not by a `CHECK`: see ADR-028) |
| created_at | INTEGER | NOT NULL |
| updated_at | INTEGER | NOT NULL |

A handout is deleted for good, with its grants, what screens show of it, and its picture file when no map or handout still uses that asset. A picture's pixel size is the asset's (`width`, `height`), read when a snapshot is built, not stored on the handout; the content type cannot change, so a `DOCUMENT` never gains a picture (`BUSINESS_RULE_VIOLATION`, `NOT_A_PICTURE`) and an `IMAGE` never gains a document.

---

# 19. Handout Grants

A grant gives a handout to a **character** (ADR-028). It reaches whichever phone holds that character, and only while the handout is published.

## 19.1 TypeScript Interface

```ts
interface HandoutGrant {
  handoutId: HandoutId;
  characterId: CharacterId;
}
```

## 19.2 Database Table: `handout_grants`

| Column | Type | Constraints |
|---|---|---|
| handout_id | TEXT | FK handouts, ON DELETE CASCADE |
| character_id | TEXT | FK characters, ON DELETE CASCADE |

Primary key (`handout_id`, `character_id`): a character has at most one grant per handout.

Grants have no timestamps and no history: revoking deletes the row, granting again creates it again. They can be prepared on a draft, take effect only while the handout is published, and survive archive and unarchive. Deleting a handout or a character deletes its grants.

## 19.3 Shown Handouts

A **shown handout** is what a screen displays in front of the map (ADR-028). A screen is a **target**: `interactive` as a whole (every tablet shares one, and the one-tablet rule is not enforced) or one display device, by its id. Each target holds at most one handout. The GM sets and clears every target; from release 0.7.1 the tablet may also clear `interactive`, and nothing else (ADR-034, API §15.9).

```ts
interface ScreenHandout {
  target: string;      // "interactive" or a display device's id
  handoutId: HandoutId;
}
```

### Database Table: `screen_handouts`

| Column | Type | Constraints |
|---|---|---|
| target | TEXT | PRIMARY KEY; `interactive` or a display device's id (no foreign key: the first is not a row) |
| handout_id | TEXT | NOT NULL, FK handouts, ON DELETE CASCADE |

Rules (`assertShowable`, `HandoutService.show`):

- Only a **published** handout, a document or a picture, can be shown: any other status is `BUSINESS_RULE_VIOLATION` (`NOT_PUBLISHED`). Showing another handout on a target replaces the previous one.
- The target must be `interactive` or an **assigned display device**; a phone, a tablet's device id, a waiting or disconnected device and an unknown id are `NOT_FOUND`.
- A row is persisted, so what each screen shows survives a restart. It is removed when the handout is archived (the same transaction) or deleted (the cascade), when the display device is disconnected, and when it is given another class. Unarchiving a handout does not put it back on a screen.
- A handout whose row exists but is no longer a published document is never sent: the snapshot module filters again (defence in depth).
- **From release 0.6** the table lives in the campaign's database, so each campaign remembers what its screens showed and reopening it puts that back. A display device's id names a row of the installation database, so there is no foreign key: a row naming a device the installation no longer knows (disconnected while another campaign was open, or a folder brought from another computer) is deleted when the campaign is opened.

---

# 20. Asset

An Asset represents a file stored in InnBoard's local asset directory.

Binary data must never be stored directly in SQLite.

## 20.1 TypeScript Interface

```ts
interface Asset extends BaseEntity {
  fileName: string;

  mimeType: string;

  type: AssetType;

  sizeBytes: number;

  storageKey: string;

  checksum: string;

  width: number | null;
  height: number | null;
}
```

## 20.2 Database Table: `assets`

| Column | Type | Constraints |
|---|---|---|
| id | TEXT | PK |
| file_name | TEXT | NOT NULL |
| mime_type | TEXT | NOT NULL |
| type | TEXT | NOT NULL |
| size_bytes | INTEGER | NOT NULL |
| storage_key | TEXT | UNIQUE, NOT NULL |
| checksum | TEXT | NOT NULL |
| width | INTEGER | NULL |
| height | INTEGER | NULL |
| created_at | INTEGER | NOT NULL |
| updated_at | INTEGER | NOT NULL |
| deleted_at | INTEGER | NULL |

## 20.3 Storage Rules

- Files are stored inside an application-managed directory.
- Database records reference files through `storageKey`.
- Filenames supplied by users must never be used directly as filesystem paths.
- Validate file types and sizes.
- Calculate a checksum during import.
- Detect duplicate assets where appropriate.
- Do not allow unauthorized access to files through arbitrary filesystem paths.

From release 0.6 a campaign's files live in its own folder (§5.4), wherever the GM keeps it; the installation's data folder holds the installation database and the campaigns created inside it:

```text
innboard-data/
├── innboard.sqlite              devices and the campaign library
└── campaigns/
    └── <name>/                   a campaign folder; one added from elsewhere has the same shape
        ├── campaign.sqlite
        ├── assets/
        └── .innboard.lock       while it is open
```

The layout before release 0.6, kept as the long-term recommendation for backups and exports:

```text
innboard-data/
├── database/
│   └── innboard.sqlite
│
├── assets/
│   ├── images/
│   ├── documents/
│   ├── audio/
│   └── other/
│
├── backups/
└── exports/
```

---

# 21. Device

A Device represents a browser connected to InnBoard over the local network.

A device never chooses its own class. An unknown device opens `/join`, starts as `WAITING`, and the GM assigns it a class from the waiting list (ADR-014, ADR-017). An assigned device is remembered across restarts until the GM disconnects it. A `WAITING` device has no access to any content.

**Devices belong to the installation, not to a campaign** (ADR-023): the tablet and the TV serve every campaign. What is campaign-specific, a phone's held character, arrives in release 0.4; from release 0.6 it belongs to the campaign and survives a campaign switch (ADR-023, amended; "Character holds" below).

## 21.1 TypeScript Interface

```ts
interface Device extends BaseEntity {
  shortId: string;                  // shown on the device and in the GM's waiting list; identifies the device
  name: string;                     // a hint such as "Mac · Safari"; never an identifier

  deviceClass: DeviceClass | null;  // null while WAITING

  status: DeviceStatus;

  cookieHash: string;               // SHA-256 of the opaque device cookie
  label: string | null;             // the GM's own name for it, 1–40 characters, not unique; GM only; dropped on Disconnect
  lastSeenAt: string | null;
  revokedAt: string | null;
}
```

From release 0.4 a `PLAYER` device also had `characterId: CharacterId | null`, set from the device. From release 0.6 the column is gone from `devices`: the campaign's `character_holds` keeps it (below).

From release 0.5 any device may carry a **label** (1–40 characters, trimmed, not unique, never an identifier). It is GM only: it appears in the GM snapshot (`devices` module and the holder of a character in the `characters` module) and in nothing a non-GM device receives. Disconnecting a device sets it back to `null`.

## 21.2 Database Table: `devices`

| Column | Type | Constraints |
|---|---|---|
| id | TEXT | PK |
| short_id | TEXT | NOT NULL, UNIQUE |
| name | TEXT | NOT NULL |
| device_class | TEXT | NULL while `WAITING`; one of `INTERACTIVE`, `PLAYER`, `DISPLAY` |
| status | TEXT | NOT NULL; `WAITING`, `ASSIGNED` or `REVOKED` |
| cookie_hash | TEXT | NOT NULL, UNIQUE |
| label | TEXT | NULL; 1–40 characters when set (`devices_label_check`) |
| last_seen_at | INTEGER | NULL |
| revoked_at | INTEGER | NULL |
| created_at | INTEGER | NOT NULL |
| updated_at | INTEGER | NOT NULL |

Constraints enforced by the database: a `WAITING` device has no class and an `ASSIGNED` device has one.

Security rules:

- Never store plaintext credentials; store only the cryptographic hash of the cookie.
- A revoked device is unknown again: its next request starts a new join.
- A device is never `GM`: the GM console is the desktop app, or a browser holding the GM key.
- Display devices must not receive player-only or GM-only information.
- Device authorization must be checked on every protected operation.
- The waiting list is capped and `/join` is rate limited.

## 21.2a Character Holds (release 0.6)

A **hold** pairs a phone with one of the open campaign's characters (GLOSSARY "Hold and Free"). Each campaign keeps its own, so a phone may hold one character in each campaign, and switching campaign and back restores every hold.

### Database Table: `character_holds` (campaign database)

| Column | Type | Constraints |
|---|---|---|
| character_id | TEXT | PK, FK characters, ON DELETE CASCADE |
| device_id | TEXT | NOT NULL, UNIQUE; a device of the installation database (no foreign key across the two databases) |

Rules:

- The character is read from this table for the device asking, never from a request.
- **Free** deletes the row in the open campaign only. **Disconnect** (§21) is installation-wide: it deletes the device's row in the open campaign at once; in any other campaign the row names a device that no longer exists and is deleted when that campaign is next opened, as are rows naming a device of another installation, or one that is no longer a `PLAYER`.
- Assigning a `PLAYER` device another class frees its hold in the open campaign at once, and in the others when they are opened.

**As built (studio ticket 05).** The device row has no `character_id` any more (installation migration `0011`); the phone's character is read from the open campaign for the asking device (`DeviceService.heldCharacter`), never from a request. Deleting a character deletes its hold (the cascade). Setting a hold replaces the phone's earlier one in that campaign, and a second phone asking for a held character is `CHARACTER_TAKEN` (the key refuses it, so two simultaneous claims cannot both win). Every open of a campaign (a switch, a reopen after close, start-up) **sweeps** it: a hold naming a device that is unknown, disconnected or no longer an assigned `PLAYER`, and a screen naming a device that is not an assigned `DISPLAY`, are deleted; the tablets' shared `interactive` screen names no device and stays. A phone given another class and later given `PLAYER` again before a closed campaign is opened keeps its hold there: the sweep only sees the class the device has now.

## 21.3 Join QR tokens

The tablet QR token (single use, five minutes, a new one replaces the previous) is **not persisted**. It lives in server memory, is available only to the GM through the GM-only endpoint, and is invalid after a restart. The GM key is generated at every start. Per-character tokens arrive with characters in release 0.4.

---

# 22. Display

A Display represents a presentation target.

It may be a second monitor, a browser on a television, or another LAN-connected device.

## 22.1 TypeScript Interface

```ts
interface Display extends BaseEntity {
  campaignId: CampaignId;

  deviceId: DeviceId | null;

  name: string;

  layoutId: string | null;

  isActive: boolean;
}
```

## 22.2 Database Table: `displays`

| Column | Type | Constraints |
|---|---|---|
| id | TEXT | PK |
| campaign_id | TEXT | FK campaigns |
| device_id | TEXT | FK devices, NULL |
| name | TEXT | NOT NULL |
| layout_id | TEXT | NULL |
| is_active | INTEGER | NOT NULL |
| created_at | INTEGER | NOT NULL |
| updated_at | INTEGER | NOT NULL |

---

# 23. Display Layouts

A DisplayLayout stores the configuration of a presentation screen.

## 23.1 TypeScript Interface

```ts
interface DisplayLayout extends BaseEntity {
  campaignId: CampaignId;

  name: string;

  widgets: DisplayWidget[];
}

interface DisplayWidget {
  id: UUID;

  type: DisplayWidgetType;

  position: {
    x: number;
    y: number;
    width: number;
    height: number;
  };

  configuration: Record<string, unknown>;
}
```

## 23.2 Database Table: `display_layouts`

| Column | Type | Constraints |
|---|---|---|
| id | TEXT | PK |
| campaign_id | TEXT | FK campaigns |
| name | TEXT | NOT NULL |
| widgets_json | TEXT | NOT NULL |
| created_at | INTEGER | NOT NULL |
| updated_at | INTEGER | NOT NULL |
| deleted_at | INTEGER | NULL |

Widgets must reference authorized content only.

---

# 24. Ruleset

A Ruleset describes an optional RPG system module.

It must not become a dependency of the generic domain model.

## 24.1 TypeScript Interface

```ts
interface Ruleset extends BaseEntity {
  id: string;

  name: string;

  version: string;

  status: RulesetStatus;

  metadata: Record<string, unknown>;
}
```

A ruleset identifier is a stable module identifier, not necessarily a UUID.

## 24.2 Ruleset Module Contract

```ts
interface RulesetModule {
  id: string;
  name: string;
  version: string;

  validateCharacter(data: unknown): boolean;

  createCharacter?(): unknown;

  getCharacterSummary?(data: unknown): unknown;
}
```

Ruleset-specific validation must run before persisting structured character data.

---

# 25. Localization and Preferences

Application localization must be independent of campaign data.

The selected interface language belongs to the user or device preferences.

## 25.1 Supported Locales

```ts
type SupportedLocale = "en" | "it";
```

## 25.2 User Preferences

```ts
interface UserPreferences {
  locale: SupportedLocale;

  theme: "LIGHT" | "DARK" | "SYSTEM";

  autoStartServer: boolean;
}
```

## 25.3 Device Preferences

```ts
interface DevicePreferences {
  locale: SupportedLocale;

  theme: "LIGHT" | "DARK" | "SYSTEM";
}
```

## 25.4 Database Table: `user_preferences`

| Column | Type | Constraints |
|---|---|---|
| id | TEXT | PK |
| locale | TEXT | NOT NULL |
| theme | TEXT | NOT NULL |
| auto_start_server | INTEGER | NOT NULL |
| created_at | INTEGER | NOT NULL |
| updated_at | INTEGER | NOT NULL |

## 25.5 Database Table: `device_preferences`

| Column | Type | Constraints |
|---|---|---|
| id | TEXT | PK |
| device_id | TEXT | UNIQUE, FK devices |
| locale | TEXT | NOT NULL |
| theme | TEXT | NOT NULL |
| created_at | INTEGER | NOT NULL |
| updated_at | INTEGER | NOT NULL |

Localization rules:

- The default locale is detected from the operating system on first launch.
- If the detected locale is unsupported, use English.
- The user can manually override the locale.
- Changing the locale must not modify campaign data.
- Each connected device may select its own locale.
- Dates and numbers must use locale-aware formatting.
- Domain events must not contain translated strings.
- Translation keys must not be stored as translated values in the domain database.

---

# 26. Session Events

Session events represent meaningful occurrences during a game session.

Examples:

- Session started.
- Session paused.
- Map changed.
- Handout shared.
- Token moved.
- Session ended.

## 26.1 TypeScript Interface

```ts
interface SessionEvent extends BaseEntity {
  campaignId: CampaignId;

  sessionId: SessionId;

  type: string;

  actorDeviceId: DeviceId | null;

  payload: Record<string, unknown>;
}
```

## 26.2 Database Table: `session_events`

| Column | Type | Constraints |
|---|---|---|
| id | TEXT | PK |
| campaign_id | TEXT | FK campaigns |
| session_id | TEXT | FK sessions |
| type | TEXT | NOT NULL |
| actor_device_id | TEXT | FK devices, NULL |
| payload_json | TEXT | NOT NULL |
| created_at | INTEGER | NOT NULL |
| updated_at | INTEGER | NOT NULL |

Events should be immutable after creation.

The initial implementation does not require full event sourcing. Current entity state remains stored in its respective tables.

---

# 27. Synchronization Operations

Synchronization is not part of the MVP but the domain model must be compatible with future synchronization.

## 27.1 TypeScript Interface

```ts
interface SyncOperation extends BaseEntity {
  entityType: string;

  entityId: UUID;

  operation: SyncOperationType;

  payload: Record<string, unknown> | null;

  status: SyncOperationStatus;

  retryCount: number;

  lastError: string | null;
}
```

## 27.2 Database Table: `sync_operations`

| Column | Type | Constraints |
|---|---|---|
| id | TEXT | PK |
| entity_type | TEXT | NOT NULL |
| entity_id | TEXT | NOT NULL |
| operation | TEXT | NOT NULL |
| payload_json | TEXT | NULL |
| status | TEXT | NOT NULL |
| retry_count | INTEGER | NOT NULL |
| last_error | TEXT | NULL |
| created_at | INTEGER | NOT NULL |
| updated_at | INTEGER | NOT NULL |

Synchronization operations must be idempotent.

The initial application must not require a remote synchronization service.

---

# 28. Permission Model

All permissions must be enforced by the backend.

The frontend may hide unavailable actions, but it must never be responsible for enforcing authorization.

## 28.1 Role Permissions

| Action | GM | INTERACTIVE | PLAYER | DISPLAY |
|---|---:|---:|---:|---:|
| Manage campaign | Yes | No | No | No |
| Manage sessions | Yes | No | No | No |
| Manage NPCs | Yes | No | No | No |
| Manage items | Yes | No | No | No |
| Manage maps and reveal areas | Yes | No | No | No |
| View shared maps | Yes | Yes | Yes | If assigned |
| View shared handouts | Yes | Yes | Yes | If assigned |
| Move tokens | Yes (all) | Visible PC tokens | Own PC's token only | No |
| Close the handout shown on a screen | Yes (any) | The tablets' own | No | No |
| Manage devices (waiting list, assign, disconnect) | Yes | No | No | No |
| See join tokens and QR codes | Yes | No | No | No |
| Manage displays | Yes | No | No | No |
| View GM notes | Yes | No | No | No |
| Edit own character | Yes | No | Configurable | No |

## 28.2 Visibility Evaluation

Every content access request must evaluate:

1. Is the device assigned a class (not waiting or disconnected)?
2. Does the device belong to the requested campaign?
3. Does its role permit the requested operation?
4. Does the content belong to the same campaign?
5. Is the content visible to this role?
6. Is there an active grant if explicit sharing is required?
7. Is the relevant session active when session visibility is required?

## 28.3 Permission Service Contract

```ts
interface PermissionContext {
  deviceId: DeviceId;
  campaignId: CampaignId;

  role: DeviceRole;

  playerId: PlayerId | null;

  sessionId: SessionId | null;
}

interface PermissionService {
  canRead(
    context: PermissionContext,
    resource: ProtectedResource
  ): Promise<boolean>;

  canWrite(
    context: PermissionContext,
    resource: ProtectedResource
  ): Promise<boolean>;

  canDelete(
    context: PermissionContext,
    resource: ProtectedResource
  ): Promise<boolean>;
}
```

The exact policy implementation belongs to the domain/application layer, not to React components.

## 28.4 Important Security Rule

A `SHARED` visibility value alone does not authorize access.

For player-specific content, an explicit grant must exist.

The backend must never trust a client-provided `playerId`, role, or campaign identifier without validating it against the authenticated device.

A player's **character (PC) comes from the device's hold in the open campaign** (§21.2a), never from the request body. A request to move a token that is not the asking phone's PC is rejected. For a non-GM, a hidden token, a hidden map area, a wall and a thing that does not exist produce the **same** answer, so a hidden thing cannot be discovered by probing.

A device declares the view it wants to open; the server compares it with the capabilities of its session. A phone that declares the GM view receives `403`.

---

# 29. Domain Events

Domain events represent significant changes in the domain.

Events are independent of localization and presentation.

## 29.1 Event Envelope

```ts
interface DomainEvent<TPayload = unknown> {
  id: UUID;

  type: string;

  occurredAt: string;

  campaignId: CampaignId;

  sessionId: SessionId | null;

  actorDeviceId: DeviceId | null;

  payload: TPayload;
}
```

## 29.2 Initial Event Catalog

### Campaign Events

```text
campaign.created
campaign.updated
campaign.archived
campaign.deleted
```

### Session Events

```text
session.created
session.updated
session.started
session.completed
session.cancelled
```

### Content Events

```text
npc.created
npc.updated
npc.deleted

item.created
item.updated
item.deleted

location.created
location.updated
location.deleted
```

### Map Events

```text
map.created
map.updated
map.deleted

map.layer.created
map.layer.updated
map.layer.deleted

map.area.created
map.area.updated
map.area.deleted

token.definition.created
token.definition.updated
token.definition.deleted

map.token.created
map.token.moved
map.token.deleted

map.fog.updated
```

`map.token.*` events concern a `TokenInstance`. In v1 `map.fog.updated` means "the reveal state of a map changed".

### Handout Events

```text
handout.created
handout.updated
handout.published
handout.shared
handout.revoked
```

### Device Events

```text
device.join.requested
device.assigned
device.revoked
device.connected
device.disconnected
device.character.chosen
device.character.released
```

`device.revoked` is what the GM's **Disconnect** produces. Pairing codes no longer exist (ADR-014).

### Display Events

```text
display.created
display.updated
display.activated
display.deactivated
```

## 29.3 Event Rules

- Events must use stable identifiers.
- Events must not contain translated UI text.
- Event payloads must be validated.
- Event consumers must be idempotent where applicable.
- Events must not expose private data to unauthorized recipients.
- Real-time broadcasts must be permission-filtered. Devices receive a per-viewer filtered snapshot with a revision after each commit (ADR-016); domain events are the language-independent record kept for history and diagnostics.

---

# 30. Validation Strategy

Use Zod for runtime validation.

Every API request must be validated before reaching domain services.

Every persisted JSON structure must be validated when loaded or modified.

## 30.1 Example Campaign Schema

```ts
import { z } from "zod";

export const CampaignSettingsSchema = z.object({
  defaultVisibility: z.enum([
    "PRIVATE",
    "CAMPAIGN",
    "SESSION",
    "SHARED"
  ]),

  allowPlayerCharacterEditing: z.boolean(),

  defaultLocale: z.enum(["en", "it"])
});

export const CreateCampaignSchema = z.object({
  name: z.string().trim().min(1).max(120),

  description: z.string().max(10000).nullable().optional(),

  rulesetId: z.string().nullable().optional(),

  settings: CampaignSettingsSchema.optional()
});
```

## 30.2 Example Session Schema

```ts
export const CreateSessionSchema = z.object({
  campaignId: z.string().uuid(),

  title: z.string().trim().min(1).max(120).nullable().optional(),

  description: z.string().max(10000).nullable().optional()
});
```

## 30.3 Validation Responsibilities

| Layer | Responsibility |
|---|---|
| UI | Immediate user feedback |
| API | Request validation |
| Domain | Business rules and invariants |
| Database | Referential integrity and constraints |
| Asset service | File validation and integrity |

Validation must not rely exclusively on the frontend.

---

# 31. Database Conventions and Constraints

## 31.1 SQLite Configuration

Recommended configuration:

```sql
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;
```

## 31.2 General Database Rules

- Every primary key must be a UUID string, except stable module identifiers.
- Every foreign key must be explicitly declared where possible.
- Foreign keys must reference entities within the same campaign when applicable.
- Use indexes for frequently queried foreign keys.
- Use transactions for multi-entity operations.
- Use migrations for every schema change.
- Never modify an existing production migration.
- Use UTC Unix milliseconds for persisted timestamps.
- Use integer `0` and `1` for SQLite booleans.

## 31.3 Recommended Indexes

```sql
CREATE INDEX idx_sessions_campaign_id
ON sessions(campaign_id);

CREATE INDEX idx_players_campaign_id
ON players(campaign_id);

CREATE INDEX idx_characters_campaign_id
ON characters(campaign_id);

CREATE INDEX idx_npcs_campaign_id
ON npcs(campaign_id);

CREATE INDEX idx_items_campaign_id
ON items(campaign_id);

CREATE INDEX idx_locations_campaign_id
ON locations(campaign_id);

CREATE INDEX idx_maps_campaign_id
ON maps(campaign_id);

CREATE INDEX idx_handouts_campaign_id
ON handouts(campaign_id);

CREATE INDEX idx_devices_campaign_id
ON devices(campaign_id);

CREATE INDEX idx_session_events_session_id
ON session_events(session_id);
```

## 31.4 Referential Integrity

The application must enforce campaign consistency.

Examples:

- A character's player must belong to the same campaign.
- A map's session must belong to the same campaign.
- A map's location must belong to the same campaign.
- A handout's session must belong to the same campaign.
- A device's player must belong to the same campaign.
- A handout grant must connect a player and handout from the same campaign.

These constraints must be enforced in domain services and, where feasible, reinforced with database constraints or triggers.

---

# 32. Deletion and Archival Policies

Deletion must be explicit and predictable.

| Entity | Default policy |
|---|---|
| Campaign | Archive first; permanent deletion requires confirmation |
| Session | Soft delete |
| Player | Deactivate or soft delete |
| Character | Soft delete |
| NPC | Soft delete |
| Item | Soft delete |
| Location | Soft delete |
| Map | Soft delete |
| Map layer | Soft delete |
| Handout | Archive or soft delete |
| Asset | Delete only when no references remain |
| Device | Revoke access; retain audit information |
| Display | Soft delete |
| Session event | Immutable historical record |

Permanent campaign deletion must account for dependent entities and assets.

The implementation must not silently delete assets still referenced by another entity.

---

# 33. Application Layer Boundaries

The domain model must be consumed through application services.

Example:

```text
CampaignService
SessionService
PlayerService
CharacterService
NoteService
MapService
HandoutService
AssetService
DeviceService
DisplayService
PermissionService
RulesetService
PreferenceService
```

Services should expose explicit operations.

Example:

```ts
interface CampaignService {
  create(input: CreateCampaignInput): Promise<Campaign>;

  getById(id: CampaignId): Promise<Campaign | null>;

  list(): Promise<Campaign[]>;

  update(
    id: CampaignId,
    input: UpdateCampaignInput
  ): Promise<Campaign>;

  archive(id: CampaignId): Promise<void>;
}
```

Services must not expose database implementation details to the UI.

---

# 34. Tokens

Tokens follow a **definition plus numbered instances** model (ADR-018). N identical creatures are one `TokenDefinition` and N `TokenInstance` rows, never N definitions.

Tokens are **position only**. Hit points, initiative and dice belong to the `Encounter` module (§35), which references token instances without changing this model.

**Release 0.4 (ADR-026).** As built: `TokenDefinition` has `glyph` (1 to 3 characters, never `null`: the first letter of the name by default), `color` (`#rrggbb`) and `nextNumber` (the counter that makes numbers never come back); `campaignId` is `null` until campaigns exist; `assetId`, `entityType`, `entityId` and `auraRadius` are deferred. A PC definition is named by its character and cannot be deleted on its own. Up to 20 instances per request and 200 per map; several instances placed together take consecutive squares in reading order, all or none. Recalibrating a map pulls tokens that fall outside the new grid to the nearest square. A token is shown or hidden by its own `hidden` flag: a hidden area covers the picture, not the tokens on it. Who may move what is `authorizeMove` in `packages/domain/src/token.ts`: the GM anything; the tablet the visible PC tokens on the active map (from 0.7.1, ADR-034; any visible token before); a phone only the visible token of the character its device holds; a TV nothing.

## 34.1 TokenDefinition

```ts
interface TokenDefinition extends BaseEntity {
  campaignId: CampaignId;

  name: string;
  glyph: string | null;            // short text drawn on the token
  assetId: AssetId | null;         // optional image
  color: string;

  entityType: "CHARACTER" | "NPC" | "CUSTOM";
  entityId: UUID | null;
  characterId: CharacterId | null; // set when the definition is a player character (PC)

  auraRadius: number | null;       // in grid squares

  nameOnTv: boolean;               // release 0.8: the TV writes the name under every visible instance; default false
}
```

## 34.2 TokenInstance

```ts
interface TokenInstance extends BaseEntity {
  definitionId: TokenDefinitionId;
  mapId: MapId;

  number: number;                  // 1..N for this definition: "Goblin 1", "Goblin 2"
  column: number;                  // grid square, zero-based
  row: number;

  hidden: boolean;                 // hidden instances exist only for the GM
}
```

## 34.3 Database tables

`token_definitions`: `id` PK, `campaign_id` FK, `name`, `glyph` NULL, `asset_id` FK NULL, `color`, `entity_type`, `entity_id` NULL, `character_id` FK NULL, `aura_radius` NULL, timestamps, `deleted_at` NULL.

`token_instances`: `id` PK, `definition_id` FK `token_definitions`, `map_id` FK `maps`, `number` INTEGER, `column`, `row`, `hidden`, timestamps, `deleted_at` NULL. Unique (`definition_id`, `number`).

## 34.4 Rules

- Numbers are unique per definition and are not reused or renumbered when an instance is deleted.
- A PC definition (`characterId` set) has at most one instance per map.
- A `PLAYER` phone may move only the instance whose definition's `characterId` equals the character its device holds in the open campaign (§21.2a). An `INTERACTIVE` tablet may move only a visible instance on the active map whose definition belongs to a character, held or not (ADR-034); the GM may move any.
- A `hidden` instance is never sent to a non-GM device. A move request for a hidden or nonexistent instance gets the same answer from a non-GM.
- Deleting a definition deletes its instances.
- Positions are grid squares in v1. Free positions off the grid are a later extension.

---

# 35. Future Extensions

The following features are intentionally outside the initial domain model but should be supported without breaking existing entities.

- Multiple campaign languages.
- Character inventories.
- Combat and initiative management (the `Encounter` module, planned for the Encounters beta (ADR-036): creature definitions and N instances with hit points and initiative, reusing the token definition and instance model of §34).
- Dice rolling.
- Advanced map geometry.
- Walls and line-of-sight.
- Collaborative editing.
- Cloud synchronization.
- User accounts.
- AI-generated campaign content.
- Custom ruleset packages.
- Campaign templates.
- Import/export adapters.

New features must extend existing domain concepts where possible instead of creating duplicate entities.

---

# 36. Implementation Rules for AI Coding Agents

The following rules are mandatory when modifying InnBoard.

1. Read this document before modifying domain entities.
2. Do not duplicate existing entities.
3. Do not use translated strings as domain values.
4. Do not introduce a new enum value without updating this document.
5. Do not store binary assets in SQLite.
6. Do not store plaintext access tokens.
7. Do not trust client-side permissions.
8. Do not put business logic inside React components.
9. Do not use ruleset-specific fields in generic domain entities.
10. Do not introduce cloud dependencies into local-first functionality.
11. Every new persistent entity requires a database migration.
12. Every new API input requires validation.
13. Every new domain operation must include appropriate tests.
14. Every user-facing string must have English and Italian translations.
15. Every domain event must be language-independent.
16. Every relationship must have documented ownership and deletion semantics.
17. Any deviation from this document must be documented and justified.
18. Hidden data is filtered on the server by the module's `filter(state, viewer)`; never hide it with CSS or trust the client.
19. A player's character comes from the device, never from a request body.
20. Never use the same data for N identical things: N identical tokens are one `TokenDefinition` and N `TokenInstance` rows (§34).
21. Never put campaign content (names, places, plots) in this repository; tests use the fictional demo campaign.

---

# 37. Definition of Done

A domain feature is considered complete only when:

- Its TypeScript types are defined.
- Its database schema is implemented.
- Its migration is included.
- Its validation schemas exist.
- Its domain service is implemented.
- Its permission rules are tested.
- If it adds data some viewer must not see, a test searches everything a non-GM device received (snapshots, API bodies, headers, asset lists) for the secret.
- Its unit tests pass.
- Its integration tests pass.
- Its API contract is documented.
- Its domain events are documented where applicable.
- Any user-facing text exists in English and Italian.
- The relevant documentation is updated.

---

**End of DOMAIN_MODEL.md v1.0**