# InnBoard
# API Specification
**Document:** `API.md`  
**Revision:** 2026-11-27 (specification revision, not a product release; ADR-027)  
**Status:** Initial Specification, amended with field experience from an earlier engine  
**API Version:** v1  
**Protocol:** HTTP REST + Socket.IO  
**Backend:** Fastify  
**Language:** TypeScript  
**Validation:** Zod

> **Changes from 1.0**
>
> - Product renamed from "Chronicle" to **InnBoard**.
> - Pairing codes and bearer access tokens are replaced by the **join waiting list**, a device cookie and four device classes (§6, §17, ADR-014, ADR-017).
> - Plain HTTP is the LAN baseline; no HTTPS requirement (§27.1, ADR-015).
> - Realtime delivery is a **per-viewer filtered snapshot with a revision**; the outbox is deferred (§22.6, §25, ADR-016).
> - Token definition and instance contracts; a phone's character comes from its session (§23.3).
> - Rate limits and open decisions updated (§28, §35).
> - Release 0.6 (ADR-030): the campaign library (§8), campaign content under `/api/v1/campaigns/:campaignId/…` with only the open campaign answering (§6.5), and the campaign's id in every table snapshot (§22.6).

---

# 1. Purpose

This document defines the API contracts for InnBoard.

It specifies communication between:

- InnBoard Desktop.
- The local application server.
- The interactive tablet, the display TV and the player phones (the `table-web` application).
- A GM console opened on the LAN.
- Connected LAN devices.
- Future cloud services.

The API must provide a stable contract independent of the frontend implementation.

All API operations must comply with the domain entities, permissions, and business rules defined in `DOMAIN_MODEL.md`.

## 1.1 API Design Principles

1. REST is used for standard CRUD operations and queries.
2. Socket.IO is used for real-time updates and session communication.
3. All endpoints are versioned.
4. All request bodies are validated using Zod.
5. All protected endpoints require authentication.
6. All permissions are enforced by the backend.
7. API responses use language-independent identifiers and values.
8. Error messages are localized by the client.
9. All persistent identifiers are UUIDs unless otherwise specified.
10. The local server remains authoritative for campaign state.
11. The API must not require an internet connection.
12. API contracts must be documented and tested.

---

# 2. API Architecture

## 2.1 Base URL

The local API uses:

```text
http://<host>:<port>/api/v1
```

Default local configuration:

```text
Host: 127.0.0.1
Port: 47820            (planning listener; the desktop app asks the OS for a free port)
Session port: 47821    (LAN listener, opened by Start session; INNBOARD_SESSION_PORT)
Base path: /api/v1
```

Both ports must be configurable to avoid conflicts. The session port is fixed and printed on the GM console because devices and QR codes need a stable address; the planning port is only used by the desktop app.

The server has two modes (ARCHITECTURE §9.1). In **planning** it listens on `127.0.0.1` only and answers only to `localhost` or `127.0.0.1` as `Host`. In a **session** it also listens on the primary LAN interface, only between *Start session* and *End session*.

The server must not expose itself to the public internet by default.

## 2.2 High-Level Architecture

```text
+-------------------+
| InnBoard Desktop |
+---------+---------+
          |
          | REST / Socket.IO
          |
+---------v---------+
|   Fastify Server  |
+---------+---------+
          |
          +--------------------+
          |                    |
+---------v---------+  +-------v--------+
| Application Layer |  | Socket.IO      |
| Services          |  | Event Gateway  |
+---------+---------+  +-------+--------+
          |                    |
          +----------+---------+
                     |
             +-------v--------+
             | Domain Layer   |
             +-------+--------+
                     |
             +-------v--------+
             | Repositories   |
             +-------+--------+
                     |
             +-------v--------+
             | SQLite         |
             +----------------+
```

## 2.3 API Categories

| Category | Protocol | Purpose |
|---|---|---|
| System | REST | Health, status, configuration |
| Campaigns | REST | Campaign management |
| Sessions | REST | Session management |
| Content | REST | NPCs, items, locations, characters |
| Maps | REST + Socket.IO | Map management and real-time changes |
| Handouts | REST + Socket.IO | Sharing and revocation |
| Devices | REST + Socket.IO | Join, assignment, classes and QR codes |
| Displays | REST + Socket.IO | Display management |
| Assets | REST | File upload and download |
| Preferences | REST | User and device settings |

---

# 3. Common API Conventions

## 3.1 Content Types

Requests and responses use:

```http
Content-Type: application/json
```

File upload endpoints may use:

```http
Content-Type: multipart/form-data
```

Binary downloads return the appropriate MIME type.

## 3.2 Date and Time

All timestamps exchanged through the API use ISO 8601 UTC strings.

Example:

```json
{
  "createdAt": "2026-11-23T15:30:00.000Z"
}
```

The server stores timestamps as Unix milliseconds in SQLite.

The client is responsible for formatting dates and times according to its selected locale.

## 3.3 Identifiers

Persistent entity identifiers use UUID strings.

Example:

```json
{
  "id": "a5a6c1f8-4a3e-4b0f-8e65-2d92a1c81b23"
}
```

## 3.4 Pagination

Collection endpoints should support pagination.

Query parameters:

```text
?page=1&limit=20
```

Defaults:

- `page`: 1
- `limit`: 20
- Maximum `limit`: 100

Standard response:

```json
{
  "data": [],
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 0,
    "totalPages": 0
  }
}
```

Pagination parameters must be validated.

## 3.5 Sorting

Where appropriate, collection endpoints may support:

```text
?sortBy=createdAt&sortOrder=desc
```

Only explicitly supported fields may be used for sorting.

Never insert user-provided sort expressions directly into SQL queries.

## 3.6 Filtering

Filtering must use documented query parameters.

Example:

```text
GET /api/v1/sessions?campaignId=<uuid>&status=PLANNED
```

Unknown filter parameters should be rejected or explicitly ignored according to the endpoint contract. The preferred behavior is rejection for unsupported parameters.

---

# 4. Standard Response Structure

## 4.1 Single Resource Response

```json
{
  "data": {
    "id": "a5a6c1f8-4a3e-4b0f-8e65-2d92a1c81b23",
    "name": "The Forgotten Keep"
  }
}
```

## 4.2 Collection Response

```json
{
  "data": [
    {
      "id": "a5a6c1f8-4a3e-4b0f-8e65-2d92a1c81b23",
      "name": "The Forgotten Keep"
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 1,
    "totalPages": 1
  }
}
```

## 4.3 Empty Response

For successful operations without a response body:

```http
204 No Content
```

---

# 5. Error Handling

All API errors must use a common structure.

## 5.1 Error Response

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed.",
    "details": [
      {
        "field": "name",
        "code": "TOO_SHORT"
      }
    ],
    "requestId": "a5a6c1f8-4a3e-4b0f-8e65-2d92a1c81b23"
  }
}
```

The `message` field is intended for logs and diagnostics. User-facing error messages must be translated by the client using the error code and structured details.

## 5.2 Standard Error Codes

| HTTP | Error Code | Meaning |
|---|---|---|
| 400 | BAD_REQUEST | Invalid request |
| 400 | VALIDATION_ERROR | Validation failed |
| 401 | UNAUTHORIZED | Missing or invalid authentication |
| 403 | FORBIDDEN | Insufficient permissions |
| 404 | NOT_FOUND | Resource does not exist |
| 409 | CONFLICT | State or uniqueness conflict |
| 413 | PAYLOAD_TOO_LARGE | Request exceeds limits |
| 415 | UNSUPPORTED_MEDIA_TYPE | Unsupported content type |
| 422 | BUSINESS_RULE_VIOLATION | Domain rule violated |
| 422 | DRAWING_UNAVAILABLE | A drawn map's pack or drawing cannot be drawn (ADR-032) |
| 429 | RATE_LIMITED | Too many requests |
| 500 | INTERNAL_ERROR | Unexpected server error |
| 503 | SERVICE_UNAVAILABLE | Server unavailable |

## 5.3 Domain Error Examples

```text
SESSION_NOT_FOUND
SESSION_ALREADY_ACTIVE
SESSION_NOT_ACTIVE
PLAYER_NOT_FOUND
CHARACTER_NOT_FOUND
MAP_NOT_FOUND
HANDOUT_NOT_FOUND
DEVICE_NOT_ASSIGNED
DEVICE_REVOKED
WAITING_LIST_FULL
JOIN_TOKEN_INVALID
CHARACTER_TAKEN
ASSET_NOT_FOUND
ASSET_INVALID
RULESET_NOT_FOUND
CAMPAIGN_NOT_FOUND
CAMPAIGN_NOT_OPEN
SESSION_RUNNING
```

The campaign codes of release 0.6 (ADR-030): `CAMPAIGN_NOT_FOUND` (`404`) for an id that is not in the library; `CAMPAIGN_NOT_OPEN` (`409`) for a campaign in the library that is not the open one, or for Start session with no campaign open; `SESSION_RUNNING` (`409`) for a library change while a session runs. The library's own refusals are in §8.

Error codes must remain stable across translations and releases.

---

# 6. Authentication and Authorization

InnBoard identifies LAN browser devices with an opaque cookie and a **class assigned by the GM** (ADR-014, ADR-017). There are no pairing codes, and no access token is ever handled by browser JavaScript.

## 6.1 Authentication Types

| Client | Authentication |
|---|---|
| Desktop application | Local trusted application context (Electron IPC and loopback) |
| GM console opened in a browser | From `localhost`: none needed. From the LAN: the GM key, exchanged for a session cookie (§17.8) |
| Interactive tablet, Display TV, Player phone | Device cookie, plus the class the GM assigned |
| Unassigned device | Device cookie with status `WAITING`; it may call only the join and device-status endpoints |
| Future cloud client | Separate account authentication |

The desktop application must not expose its privileged context to browser clients.

## 6.2 Credentials

- The **device cookie** is `HttpOnly`, `SameSite=Lax`, with an opaque random value of at least 128 bits. The server stores only its hash. It is revocable and never logged. It has no `Secure` flag because LAN clients run over plain HTTP (ADR-015).
- The **GM key** is generated at every start with a cryptographically secure generator and is shown only in the GM console and the desktop app. Sessions opened with it live in memory and are lost on restart.
- Join QR tokens are described in §17.7. They are never logged and never sent to any view except the GM's.

## 6.3 Permission Context

After authentication, the backend constructs a permission context:

```ts
interface AuthenticatedContext {
  deviceId: DeviceId | null;          // null for the desktop application and a GM console
  role: DeviceRole;
}
```

Devices belong to the installation, not to a campaign (ADR-023), so the context carries no campaign. From release 0.4 it also carries the `characterId` of a phone, taken from the device and never from a request; from release 0.6 that hold is read from the open campaign (ADR-023, amended).

The client must not be allowed to define its own role, class or character. The server derives these values from the authenticated device and its current assignment records.

## 6.4 Declared View

A page declares the view it wants to open with the `X-View` header (and the `view` handshake parameter on Socket.IO): `gm`, `interactive`, `display`, `player` or `join`. The server compares it with the session's capabilities. A mismatch is answered `403 FORBIDDEN`: a phone that declares `gm` gets nothing.

## 6.5 Campaign Isolation

Devices are installation-level, so a device's class does not name a campaign. Every campaign-scoped operation is answered only for the campaign that is open in the current session, and only with what the device's class may see.

A device must not be able to reach another campaign's data by changing an ID in the URL.

**As built from release 0.6 (ADR-030).** A campaign is a folder with its own database, and the console works on **one open campaign** at a time.

- **Campaign content is scoped:** characters, maps and dungeons, areas, the active map, token definitions and tokens, handouts, grants, screens, and a phone's character all live under `/api/v1/campaigns/:campaignId/…`. Where a section below shows a path for those resources without the prefix, it is the path relative to that prefix: `GET /maps` below is `GET /api/v1/campaigns/:campaignId/maps`, and the old unscoped paths (`GET /api/v1/maps`, …) no longer exist: they answer `404`. A client builds the prefix from the `campaign.id` of its own snapshot (§22.6), never by hand.
- **Only the open campaign answers.** A `campaignId` in the library that is not open answers `409 CAMPAIGN_NOT_OPEN`; one not in the library answers `404 CAMPAIGN_NOT_FOUND`. Both are checked before the device's rights to the resource, and say nothing about it. A stale page (a console or a phone still naming the previous campaign) is refused rather than writing into the campaign that replaced it.
- **Device-wide routes stay unscoped:** joining (`/join`, `/join/redeem`, `/join/local`, `/join/local-code`), the device's own record (`/devices/me`), the device list, assigning, labelling and disconnecting (§17.3–17.5), the generic, tablet and GM QR codes (§17.7), the GM console session (§17.8), session control (§7.4) and the library (§8).
- **The table learns the campaign's id, never its name** (§22.6).

---

# 7. System Endpoints

System endpoints provide application and server information.

## 7.1 Health Check

```http
GET /api/v1/health
```

Authentication: Not required on the local server.

Response:

```json
{
  "data": {
    "status": "OK",
    "version": "0.1.0",
    "apiVersion": "v1",
    "database": "CONNECTED"
  }
}
```

Do not expose sensitive system information through this endpoint.

## 7.2 Server Information

```http
GET /api/v1/system/info
```

Authentication: Desktop only.

Response:

```json
{
  "data": {
    "applicationVersion": "0.1.0",
    "apiVersion": "v1",
    "serverStatus": "RUNNING",
    "lanEnabled": true,
    "supportedLocales": ["en", "it"]
  }
}
```

## 7.3 Network Information

```http
GET /api/v1/system/network
```

Authentication: Desktop only.

Response:

```json
{
  "data": {
    "addresses": [
      {
        "address": "192.168.1.50",
        "port": 47820,
        "protocol": "http"
      }
    ],
    "lanEnabled": true
  }
}
```

The server must only return usable network interfaces and must not expose loopback or unrelated interfaces as LAN connection addresses.

## 7.4 Session Control

```http
POST /api/v1/session/start
POST /api/v1/session/stop
```

GM only. **Start** opens the LAN listener on the primary LAN address and the session port (§2.1) and answers with the addresses (same shape as §7.3). **Stop** tells the TVs and the tablet that the session is over (`session.completed`, §23.2), closes the listener, disconnects every device that came through it, and leaves assignments untouched. Both are idempotent. Starting without a usable LAN address answers `503 SERVICE_UNAVAILABLE`. From release 0.6 a session plays the open campaign: starting with no campaign open answers `409 CAMPAIGN_NOT_OPEN`, and while a session runs the open campaign cannot change (§8).

## 7.5 URL Layout

| Path | Served to |
|---|---|
| `/` , `/join`, `/interactive`, `/display`, `/player` | everyone: the `table-web` application, which declares the view it wants |
| `/gm/` | the GM only (a loopback connection, or a GM session cookie): the GM console |
| `/gm?key=…` | exchanges the GM key for a GM session cookie, then redirects to `/gm/` without the key |
| `/api/v1/*` | the API |
| `/socket.io` | the realtime gateway |

Whether a request comes from the GM's own computer is decided **only from the socket address** (loopback), never from `Host` or `X-Forwarded-For`.

---

# 8. Campaign Endpoints

All campaign endpoints are available to the GM.

> **Release 0.6: the campaign library (ADR-030).** A campaign is a folder; the library is the installation's list of the campaign folders the console knows. Every library route is reachable **only from the GM's own computer** (a loopback connection): a GM console opened over the LAN with the GM key gets `403 FORBIDDEN`, because a campaign folder may carry code that runs in the server (from 0.7). The sections 8.1–8.6 below are the target model of release 0.9 (status, settings, archive and delete); in 0.6 only this block is built.
>
> ```text
> GET  /api/v1/campaigns                          the library
> POST /api/v1/campaigns                          { "name": "…" }   a new campaign folder under <data>/campaigns/<name>/ (the portable rule, DOMAIN_MODEL §11.2a)  ->  201 { "data": { "id": "…" } }
> POST /api/v1/campaigns/add-folder               { "path": "/…/Forgotten Keep" }   an existing campaign folder  ->  201 { "data": { "id": "…" } }
> POST /api/v1/campaigns/:campaignId/locate       { "path": "…" }   the new place of an unavailable campaign  ->  204
> POST /api/v1/campaigns/:campaignId/open         ->  204 (closes the campaign open before it)
> POST /api/v1/campaigns/close                    ->  204 (no campaign open; idempotent)
> POST /api/v1/campaigns/:campaignId/confirm-pack  the GM allows this campaign's pack code to run here; an open campaign is reopened with it  ->  204
> POST /api/v1/campaigns/:campaignId/forget       remove from library: forgets the path, never deletes a file  ->  204
> POST /api/v1/campaigns/:campaignId/archive      put a closed campaign away (release 0.8)  ->  204
> POST /api/v1/campaigns/:campaignId/unarchive      bring an archived campaign back, exactly as it was  ->  204
> PATCH /api/v1/campaigns/:campaignId             { "name": "…" }   the open campaign only  ->  204
> PUT /api/v1/campaigns/:campaignId/description   { "description": "…" | null }   the open campaign only; blank or null clears it; over 500 characters is 400 VALIDATION_ERROR (field `description`, `TOO_LONG`)  ->  204
> ```
>
> - **The library** lists each campaign with `id`, `name`, `path`, `open` (at most one is `true`), `description` (the folder's, `null` if none), `archived` (release 0.8), `lastOpenedAt` and `availability`: `AVAILABLE`, `MISSING` (the folder is not there: an unplugged drive, a renamed folder), `TOO_NEW` (written by a newer InnBoard) or `LOCKED` (another running InnBoard holds it). It is GM-only data and never part of a table snapshot.
> - **Create** asks only for a name (the portable rule, so at most 80 characters); there is no choice of location yet (a later beta). **Add from folder** takes a path: the desktop app fills it from Electron's native folder picker; a browser on the same computer types it.
> - **Open** refuses `MISSING`, `TOO_NEW` and `LOCKED` campaigns, with the codes below. A campaign from an older InnBoard is upgraded on open, after a copy of its database is taken. At start-up the server reopens the campaign open before, if it can; otherwise no campaign is open and the console starts on the library.
> - **Identity:** the id is stored inside the folder. Adding or locating a folder whose id belongs to another library entry is refused, naming that entry: a copied folder is a backup, not a second campaign. Locating a folder whose id is not the entry's own is refused too.
> - **While a session runs** (§7.4) the open campaign is locked: create, add, locate, open, close and forget answer `409 SESSION_RUNNING` and change nothing. Reading the library and renaming the open campaign still work, and so does every content route.
> - **Pack confirmation (ADR-032).** Each entry also carries `hasPack` (the folder holds pack code) and `packConfirmed`. A campaign with a pack that is not confirmed still opens, but its pack is never loaded: every drawn map is `DRAWING_UNAVAILABLE` and no pack code runs, until `confirm-pack`. A campaign created here is confirmed from the start; a folder added from elsewhere (including one copied from another computer) asks. The answer belongs to the installation (a column of the library), never to the folder. `confirm-pack` is refused while a session runs (`409 SESSION_RUNNING`) and for an unknown entry (`404 CAMPAIGN_NOT_FOUND`). Neither field is in any snapshot: a table device never receives them.
> - **Opening and closing** drop the stored references to devices the installation no longer knows (holds and screen targets, ADR-023 amended), and every connected console receives its snapshot again.
>
> *As built so far (studio ticket 02):* list, create, open and close, GM only (loopback only arrives with Add from folder). Each library entry also carries `createdAt`; the list is the most recently opened first. `availability` is `AVAILABLE` or `MISSING` until the version and lock checks arrive. Opening a `MISSING` campaign is `CAMPAIGN_UNAVAILABLE` with detail `MISSING`, and the campaign open before stays open. With no campaign open, a content route answers `409 CAMPAIGN_NOT_OPEN`.
>
> *As built (studio ticket 06):* add-folder, locate, forget and rename, and every library route answers only on a loopback connection (`403 FORBIDDEN`, detail `loopback`, to a console holding the GM key over the LAN and to every device). `availability` is now the full set, worked out on each read from the folder itself (its campaign row, its schema version, its lock), in this order: `MISSING` (not a folder, not a campaign, or the folder holds another campaign's id), `TOO_NEW`, `LOCKED`. A folder written by a newer InnBoard is refused when added (`CAMPAIGN_UNAVAILABLE`, `TOO_NEW`). The copy of a campaign already in the library is `CAMPAIGN_ALREADY_IN_LIBRARY` with detail `ALREADY_IN_LIBRARY` and `params` `{ id, name }` of the entry that has it. Locating the open campaign is `409 CONFLICT` (`CAMPAIGN_IS_OPEN`); forgetting it closes it first. Rename writes the campaign's own folder first, then the library. The lock is `campaign.lock` in the folder (`{ pid, installationId }`, the installation id kept in `<data>/installation-id`): a live holder refuses the open (`LOCKED`), a lock whose process is gone or that cannot be read is taken over, and it is let go on close, on opening another campaign and on quit. An older campaign is copied to `campaign.sqlite.bak-<version>` before it is upgraded on open. It is first backed up (an automatic backup); if that fails the open is `409 CAMPAIGN_UNAVAILABLE` (`BACKUP_FAILED`) and nothing is migrated (1.0, ADR-040).
>
> Refusals, each changing nothing: `VALIDATION_ERROR` (`400`, a name or path that is not one); `CAMPAIGN_NOT_FOUND` (`404`); `CAMPAIGN_FOLDER_INVALID` (`422`, details `NOT_A_FOLDER`, `NOT_A_CAMPAIGN`, `FOLDER_EXISTS` when creating, `NOT_THIS_CAMPAIGN` when locating); `CAMPAIGN_ALREADY_IN_LIBRARY` (`409`, with the id of the entry that has it); `CAMPAIGN_UNAVAILABLE` (`409`, detail `MISSING`, `TOO_NEW`, `LOCKED` or `BACKUP_FAILED`); `CAMPAIGN_NOT_OPEN` (`409`, renaming a campaign that is not open); `SESSION_RUNNING` (`409`).

> **Archive (release 0.8).** The flag is on the library entry, never in the folder, so archiving works on an unavailable campaign and writes nothing into a folder that is not open. **Archive** and **unarchive** are GM-computer-only like the other library routes, idempotent, and refused with `SESSION_RUNNING` while a session runs. Archiving the open campaign is `409 CAMPAIGN_IS_OPEN` (close it first). **Open, locate, confirm-pack and rename** of an archived entry are `409 CAMPAIGN_ARCHIVED`; **forget** still works on one. Start-up never reopens an archived entry: it lands on the library. Archiving never deletes or moves a folder. Every refusal changes nothing.

> **Backups (release 0.10, ADR-038).**
>
> ```text
> POST   /api/v1/campaigns/:campaignId/backups                 Back up now: a manual backup of the open campaign  ->  204
> GET    /api/v1/campaigns/:campaignId/backups                 the open campaign's backups, newest first          ->  200
> POST   /api/v1/campaigns/:campaignId/backups/:file/restore   restore in place                                   ->  204
> DELETE /api/v1/campaigns/:campaignId/backups/:file           delete a manual backup                             ->  204
> GET    /api/v1/campaigns/orphan-backups                      backups of campaigns not in the library            ->  200
> POST   /api/v1/campaigns/:campaignId/backups/:file/rebuild   { "path": "…" }  rebuild a lost or removed one     ->  204
> ```
>
> Each listed backup is `{ file, kind: auto|manual, createdAt, size, session: { number, title, startedAt } | null }`; `size` is the bytes it added (its zip plus the pooled uploads no older backup lists), and `session` is `null` when it followed none or the campaign no longer has that record. **Restore** takes a manual backup of the current state, replaces the folder's contents (path and id unchanged; `campaign.sqlite.bak-*`, `.pack-confirmed` and links stay) and reopens the campaign; it is `409 SESSION_RUNNING` during a session, and `422 ARCHIVE_INVALID` (also `MISSING_UPLOAD`, `ALTERED_UPLOAD`, `FOREIGN_BACKUP`) with nothing written. **Delete** also prunes the pool, and is `409 CONFLICT` (`AUTOMATIC_BACKUP`) for an automatic one. An unknown `file` is `404 NOT_FOUND`.
>
> **Lost folders and orphans.** `GET …/backups` also answers for an entry whose folder is `MISSING` (every `session` is then `null`). `orphan-backups` is `[{ id, name, backups }]` for each campaign id with backups and no library entry, named as its newest readable backup names it; **Delete** removes any of theirs, automatic ones too. **Rebuild** puts the backup into `path`, which must be empty or not there yet: a lost entry then points there, a removed campaign is added back with its id and its pack not confirmed. It is `409 SESSION_RUNNING` during a session, `409 CONFLICT` (`CAMPAIGN_NOT_LOST`) for an entry whose folder is there, `409 CAMPAIGN_ARCHIVED`, `409 CAMPAIGN_ALREADY_IN_LIBRARY` (the path is another entry's), `422 CAMPAIGN_FOLDER_INVALID` (`FOLDER_NOT_EMPTY`, `NOT_A_FOLDER`) and `422 ARCHIVE_INVALID` as for restore, with the path left as it was.
>
> GM-computer-only like the other library routes, and, rebuild apart, allowed while a session runs. Apart from the cases above, a campaign that is not open is `409 CAMPAIGN_NOT_OPEN`. No route serves a backup file. Automatic backups need no route: End session makes one without waiting for it, and so does the open that closes a session left open. When an automatic one fails, the GM's `campaign` slice carries `backupFailed: true` until a backup of that campaign succeeds; no table device ever receives it.
>
> **The demo campaign (ADR-038, amendment).**
>
> ```text
> GET  /api/v1/campaigns/demo   has this installation made a demo copy?   ->  200 { data: { tried } }
> POST /api/v1/campaigns/demo   { language: "en" | "it" }                 ->  201 { data: { id } }
> ```
>
> The server imports its own export for that language: the request carries no bytes and no path. Unlike an import, the copy's pack code is confirmed, its name is numbered when the library already has it, and it is opened. `tried` becomes true only on success, and a failure leaves no campaign. It is `409 SESSION_RUNNING` during a session, `404 NOT_FOUND` where no export is shipped, and GM-computer-only.
>
> **Export and import (release 0.10, ADR-038).**
>
> ```text
> POST /api/v1/campaigns/:campaignId/export   the open campaign as one zip           ->  200 application/zip
> POST /api/v1/campaigns/import               a new campaign from an export's bytes  ->  201 { data: { id } }
> ```
>
> **Export** answers with the file itself and the name to save it under (`content-disposition`, `<campaign name> <date>.zip`, UTC date); it is allowed while a session runs. It is `409 CONFLICT` (`UNPORTABLE_NAMES`, `params.paths`) while the folder holds a name that breaks the portable rule. **Import** takes the zip as the request body (`content-type: application/zip`) and makes a campaign with a new id in `<data>/campaigns/<name>` (`<name> 2`, … when taken), not opened, its pack code not confirmed whatever the archive says. It is `409 SESSION_RUNNING` during a session, and `422 ARCHIVE_INVALID` (also `NOT_AN_EXPORT` for a backup's zip, `UNREADABLE` for a database that cannot be used) with nothing written. Both are GM-computer-only.
>
> Reading an archive (restore and import) refuses with `422 ARCHIVE_INVALID`, whose detail code is `UNREADABLE`, `NO_MANIFEST`, `UNKNOWN_FORMAT`, `TOO_NEW`, `UNSAFE_PATH`, `SYMLINK`, `BAD_NAME`, `TOO_LARGE` or `TOO_MANY_ENTRIES` (`params.path` names the entry at fault, where one is). Nothing is written.

## 8.1 List Campaigns

```http
GET /api/v1/campaigns
```

Query parameters:

```text
?page=1&limit=20&status=ACTIVE
```

Response:

```json
{
  "data": [
    {
      "id": "a5a6c1f8-4a3e-4b0f-8e65-2d92a1c81b23",
      "name": "The Forgotten Keep",
      "description": "A fantasy adventure.",
      "status": "ACTIVE",
      "rulesetId": null,
      "settings": {
        "defaultVisibility": "PRIVATE",
        "allowPlayerCharacterEditing": false,
        "defaultLocale": "en"
      },
      "createdAt": "2026-11-23T15:30:00.000Z",
      "updatedAt": "2026-11-23T15:30:00.000Z"
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 1,
    "totalPages": 1
  }
}
```

## 8.2 Create Campaign

```http
POST /api/v1/campaigns
```

Request:

```json
{
  "name": "The Forgotten Keep",
  "description": "A fantasy adventure.",
  "rulesetId": null,
  "settings": {
    "defaultVisibility": "PRIVATE",
    "allowPlayerCharacterEditing": false,
    "defaultLocale": "en"
  }
}
```

Response: `201 Created`

## 8.3 Get Campaign

```http
GET /api/v1/campaigns/:campaignId
```

Response: `200 OK`

## 8.4 Update Campaign

```http
PATCH /api/v1/campaigns/:campaignId
```

Request:

```json
{
  "name": "The Forgotten Keep - Revised",
  "description": "Updated description."
}
```

Only supplied fields are modified.

Response: `200 OK`

## 8.5 Archive Campaign

```http
POST /api/v1/campaigns/:campaignId/archive
```

Response: `200 OK`

## 8.6 Delete Campaign

```http
DELETE /api/v1/campaigns/:campaignId
```

Permanent deletion requires explicit confirmation through an additional request field or dedicated confirmation workflow.

Campaign deletion must account for all dependent records and assets.

Response: `204 No Content`

---

# 9. Session Endpoints

## 9.1 List Sessions

```http
GET /api/v1/campaigns/:campaignId/sessions
```

Query parameters:

```text
?page=1&limit=20&status=PLANNED
```

## 9.2 Create Session

```http
POST /api/v1/campaigns/:campaignId/sessions
```

Request:

```json
{
  "title": "Session 01 - The Arrival",
  "description": "The party arrives at the village.",
  "scheduledAt": "2026-12-01T19:00:00.000Z"
}
```

The campaign ID is taken from the URL and must not be trusted from the request body.

## 9.3 Get Session

```http
GET /api/v1/sessions/:sessionId
```

## 9.4 Update Session

```http
PATCH /api/v1/sessions/:sessionId
```

Request:

```json
{
  "title": "Session 01 - Revised",
  "description": "Updated session description."
}
```

The client cannot directly set lifecycle timestamps or bypass state transitions.

## 9.5 Start Session

```http
POST /api/v1/sessions/:sessionId/start
```

Request:

```json
{
  "initialMapId": null
}
```

Server behavior:

1. Validate that the session exists.
2. Verify that its campaign is active.
3. Verify that no other session is active in the campaign.
4. Change status to `ACTIVE`.
5. Set `startedAt`.
6. Create the ActiveSession record.
7. Publish `session.started`.

Response:

```json
{
  "data": {
    "sessionId": "a5a6c1f8-4a3e-4b0f-8e65-2d92a1c81b23",
    "status": "ACTIVE",
    "startedAt": "2026-11-23T15:30:00.000Z"
  }
}
```

## 9.6 End Session

```http
POST /api/v1/sessions/:sessionId/end
```

Server behavior:

1. Verify that the session is active.
2. Set status to `COMPLETED`.
3. Set `endedAt`.
4. Close the ActiveSession.
5. Publish `session.completed`.
6. Update connected clients.

Response: `200 OK`

## 9.7 Cancel Session

```http
POST /api/v1/sessions/:sessionId/cancel
```

Only planned sessions or active sessions may be cancelled according to the domain lifecycle rules.

## 9.8 Get Active Session

```http
GET /api/v1/campaigns/:campaignId/active-session
```

Response:

```json
{
  "data": null
}
```

Or:

```json
{
  "data": {
    "sessionId": "a5a6c1f8-4a3e-4b0f-8e65-2d92a1c81b23",
    "status": "ACTIVE",
    "startedAt": "2026-11-23T15:30:00.000Z",
    "currentMapId": null
  }
}
```

---

# 10. Session Notes Endpoints

Session notes are private to the GM by default.

## 10.1 List Notes

```http
GET /api/v1/sessions/:sessionId/notes
```

GM access only for private notes.

## 10.2 Create Note

```http
POST /api/v1/sessions/:sessionId/notes
```

Request:

```json
{
  "title": "Important clues",
  "content": "The merchant knows more than he admits.",
  "visibility": "PRIVATE"
}
```

## 10.3 Update Note

```http
PATCH /api/v1/notes/:noteId
```

## 10.4 Delete Note

```http
DELETE /api/v1/notes/:noteId
```

The backend must enforce the visibility policy when listing or retrieving notes.

---

# 11. Player Endpoints

Players belong to a campaign.

The initial implementation does not require player accounts.

## 11.1 List Players

```http
GET /api/v1/campaigns/:campaignId/players
```

GM only.

## 11.2 Create Player

```http
POST /api/v1/campaigns/:campaignId/players
```

Request:

```json
{
  "displayName": "Alex",
  "notes": null
}
```

## 11.3 Get Player

```http
GET /api/v1/players/:playerId
```

The GM may retrieve all player data. A player device may retrieve only its own authorized profile and permitted information.

## 11.4 Update Player

```http
PATCH /api/v1/players/:playerId
```

GM only for general profile information.

## 11.5 Deactivate Player

```http
POST /api/v1/players/:playerId/deactivate
```

Deactivation does not delete associated characters or historical session records.

---

# 12. Character Endpoints

> **As built in release 0.4 (ADR-026).** Characters belong to the installation until campaigns exist, so the URLs carry no campaign and a character is only a name. All of these are GM only:
>
> ```text
> GET    /api/v1/characters                    every character and which phone holds it
> POST   /api/v1/characters                    { "name": "Mira" }  ->  201 { "data": { "id": "…" } }
> PATCH  /api/v1/characters/:id                { "name": "Mirabel" }  ->  204
> DELETE /api/v1/characters/:id                ->  204 (its token, its placements, its portrait, and the phone's hold go with it)
> PUT    /api/v1/characters/:id/portrait       the raw PNG or JPEG as the body  ->  204 (0.8: cropped square from the middle, scaled to at most 256 px, stored as a PNG; replaces the old one)
> DELETE /api/v1/characters/:id/portrait       ->  204 (back to the initial)
> GET    /api/v1/portraits/:assetId            the picture, `private, no-store` (0.8): the GM any, a device only one its own snapshot references; anyone else the plain 404
> POST   /api/v1/join-qr/character/:id         a single-use code, five minutes, replaced by the next one for that character
> ```
>
> **From release 0.6** characters belong to the open campaign and these paths move under `/api/v1/campaigns/:campaignId` (§6.5), the character QR code included (`POST /api/v1/campaigns/:campaignId/join-qr/character/:id`). Deleting a character also forgets its holds in that campaign. **From release 0.8** a character also has a portrait (`avatarAssetId`). Every `characters` module carries a `portrait` address (`null` for none): the GM's for every character; a phone's for the character it holds and the characters nobody holds (what its picker offers), and `null` for the rest; a tablet's and TV's for the characters the Idle screen lists, which are the ones no phone holds. The picture route answers a device only if the snapshot built for it carries that address. The other fields below (`playerId`, `visibility`, `systemData`) are the target model and arrive in a later release.

## 12.1 List Characters

```http
GET /api/v1/campaigns/:campaignId/characters
```

## 12.2 Create Character

```http
POST /api/v1/campaigns/:campaignId/characters
```

Request:

```json
{
  "playerId": null,
  "name": "Arannis",
  "description": "An elven ranger.",
  "avatarAssetId": null,
  "visibility": "CAMPAIGN",
  "systemData": {}
}
```

## 12.3 Get Character

```http
GET /api/v1/characters/:characterId
```

## 12.4 Update Character

```http
PATCH /api/v1/characters/:characterId
```

Players may edit their own character only if the campaign allows player character editing.

The server must verify ownership.

## 12.5 Delete Character

```http
DELETE /api/v1/characters/:characterId
```

GM only.

---

# 13. Note Endpoints

The GM's notes (ADR-037, DOMAIN_MODEL §11): Markdown files in the campaign folder. Every path is under `/api/v1/campaigns/:campaignId` (§6.5). **Every route is the GM's**: any other device is refused before anything is read, and no note, name or text reaches a snapshot. A note is addressed by its **name** (URL-encoded), unique across folders without regard to case.

```ts
interface NoteSummary { name: string; folder: string; kind: "npc" | "item" | "location" | "enemy" | "session-script" | "key-moment" | "free" }
interface Note extends NoteSummary { content: string } // the whole file
```

## 13.1 List and Read

```http
GET /api/v1/campaigns/:campaignId/name-problems  → { "data": [{ "path": "notes/Why?.md", "code": "BAD_NAME", "params": { "character": "?" } }] }
GET /api/v1/campaigns/:campaignId/notes          → { "data": NoteIndexEntry[] }   (by folder, then name)
GET /api/v1/campaigns/:campaignId/notes?q=text   → the entries whose name, alias, tag or text contains it
GET /api/v1/campaigns/:campaignId/notes/:name    → { "data": Note }
```

`name-problems` is everything in the campaign folder that breaks the portable-name rule (DOMAIN_MODEL §11.2a): `path` relative to the folder (`.` is the folder itself), the code above or `COLLIDES`. Nothing is renamed.

The list reads the folder each time, so a file dropped into `notes/` is there when the campaign opens; one without a `kind` is a `free` note. Unknown name: `404 NOTE_NOT_FOUND`.

A `NoteIndexEntry` is a `NoteSummary` plus `aliases` and `tags` (frontmatter lists), `links` and `backlinks`. Each link is `{ target, text?, resolved }`, where `resolved` is `{ type: "note" | "dungeon" | "map" | "handout", name }` or `null` for an unresolved link, tried in that order (a note by name, then by alias; then a dungeon, a map by its GM name, a handout by its title; every comparison ignores case). `backlinks` are the names of the other notes linking here by name or alias. The index is built from the files on every call and stored nowhere: 1,000 notes of 5 KB with 100 links each answer in about 0.3 s (6.8 MB), far above a real campaign. `q` is searched case-insensitively; an empty `q` is the whole list.

## 13.2 Create

```http
POST /api/v1/campaigns/:campaignId/notes
```

```json
{ "name": "Mira", "kind": "npc", "folder": "NPCs/Allies", "language": "it" }
```

`folder` is optional: the kind's default folder, named in `language` (`en` or `it`, the console's), is used and made. The note starts from the kind's template in that language. `201` with the `Note`. A bad name, folder or kind is `400 VALIDATION_ERROR` (field and code in `details`: `REQUIRED`, `TOO_LONG` `{ max }`, `BAD_NAME` `{ character }`, `BAD_EDGE`, `RESERVED` `{ word }`; the same codes refuse a new campaign's name); a name already used, in any folder and in any case, is `409 CONFLICT` with `NAME_TAKEN`. A refusal writes nothing.

## 13.3 Update, Rename and Move

```http
PUT  /api/v1/campaigns/:campaignId/notes/:name        { "content": "---\nkind: npc\n---\n…" }  → 204
POST /api/v1/campaigns/:campaignId/notes/:name/move   { "folder": "NPCs/Foes" }                  → 204
POST /api/v1/campaigns/:campaignId/notes/:name/rename { "to": "Mirelle" }                         → 204
```

`PUT` replaces the whole file; the server keeps exactly what it was sent, so a note's frontmatter is never rewritten. More than **256 KiB** is `413 PAYLOAD_TOO_LARGE`. A move changes the folder only (made if needed); the note keeps its name, its text and so its kind. A rename gives the note a new name (same rules and `NAME_TAKEN` as a create, field `to`) and rewrites every `[[old name]]` and `[[old name|text]]` in every note of every folder, the shown text kept; links written to an alias are left alone. It is all or nothing: if any write fails, every file is put back as it was.

## 13.4 Delete

```http
DELETE /api/v1/campaigns/:campaignId/notes/:name   → 204
```

The console asks for confirmation before it calls this. The file is removed; links to it become unresolved.

---

## 13.5 Sessions

The records Start session writes (DOMAIN_MODEL §6), browsable. GM-only like the notes; none of it is in any snapshot.

```http
GET    /api/v1/campaigns/:campaignId/sessions       → { "data": SessionSummary[] }   (newest first)
GET    /api/v1/campaigns/:campaignId/sessions/:id   → { "data": Session }
PUT    /api/v1/campaigns/:campaignId/sessions/:id   body { title?: string | null, notes?: string }   → 204
DELETE /api/v1/campaigns/:campaignId/sessions/:id   → 204
```

A `SessionSummary` is `{ id, number, title, status, startedAt, endedAt, lastAliveAt }` (ISO 8601); a `Session` adds `notes`. `number` is the position by start time among the campaign's sessions, computed on every read, so a delete renumbers the later ones. The default name "Session N · date" is made by the client; `title` is the GM's own, or `null`. `PUT` sets what is given: a `null` or blank title takes it away, the title is at most 80 characters and the notes at most 50,000 (`400 VALIDATION_ERROR`, `TOO_LONG`, and nothing is written). Unknown id: `404 NOT_FOUND`. Deleting the session that is running: `409 SESSION_ACTIVE`, nothing changes.

## 13.6 Played Scene Marks

The scenes of the session scripts that the GM marked played (DOMAIN_MODEL §6a). GM-only; none of it is in any snapshot.

```http
GET /api/v1/campaigns/:campaignId/scene-marks   → { "data": { "marks": SceneMark[], "current": string | null } }
PUT /api/v1/campaigns/:campaignId/scene-marks   body { script: string, scene: string, played: boolean }   → 204
```

A `SceneMark` is `{ script, scene, sessionId, at }`: the script's note name, the scene's `##` heading, the session it was marked in and when (ISO 8601), oldest first. `current` is the session script the story is at: the one with the most recently set mark, else the first by name, else `null`. `PUT` with `played: true` needs a running session (`422 BUSINESS_RULE_VIOLATION`, detail `SESSION_NOT_STARTED`); `played: false` works any time. Marking a marked scene again moves its mark to the running session. A script or scene that does not exist: `404 NOT_FOUND`. Renaming a note (§13.3) renames its marks; deleting a session deletes its marks.


Maps are managed through REST by the GM, and reach the table as part of the filtered snapshot (§22.6). In release 0.3 maps and dungeons belong to the installation (ADR-025); the URLs carry no campaign. **From release 0.6** they belong to the open campaign (ADR-030): every path of this section, `/api/v1/table/map` and the image addresses included, is under `/api/v1/campaigns/:campaignId` (§6.5). The active map is the campaign's own, so reopening a campaign shows the map it showed last.

Images are uploaded as the **raw request body** (`Content-Type: image/png` or `image/jpeg`), not as `multipart/form-data`: it needs no extra dependency, and a browser can send a `File` as it is. The server judges the bytes, not the declared type.

## 14.1 List Maps and Dungeons

```http
GET /api/v1/maps
```

GM only. Every dungeon with its maps, their areas and calibration. Non-GM devices receive their map only through the snapshot.

## 14.2 Dungeons

```text
POST   /api/v1/dungeons               { "name": "The Forgotten Keep" }
PATCH  /api/v1/dungeons/:dungeonId    { "name": "…", "position": 0 }
DELETE /api/v1/dungeons/:dungeonId
```

GM only. A dungeon can be deleted only when it has no maps (`409 CONFLICT`).

## 14.3 Create a Map from an Image

```http
POST /api/v1/maps?name=Map%201&dungeonId=<uuid>&caption=The%20cellar
Content-Type: image/png

<the image bytes>
```

GM only. `name` (1 to 80 characters) and `dungeonId` are required: the server cannot choose a translated default name for a first dungeon, so the console creates one before the first upload. `caption` is optional. The grid starts at 70 px squares with the origin at the top-left corner of the image, ready to be calibrated. The first map ever created becomes the active map.

Errors: `422` `ASSET_INVALID` (not a PNG or JPEG, too small, too large in pixels), `413` `PAYLOAD_TOO_LARGE` (over 30 MB), `404` for an unknown dungeon.

A body over the limit is refused before it is read, and the server closes the connection. Depending on timing the client receives the `413` or only a broken connection (a browser reports a network failure), so **the client checks the size before sending**; the console does, and tells the GM the limit. Nothing is stored in either case.

## 14.4 Update a Map

```http
PATCH /api/v1/maps/:mapId
```

```json
{
  "name": "Map 1",
  "caption": "The cellar",
  "dungeonId": "…",
  "position": 0,
  "grid": { "enabled": true, "cellSize": 70, "offsetX": 12, "offsetY": 4 }
}
```

Every field is optional. A calibration that makes no sense is refused with `422 BUSINESS_RULE_VIOLATION` and changes nothing.

## 14.5 Replace the Image, Delete a Map

```text
PUT    /api/v1/maps/:mapId/image          raw image body: replaces the original
DELETE /api/v1/maps/:mapId
```

Replacing the original while a player version exists is allowed only when the new image has the same size (otherwise remove the player version first). The active map cannot be deleted (`409 CONFLICT`). The files of an image that is no longer used by any map are removed.

## 14.6 Player Version

```text
PUT    /api/v1/maps/:mapId/player-asset   raw image body
DELETE /api/v1/maps/:mapId/player-asset
```

The same picture with the secrets erased. It must have exactly the pixel size of the original (`422` otherwise). Non-GM devices receive only this image; without it they receive the original (see DOMAIN_MODEL §15.3).

## 14.7 Download the Image

```http
GET /api/v1/maps/:mapId/image?k=<fingerprint>
GET /api/v1/maps/:mapId/image?variant=original|player      (GM only)
```

- **GM:** any map. `variant` chooses the original or the player version; the default is the original.
- **Everyone else:** only the **active** map, and only the version a player may see: the player version if there is one, else the original. Any other map answers `404`, exactly as if it did not exist.

The `k` value is a fingerprint of the file, so the address changes when the image changes and the response can be cached for a year (`Cache-Control: private, max-age=31536000, immutable`). It is never a file path, a storage key or an asset identifier.

## 14.7a Drawn Maps

A **drawn map** (`source: "DRAWING"`) is drawn by the open campaign's pack code instead of being an uploaded picture (ADR-032). It appears in the GM's `maps` slice with `source: "DRAWING"`, no player version to upload and no areas; its `originalUrl` is the drawing's address and its `playerUrl` the address of the table's drawing, for the console's Player view (`null` when the map cannot be drawn). For a table device it is the same `map` as an image map's (caption, size, grid, `imageUrl`), with **no covers**: a hidden room is already solid wall in the table's drawing.

**A map that cannot be drawn** (the pack did not load, or its drawing is missing, malformed or throws when drawn) never stops the campaign opening. In the GM's `maps` slice the map carries `error: "DRAWING_UNAVAILABLE"` (`null` otherwise, and always `null` on an image map); the console translates it. A table device receives the same `map` with `unavailable: true`, an empty `imageUrl` and no covers, and shows "map not available": no code, message, stack, path, drawing id or name reaches it. The cause stays in the server's log.

```http
GET /api/v1/campaigns/:campaignId/maps/:mapId/drawing.svg?k=<render key>
GET /api/v1/campaigns/:campaignId/maps/:mapId/drawing.svg?k=<render key>&variant=player   (GM only)
```

- **GM:** any drawn map, drawn for the GM (hidden rooms, switched-off overlays as ghosts, the GM's name for the map). With `variant=player`, the same map as the table would draw it, whether or not it is the active one; its `k` is the table's render key. Any other `variant` is ignored, and a device that is not the GM gets the table's drawing whatever it asks for.
- **A map that cannot be drawn** answers the GM `422 DRAWING_UNAVAILABLE` and everyone else `404`.
- **Everyone else:** only the **active** drawn map, drawn for the table, and only for an assigned device. Anything else (another map, an image map, an unknown id, a waiting or unknown device, a drawing that cannot be drawn) answers `404`, exactly as if the map did not exist.
- The response is `image/svg+xml` with `Cache-Control: private, no-store`. The picture is the whole drawing at one size for both classes, so a token's square is the same on every screen.
- `k` is the **render key**, a short fingerprint carried in the picture address in the snapshot, never the SVG itself. For the table it changes when what the table sees changes (a room revealed, an overlay switched on, a display option, the caption) and not for what only the GM sees (the GM's name for the map, the calibration, a room that stays hidden). A client fetches the picture again when the address changes. The key grants nothing: the route decides.

```http
POST /api/v1/campaigns/:campaignId/maps/drawn
{ "name": "Tower", "caption": "Ground floor", "dungeonId": "<uuid>", "drawingRef": "castle/floor-1",
  "settings": { "revealed": { "hall": true }, "overlays": {}, "options": { "grid": true, "coords": true, "lights": true } } }
```

GM only; `201` with the new map's id. This is what the studio's "Add drawn map" control calls. The pack must provide `drawingRef`: the map's size and its starting grid come from the drawing. `settings` is optional (nothing revealed, no overlay on, every display option on). A pack that did not load, or a drawing the pack does not have, is `422 DRAWING_UNAVAILABLE`; the cause stays in the server's log and never in the answer. **One map per drawing:** a drawing a map already uses is `422 BUSINESS_RULE_VIOLATION` with the detail `DRAWING_IN_USE`, and nothing changes.

```http
GET /api/v1/campaigns/:campaignId/drawings
```

GM only, `Cache-Control: no-store`. The drawings the open campaign's pack provides, in the order it lists them, and whether a map already uses each: `{ "data": [ { "drawingRef": "castle/floor-1", "used": true } ] }`. The studio offers only the unused ones. A campaign with no pack, or a pack that did not load, answers an empty list. A table device is refused. The picture, player-version and area routes (§14.3 to §14.8) answer `422` (`DRAWN_MAP`) for a drawn map.

```http
PATCH /api/v1/campaigns/:campaignId/maps/:mapId/drawn
{ "revealed": { "vault": true }, "overlays": { "barricade": true }, "options": { "lights": false } }
```

GM only; `204` once saved, and every screen is redrawn from the snapshot that follows (the render key changes for each class that sees a difference). One command reveals or hides rooms (`revealed`, by the drawing's room id), switches overlays (`overlays`, by overlay id, off by default) and display options (`options`: `grid`, `coords`, `lights`, on by default). Every part is optional and is all-or-nothing together. The GM's map carries `drawn: { rooms: [{ id, label, revealed, rects }], overlays: [{ id, label, on }], options }` (`null` on an image map). `rects` are the room's places in the picture, `{ x, y, width, height }` in the map's own units (those of its `width` and `height`, whatever the grid's calibration), so that the console can reveal a room where the GM clicks it; a table device never receives rooms, their places, overlays or options, by id or by name.

- An id the drawing does not have, a value that is not a boolean, or an unknown option is `400 VALIDATION_ERROR` (field `revealed`, `overlays` or `options`), and nothing changes.
- An **image map** has no rooms, overlays or options: `422 BUSINESS_RULE_VIOLATION` (`NOT_A_DRAWN_MAP`). Reveal its areas with §14.8.
- Naming rooms or overlays needs the drawing: a pack that cannot describe it answers `422 DRAWING_UNAVAILABLE`. Display options alone need no drawing.
- An unknown map is `404`. A tablet, a TV, a phone, a waiting device and an unknown caller are refused.
- The state is saved with the map: it survives closing and reopening the campaign and a restart.

## 14.8 Areas

```text
GET    /api/v1/maps/:mapId/areas
POST   /api/v1/maps/:mapId/areas        { "name": "Vault", "column": 3, "row": 5, "width": 4, "height": 3, "hidden": true }
PATCH  /api/v1/map-areas/:areaId
DELETE /api/v1/map-areas/:areaId
```

GM only; non-GM devices never receive the list. An area outside the grid is refused with `422`.

## 14.9 The Active Map

```http
PUT /api/v1/table/map        { "mapId": "<uuid>" }     (or null to show nothing)
```

GM only. Every connected device receives its snapshot with the new map. Activating a map does not change the map.

## 14.10 Map Layers (later)

```text
GET    /api/v1/maps/:mapId/layers
POST   /api/v1/maps/:mapId/layers

GET    /api/v1/map-layers/:layerId
PATCH  /api/v1/map-layers/:layerId
DELETE /api/v1/map-layers/:layerId
```

Create request:

```json
{
  "name": "Terrain",
  "type": "TERRAIN",
  "order": 1,
  "isVisible": true,
  "isLocked": false,
  "data": {}
}
```

Layer data must be validated against its type-specific schema.

## 14.11 Map Revisions (later)

```text
GET  /api/v1/maps/:mapId/revisions
POST /api/v1/maps/:mapId/revisions

GET  /api/v1/map-revisions/:revisionId
POST /api/v1/map-revisions/:revisionId/restore
```

Revision snapshots are immutable.

Restoring a revision creates a new revision rather than modifying historical snapshots.

## 14.12 Tokens

Tokens follow the definition plus numbered instances model (DOMAIN_MODEL §34, ADR-018).

> **As built in release 0.4 (ADR-026).** Definitions belong to the installation, so the paths carry no campaign, and every call below is GM only. A non-GM device does not read tokens over REST: it receives the **visible** tokens of the active map in its filtered snapshot (the `tokens` module, §22.6), and nothing else. The GM's own list is `GET /api/v1/token-definitions` (every definition and every placement, hidden ones included).
>
> ```text
> GET    /api/v1/token-definitions
> POST   /api/v1/token-definitions                 { "name": "Goblin", "glyph": "G", "color": "#b23a3a" }  (glyph and color optional)
> PATCH  /api/v1/token-definitions/:id             a player character's token keeps the name of its character; `nameOnTv` (boolean, default false, also accepted on POST; 0.8) makes the TV write the definition's name under every visible instance, no number
> DELETE /api/v1/token-definitions/:id             a player character's token is deleted only with its character
> POST   /api/v1/maps/:mapId/tokens                { "definitionId": "…", "column": 3, "row": 5, "hidden": false, "count": 4 }  ->  201 { "data": { "ids": ["…"] } }
> PATCH  /api/v1/map-tokens/:id                    { "column": 4, "row": 5, "hidden": true }
> DELETE /api/v1/map-tokens/:id
> ```
>
> From release 0.6 definitions and placements belong to the open campaign, and these paths are under `/api/v1/campaigns/:campaignId` (§6.5).
>
> `count` is 1 to 20 and makes numbered instances on consecutive squares in reading order from the given one; the request is refused whole (`OUTSIDE_GRID`) if one would leave the grid. A player character takes `count` 1 and one placement per map (`PC_ALREADY_PLACED`). At most 200 placements per map (`TOO_MANY_TOKENS`).

```text
GET    /api/v1/campaigns/:campaignId/token-definitions
POST   /api/v1/campaigns/:campaignId/token-definitions
PATCH  /api/v1/token-definitions/:definitionId
DELETE /api/v1/token-definitions/:definitionId

GET    /api/v1/maps/:mapId/tokens
POST   /api/v1/maps/:mapId/tokens

PATCH  /api/v1/map-tokens/:instanceId
DELETE /api/v1/map-tokens/:instanceId
```

- `POST /maps/:mapId/tokens` (GM) takes `{ "definitionId": "…", "column": 3, "row": 5, "hidden": false, "count": 4 }`. `count` creates that many numbered instances from the one definition (Goblin 1 to Goblin 4).
  `column` and `row` go together, or both are left out: on a **drawn map** the tokens then appear on the drawing's spawn square, as the map's calibration sees it (the square holding the same spot of the picture); on an image map, or with only one of them, the request is a `400 VALIDATION_ERROR` (ADR-032).
- `GET /maps/:mapId/tokens` returns every instance to the GM and **only visible instances** to other devices.
- Definitions and instance edits are GM only. Token movement during a session uses Socket.IO (`map.token.move`, §23.3).

## 14.13 Map Export (later)

```http
GET /api/v1/maps/:mapId/export
```

The server generates an export containing the map configuration and referenced assets.

---

# 15. Handout Endpoints

Handouts belong to the installation until campaigns exist (ADR-028). **From release 0.6** they belong to the open campaign (ADR-030): every path of this section, the screens (§15.9) and the picture address (§15.10) included, is under `/api/v1/campaigns/:campaignId` (§6.5), and what each screen shows is the campaign's own, restored when it is reopened. Every route is **GM only** unless stated: a phone, a tablet, a TV and a waiting device get `403`. What a non-GM device sees of a handout arrives only in its filtered snapshot (§23.4).

## 15.1 List Handouts

```http
GET /api/v1/handouts
```

The whole library, in the order it was made, in the same shape as the GM's `handouts` snapshot slice (`Cache-Control: no-store`):

```json
{
  "data": {
    "handouts": [
      {
        "id": "4f0c…",
        "title": "The ferryman",
        "description": "Met at the river crossing.",
        "gmNotes": "He works for the smugglers.",
        "contentType": "DOCUMENT",
        "status": "DRAFT",
        "document": {
          "heading": "Oswin the ferryman",
          "subtitle": "Keeper of the river crossing",
          "sections": [{ "label": "Looks", "text": "Grey beard, one boot." }],
          "quote": "Two coppers, or swim."
        },
        "grantedTo": ["9b1d…"],
        "shownOn": [],
        "image": null,
        "createdAt": "2026-11-24T10:00:00.000Z",
        "updatedAt": "2026-11-24T10:05:00.000Z"
      },
      {
        "id": "9a2e…",
        "title": "The garrison",
        "description": "",
        "gmNotes": "",
        "contentType": "IMAGE",
        "status": "DRAFT",
        "document": null,
        "image": {
          "url": "/api/v1/handouts/9a2e…/image?k=0123456789ab",
          "width": 1600,
          "height": 900
        },
        "createdAt": "2026-11-25T10:00:00.000Z",
        "updatedAt": "2026-11-25T10:00:00.000Z"
      }
    ]
  }
}
```

`grantedTo` lists the characters holding a grant (§15.8), whatever the handout's status. `shownOn` lists the screens showing it (§15.9): `interactive` for the tablets, or a display device's id; it is empty unless the handout is published and has been shown.

A document has `document` and `image: null`; a picture has `image` and `document: null`. `image.url` is the address of §15.10: its `k` is a fingerprint of the file, so it changes when the picture is replaced. Neither a file name nor a storage key is ever sent.

## 15.2 Create a Document Handout

```http
POST /api/v1/handouts
```

```json
{
  "title": "The ferryman",
  "description": "Met at the river crossing.",
  "gmNotes": "He works for the smugglers.",
  "document": {
    "heading": "Oswin the ferryman",
    "subtitle": "Keeper of the river crossing",
    "sections": [{ "label": "Looks", "text": "Grey beard, one boot." }],
    "quote": "Two coppers, or swim."
  }
}
```

Only `title` and `document.heading` are required. A new handout is always a `DRAFT`; the body cannot set the status or the content type (unknown fields are `400`). Answers `201` with `{ "data": { "id": "…" } }`.

## 15.3 Create a Picture Handout

```http
POST /api/v1/handouts/image?title=…
```

The raw PNG or JPEG as the body (`Content-Type` `image/png`, `image/jpeg` or `application/octet-stream`), not multipart, as for maps (§14): the server judges the bytes, not the declared type. `title` is required (1–80 characters, as written; only white space at its ends is dropped). The description and the GM notes are written afterwards with `PATCH` (§15.4). Answers `201` with `{ "data": { "id": "…" } }`; the handout is a `DRAFT`.

Same limits and pixel checks as maps: not a PNG or JPEG is `ASSET_INVALID` (`422`, detail `NOT_AN_IMAGE`; also `IMAGE_TOO_SMALL` and `IMAGE_TOO_LARGE`), a body over 30 MB is `PAYLOAD_TOO_LARGE` (`413`, refused before it is read). A refused upload changes nothing and leaves no file behind. The console checks the size first and says the limit, because a browser reports the server's early refusal of a large body as a dropped connection.

## 15.4 Edit a Handout

```http
PATCH /api/v1/handouts/:handoutId
```

Any of `title`, `description`, `gmNotes` and `document` (which replaces the whole document; only a `DOCUMENT` has one), in any status. Answers `204`.

## 15.5 Replace a Picture

```http
PUT /api/v1/handouts/:handoutId/image
```

Raw body, as in §15.3. The handout keeps its id, title, description, GM notes, status, grants and screens; its `image.url` gets a new fingerprint and its `updatedAt` moves. The old file is deleted only when nothing else uses it: not another handout, and not a map holding the same bytes. Answers `204`.

Refusals change nothing: `HANDOUT_NOT_FOUND` (`404`); `ASSET_INVALID` (`422`) and `PAYLOAD_TOO_LARGE` (`413`) as in §15.3; `BUSINESS_RULE_VIOLATION` (`422`, detail `NOT_A_PICTURE`) for a `DOCUMENT` handout, which has no picture to replace (checked before the file is stored).

## 15.6 Delete a Handout

```http
DELETE /api/v1/handouts/:handoutId
```

For good, with its grants, what screens show of it and its picture file when nothing else uses it (another handout or a map holding the same bytes keeps the file). Answers `204`.

## 15.7 Publish, Archive, Unarchive

```http
POST /api/v1/handouts/:handoutId/publish
POST /api/v1/handouts/:handoutId/archive
POST /api/v1/handouts/:handoutId/unarchive
```

Draft → published; draft or published → archived; archived → draft. Each answers `204` and bumps the handout's `updatedAt`. Any other transition (publishing a handout that is not a draft, archiving an archived one, unarchiving one that is not archived) is `BUSINESS_RULE_VIOLATION` (`422`, with the detail `CANNOT_PUBLISH`, `CANNOT_ARCHIVE` or `CANNOT_UNARCHIVE`) and changes nothing. There is no direct unpublish: archive, then unarchive (ADR-028).

## 15.8 Grant and Revoke

```http
PUT    /api/v1/handouts/:handoutId/grants/:characterId
DELETE /api/v1/handouts/:handoutId/grants/:characterId
```

Both answer `204` and are idempotent: granting twice leaves one grant, and revoking a grant that is not there changes nothing. An unknown handout is `HANDOUT_NOT_FOUND` and an unknown character is `NOT_FOUND`, both `404`. A grant can be made on a handout in any status, but takes effect only while it is published; grants survive archive and unarchive, and are deleted with the handout or the character. The `PUT` and `DELETE` carry no body: the character is the one in the path.

## 15.9 Show on a Screen

```http
PUT /api/v1/table/screens/:target/handout
```

`{ "handoutId": "…" | null }`; the target is `interactive` (every tablet shares one) or the id of a display device the GM has assigned (each TV has its own), and `null` means back to the map. Answers `204`. GM only (a phone, a tablet, a TV and a waiting device are each refused with `403`).

- Showing a handout on a screen replaces what it showed. Only a published handout, a document or a picture, can be shown: any other status is `BUSINESS_RULE_VIOLATION` (`NOT_PUBLISHED`). A refusal changes nothing.
- An unknown handout is `HANDOUT_NOT_FOUND`; a target that is neither `interactive` nor an assigned display device (a phone, a waiting or disconnected device, an unknown id) is `NOT_FOUND`, also for `null`. Both are `404`.
- What each screen shows is persisted and survives a restart. It is forgotten when the handout is archived or deleted (the screen goes back to the map, and unarchiving the handout does not put it back), when the display device is disconnected, and when the device is given another class.

**From release 0.7.1** the table can also close what the tablet shows (ADR-034):

```http
DELETE /api/v1/devices/me/screen/handout
```

Like every path of this section it is under `/api/v1/campaigns/:campaignId`, and, as a state-changing call, it carries `X-View`. No body: it names neither a target nor a handout, and anything sent with it is ignored. It sends the `interactive` target back to the map, exactly as the `PUT` above with `null`; it can never show anything and never touches a TV. Answers `204`, also when the screen was already on the map. The console sees it in its snapshot (`shownOn`).

- Allowed to a device assigned `INTERACTIVE`, and to the GM's computer (which may stand in for the tablet).
- A TV, a phone and a waiting device (other than on the GM's own computer or session) are refused with `403` `FORBIDDEN`, whatever `X-View` says: the class is the GM's assignment. A browser that never joined, or a disconnected device, is `401` `UNAUTHORIZED`. A refusal changes nothing.

## 15.10 Picture

```http
GET /api/v1/handouts/:handoutId/image?k=<fingerprint>
```

Open to every device class: the GM reads any picture; any other device only one it may see right now (a phone holding a granted character while the handout is published, or a screen showing it). Otherwise the answer is a `404` identical to an unknown id. Always `Cache-Control: private, no-store` (ADR-028), unlike maps; also `X-Content-Type-Options: nosniff` and the stored `Content-Type` (`image/png` or `image/jpeg`).

**The rule is checked on every request, so a revoke, an archive, freeing the character, a delete or "Back to the map" closes the picture at once.** A device not entitled to it (a phone without a granted character, a screen not showing it, a device still waiting, a browser that never joined) gets the plain `404` `NOT_FOUND` envelope, with the same wording and details as for an id that does not exist, and the same `Cache-Control`, so a hidden picture cannot be told from none. The fingerprint `k` is not checked: it only makes the address change when the picture does.

## 15.11 Errors

`HANDOUT_NOT_FOUND` (`404`) for an unknown handout (the GM; every other device asking for a picture gets `NOT_FOUND`, §15.10); `VALIDATION_ERROR` (`400`) with one detail per refused field (`title`, `description`, `gmNotes`, `document.heading`, `document.sections`, `document.sections.N.label`…, codes `REQUIRED`, `TOO_LONG` with `max`, `TOO_MANY` with `max`, `INVALID`); `ASSET_INVALID`, `PAYLOAD_TOO_LARGE`, and `BUSINESS_RULE_VIOLATION` as above.

---

# 16. Asset Endpoints

Asset management must be centralized.

Other entities reference assets using `assetId`.

## 16.1 Upload Asset

```http
POST /api/v1/assets
```

Content type:

```http
multipart/form-data
```

Fields:

```text
file: binary
```

Optional metadata may include a display filename.

The server must:

1. Validate the authenticated device.
2. Validate file size.
3. Validate MIME type and file signature where applicable.
4. Generate a safe storage key.
5. Calculate a checksum.
6. Save the file.
7. Create the asset database record.
8. Return the asset metadata.

Response:

```json
{
  "data": {
    "id": "a5a6c1f8-4a3e-4b0f-8e65-2d92a1c81b23",
    "fileName": "keep-map.png",
    "mimeType": "image/png",
    "type": "IMAGE",
    "sizeBytes": 2048000,
    "storageKey": "images/a5a6c1f8-4a3e-4b0f-8e65-2d92a1c81b23.png",
    "checksum": "sha256-value",
    "width": 2000,
    "height": 1500
  }
}
```

## 16.2 Get Asset Metadata

```http
GET /api/v1/assets/:assetId
```

## 16.3 Download Asset

```http
GET /api/v1/assets/:assetId/download
```

The server must verify access to the referenced asset and its owning content.

## 16.4 Delete Asset

```http
DELETE /api/v1/assets/:assetId
```

Deletion is permitted only when no active entity references the asset.

## 16.5 Asset Security

- Never accept arbitrary filesystem paths.
- Never expose the storage directory directly.
- Validate file signatures where applicable.
- Restrict allowed file types.
- Enforce configurable upload size limits.
- Prevent path traversal.
- Sanitize filenames.
- Use streaming for large files.

Initial recommended upload limit: 50 MB, configurable.

---

# 17. Device Join Endpoints

Joining is a critical security boundary. A device starts unknown, appears in the GM's waiting list, and receives a class only when the GM assigns it (ADR-014). There are no pairing codes.

## 17.1 Join

```http
POST /api/v1/join
```

Authentication: none. Rate-limited. The server reads a hint such as "Mac · Safari" from the request; the hint is informational only.

Response `201` (or `200` if the cookie already identifies a device), with `Set-Cookie` for the device cookie:

```json
{
  "data": {
    "shortId": "K7P2",
    "status": "WAITING",
    "deviceClass": null
  }
}
```

The device shows `shortId`. The GM sees the same ID in the console, section *Screens › Waiting for you*. **The ID identifies the device**; the hint can be wrong (an iPad's Safari announces itself as a Mac). The waiting list is capped; beyond the cap the server answers `429` with `WAITING_LIST_FULL`.

## 17.2 Device Status

```http
GET /api/v1/devices/me
```

Authentication: any device cookie.

```json
{
  "data": {
    "shortId": "K7P2",
    "status": "ASSIGNED",
    "deviceClass": "PLAYER",
    "view": "player"
  }
}
```

A waiting device learns it was assigned through the realtime `device.assigned` message or by polling this endpoint, and then moves to `view` by itself.

## 17.3 List Devices

```http
GET /api/v1/devices
```

GM only. Returns waiting and assigned devices with `shortId`, hint, class, status and `lastSeenAt` (from release 0.4 also the held character, from release 0.5 also the `label`, or `null`; from release 0.8 also `roundTripMs`: the realtime heartbeat's round trip in milliseconds, `null` when the device is offline or not measured yet, and never sent to any other viewer). Devices belong to the installation (ADR-023).

## 17.4 Assign a Device

```http
POST /api/v1/devices/:deviceId/assign
```

GM only.

```json
{ "deviceClass": "INTERACTIVE" }
```

`deviceClass` is `INTERACTIVE`, `DISPLAY` or `PLAYER`. A device cannot be assigned `GM`. Assigning again changes the class (a `PLAYER` that becomes something else gives up its character). The assignment is persisted and survives restarts.

## 17.4a Label a Device

```http
PATCH /api/v1/devices/:deviceId
```

GM only (a phone, a tablet, a TV and a waiting device are each refused with `403`). Works on a device of any class and status.

```json
{ "label": "Living room TV" }
```

`label` is a string of 1–40 characters (trimmed, not unique) or `null`, which clears it. Anything else, an unknown field included, answers `400 VALIDATION_ERROR` and changes nothing; an unknown device answers `404`. The answer is the device as in §17.3. The label is GM only: the realtime `devices` module carries it for the GM and never for another device, and the `characters` module shows it next to the phone holding a character (GM only). Disconnecting the device (§17.5) drops it.

## 17.5 Disconnect a Device

```http
POST /api/v1/devices/:deviceId/revoke
```

GM only. The console labels it **Disconnect**. It immediately invalidates the cookie, closes active sockets, sends the open page back to `/join`, and releases the character the device held and drops its label. The device is unknown again at its next request.

From release 0.6 a disconnect is installation-wide and the route stays unscoped: the device's hold and the screen it showed are dropped in the open campaign at once, and in every other campaign when that campaign is next opened (ADR-023, amended). The same holds for giving a phone another class (§17.4); opening a campaign also drops a hold or a screen naming a device this installation does not know (DOMAIN_MODEL §21.2a). To take a character away in one campaign only, the GM **frees** it (§17.6).

## 17.6 Choosing a Character (phones)

> **Delivered in release 0.4 (ADR-026).** A phone also learns the same list live, from the `characters` module of its snapshot, so its picker updates by itself when another phone takes or frees a character. The picker takes over a phone's screen only while the GM has made at least one character and the phone holds none.
>
> A **character QR code** (`POST /api/v1/join-qr/character/:id`, GM only) encodes `/join?t=…`. A device that opens it and redeems the token (`POST /api/v1/join/redeem`, the same call as the tablet code) becomes a `PLAYER` holding that character in one step. A wrong guess spends nothing; a code for a character another phone holds answers `CHARACTER_TAKEN` and is not spent; a new code for the same character replaces the old one; the code is never part of any snapshot.

```http
GET    /api/v1/devices/me/characters
POST   /api/v1/devices/me/character
DELETE /api/v1/devices/me/character
DELETE /api/v1/devices/:deviceId/character
```

- `GET` (a `PLAYER` device) lists the player characters with a `taken` flag; it never says which device holds one.
- `POST` with `{ "characterId": "…" }` claims a character. If another device holds it: `409 CHARACTER_TAKEN`.
- `DELETE …/me/character` releases it. `DELETE /devices/:deviceId/character` is the GM freeing a stale one.

The held character is stored on the device. Every later request uses it; the request body never carries a character for authorization.

**From release 0.6** a hold belongs to the campaign, not to the device (ADR-023, amended): each campaign remembers which device holds which of its characters, so a phone holding a character in campaign A and another in campaign B gets each back when that campaign is open. These four routes, and `GET /api/v1/join-qr/characters`, move under `/api/v1/campaigns/:campaignId` (§6.5); freeing a character frees it in that campaign only.

## 17.7 QR Codes

QR codes are created and drawn **on the GM console only**. They are never shown on a TV or written to a log, because some carry secrets.

```http
GET  /api/v1/join-qr/generic
POST /api/v1/join-qr/tablet
GET  /api/v1/join-qr/gm
GET  /api/v1/join-qr/characters      (from release 0.4)
```

`generic` needs no authentication: a waiting TV draws it, and it carries no secret. The others are GM only. Each returns the URL and the QR code as SVG path data (`{ "url": "…", "qr": { "size": 33, "path": "M…" } }`); the console draws it with `setAttribute`, never `innerHTML`.

| Code | Scanning it | Lifetime |
|---|---|---|
| generic | opens `/join` | permanent, no secret |
| tablet | the scanning device becomes an `INTERACTIVE` tablet | single use, 5 minutes; a new one replaces the previous |
| GM screen | opens the GM console with the GM key (`/gm?key=…`) | the key itself; show only to a trusted device |
| character (one each, release 0.4) | the phone enters already holding that character, taking it over from a stale session | until the server restarts |

Scanning opens `/join?t=<token>`; the page then calls:

```http
POST /api/v1/join/redeem
```

```json
{ "token": "…" }
```

Invalid, expired or reused tokens get `400` with `JOIN_TOKEN_INVALID` (a token that existed and expired is not distinguishable from one that never existed). The page removes the token from the address bar after redeeming. Tokens are never persisted, so they are invalid after a restart.

A TV browser cannot scan a QR code and always uses the waiting list. A web app started from the iOS Home Screen has its own cookies, separate from Safari's: assign it from the waiting list.

## 17.8 GM Console Session

```http
POST /api/v1/gm/session
```

```json
{ "key": "…" }
```

Exchanges the GM key for a GM session cookie. From `localhost` the console opens without a key. Wrong keys are rate-limited. After a server restart a console opened over the LAN loses access and must be reopened with the new key. The session also ends when left unused for **12 hours**: every change the GM makes (a state-changing request, a token move) extends it; reading does not, because a page also reads by itself (pictures, lists, snapshots, a reconnecting socket). An expired session is answered `403 FORBIDDEN` `gm-key`, and its open console socket is closed instead of receiving the next snapshot.

---

## 17.9 The TV Window on the GM's Computer

Release 0.7.1, ADR-033. **Open TV window** in the desktop app's Session mode opens a window on the GM's own computer that is a TV from the start, with no pairing. Two routes, both usable **only from the GM's own computer** (a loopback socket, §4: the LAN listener refuses them, and so does a console opened over the LAN with the GM key):

```http
POST /api/v1/join/local-code
POST /api/v1/join/local
```

`local-code` is GM only and takes no body. It answers `{ "data": { "code": "…", "expiresAt": "…" } }`: a single-use code that lasts one minute; a new one replaces the previous. It is in no snapshot and no QR code.

`local` is called by the device that joined first (§17.1, with its cookie), from the GM's computer:

```json
{ "code": "…", "label": "TV on this computer" }
```

`label` is optional and follows §17.4a. The answer is the device as in §17.2 (`status: ASSIGNED`, `deviceClass: DISPLAY`, `view: display`). A wrong, expired, reused or tablet code answers `400 JOIN_TOKEN_INVALID` and changes nothing; a label that is not valid answers `400 VALIDATION_ERROR` and does not spend the code; a request from the LAN answers `403 FORBIDDEN` and does not spend it either; a device that has not joined answers `401`.

The code travels from the console to the desktop app's main process through its IPC bridge, and from there to the window by cookie: it is never in a URL or in the browser's history. After that the window is an ordinary display device (§22): it appears in Devices with its label, and Disconnect (§17.5) works on it. A browser tab that merely opens `/join` on the same computer still lands on the waiting list.

---

# 18. Display Endpoints

## 18.1 List Displays

```http
GET /api/v1/campaigns/:campaignId/displays
```

GM only.

## 18.2 Create Display

```http
POST /api/v1/campaigns/:campaignId/displays
```

Request:

```json
{
  "name": "Living Room TV",
  "deviceId": null,
  "layoutId": null,
  "isActive": true
}
```

## 18.3 Update Display

```http
PATCH /api/v1/displays/:displayId
```

## 18.4 Activate Display

```http
POST /api/v1/displays/:displayId/activate
```

## 18.5 Deactivate Display

```http
POST /api/v1/displays/:displayId/deactivate
```

## 18.6 Display Layouts

```text
GET    /api/v1/campaigns/:campaignId/display-layouts
POST   /api/v1/campaigns/:campaignId/display-layouts

GET    /api/v1/display-layouts/:layoutId
PATCH  /api/v1/display-layouts/:layoutId
DELETE /api/v1/display-layouts/:layoutId
```

Layout updates must be validated against the supported widget schemas.

---

# 19. Preferences Endpoints

Application preferences and device preferences are independent.

## 19.1 Get User Preferences

```http
GET /api/v1/preferences
```

Desktop only.

Response:

```json
{
  "data": {
    "locale": "en",
    "theme": "SYSTEM",
    "autoStartServer": true
  }
}
```

## 19.2 Update User Preferences

```http
PATCH /api/v1/preferences
```

Request:

```json
{
  "locale": "it",
  "theme": "DARK"
}
```

Changing locale must not require restarting the application.

## 19.3 Get Device Preferences

```http
GET /api/v1/devices/me/preferences
```

## 19.4 Update Device Preferences

```http
PATCH /api/v1/devices/me/preferences
```

Request:

```json
{
  "locale": "it",
  "theme": "SYSTEM"
}
```

## 19.5 Localization Rules

The API must never translate:

- Entity identifiers.
- Enum values.
- Error codes.
- Event types.
- Property names.
- Database values.

All API clients must translate user-facing messages independently.

The server may include the supported locale list in system information.

---

# 20. Ruleset Endpoints

## 20.1 List Rulesets

```http
GET /api/v1/rulesets
```

## 20.2 Get Ruleset

```http
GET /api/v1/rulesets/:rulesetId
```

## 20.3 Assign Ruleset to Campaign

```http
PUT /api/v1/campaigns/:campaignId/ruleset
```

Request:

```json
{
  "rulesetId": "generic"
}
```

The selected ruleset must be installed and available.

The generic ruleset should be available by default.

---

# 21. REST API Permission Matrix

The following table defines the default authorization policy.

| Resource | GET | POST | PATCH | DELETE |
|---|---|---|---|---|
| Campaign | GM | GM | GM | GM |
| Session | GM | GM | GM | GM |
| Session Notes | GM / permitted visibility | GM | GM | GM |
| Player | GM / own profile | GM | GM | GM |
| Character | Based on visibility | GM | GM / authorized owner | GM |
| NPC | Based on visibility | GM | GM | GM |
| Item | Based on visibility | GM | GM | GM |
| Location | Based on visibility | GM | GM | GM |
| Map | Based on visibility | GM | GM | GM |
| Handout | Based on grants | GM | GM | GM |
| Asset | Based on owning resource | GM | N/A | GM |
| Device | GM / own device | Join (unauthenticated, rate-limited) | GM (assign) | GM (disconnect) |
| Token definition | Based on visibility | GM | GM | GM |
| Token instance | Visible instances only | GM | GM; `INTERACTIVE` visible instances; `PLAYER` its own PC's instance | GM |
| Display | Assigned display / GM | GM | GM | GM |
| Preferences | Own device / desktop | N/A | Own device / desktop | N/A |

This is a default matrix. The actual authorization decision must also consider campaign membership, visibility, session context, and explicit grants.

---

# 22. Socket.IO Architecture

Socket.IO provides real-time communication between the local server and connected devices.

REST remains the authoritative interface for persistent CRUD operations.

Socket.IO should not be used as an alternative unrestricted database API.

## 22.1 Connection URL

```text
/socket.io
```

## 22.2 Namespaces

Recommended namespaces:

```text
/
 /session
 /map
 /display
```

Namespaces may share the same underlying authentication and authorization infrastructure.

## 22.3 Authentication

The handshake carries the device cookie (or the GM session cookie) and the declared view:

```ts
interface SocketHandshake {
  view: "gm" | "interactive" | "display" | "player" | "join";
}
```

No token is placed in JavaScript-visible state. The server validates the cookie, compares the declared view with the session's capabilities (a mismatch is refused), and creates an authenticated permission context.

Socket authorization must be repeated for every sensitive operation.

## 22.4 Room Structure

Recommended room names:

```text
campaign:<campaignId>
session:<sessionId>
map:<mapId>
device:<deviceId>
display:<displayId>
player:<playerId>
```

Room membership must be assigned by the server.

Clients must never be allowed to join arbitrary rooms simply by supplying a room name.

## 22.5 Standard Event Envelope

All domain-related events use:

```ts
interface SocketEvent<T = unknown> {
  id: string;

  type: string;

  occurredAt: string;

  campaignId: string;

  sessionId: string | null;

  actorDeviceId: string | null;

  payload: T;
}
```

Events must be validated before processing.

## 22.6 State Snapshot Message

What a device receives to render the table is a **complete snapshot already filtered for its class**, not a stream of deltas (ADR-016):

```ts
interface SnapshotMessage<T = unknown> {
  type: "state.snapshot";
  revision: number;        // monotonically increasing per campaign
  view: string;
  state: T;                // exactly what this device may see
}
```

- The server sends one on connect and reconnect, and after every commit **only if that device's filtered view changed**.
- Snapshots are idempotent: a client ignores a revision it already has or an older one.
- Hidden areas, hidden tokens, GM notes, drawing code, the original image of a map with a player version, and join tokens are never part of a non-GM snapshot (ARCHITECTURE §14.4).
- **From release 0.6** every snapshot carries `campaign`: `{ "id": "…" }` for the open campaign, or `null` when none is open, so a table device builds its scoped addresses (§6.5). A non-GM snapshot never carries the campaign's **name** or its folder's path; the secret-search test looks for both. The GM's snapshot also carries the name and, from release 0.8, the description (never a table device's); the library is read over REST (§8). Opening another campaign changes every device's snapshot. *As built:* it is the `campaign` module of `modules` (`{ id, name, description }` or `null` for the GM, `{ id }` or `null` for a table device). A waiting device, which sees nothing of the game, does not get it.
- **From release 0.7.1** a **TV** (`DISPLAY`) and the **tablet** (`INTERACTIVE`) also receive what they write and what their idle screen names (DESIGN_SYSTEM §9.7.1, §9.8.1):
  - In the `tokens` module, a player character's token carries `name`, its character's name: `{ "id", "label", "glyph", "color", "column", "row", "own", "name" }`. No other token has the field, and a phone never receives it. A hidden token is not sent at all.
   - From 0.7.1 (ADR-034), every token the **tablet** receives also carries `movable`: `true` for a player character's token, `false` for any other. A TV and a phone never receive it. It says what the tablet's view may drag; `map.token.move` checks again (§23.3).
  - The `characters` module is `{ "characters": [{ "name": "Mira", "held": true }] }`: every character of the open campaign, in order, and whether a phone holds it. It carries **no id** (it would say whom a handout is granted to), never who holds a character and never a character code. A phone taking or freeing a character sends them a new snapshot. A waiting device still receives no `characters` module.
  - The idle screen's QR code and address come from `GET /api/v1/join-qr/generic` (§17.7), not from the snapshot.
- Domain events (§22.5) remain the language-independent record for history and diagnostics.

---

# 23. Socket.IO Event Catalog

## 23.1 Connection Events

Server to client:

```text
connection.ready
connection.error
device.connected
device.disconnected
device.assigned
state.snapshot
```

- `device.assigned` tells a waiting device which view to open. It is sent when the GM assigns the device **and, once, when a `join` connection opens for a device that was already assigned** (the GM was quicker than the page's socket).
- `state.snapshot` carries an acknowledgement callback **only** when the server runs with `INNBOARD_LATENCY=1` (development, README "Measuring latency"); the page then answers `{ renderMs }` after drawing. A normal server never sends it.
- `device.disconnected` addressed to a device itself means the GM disconnected it: the page returns to `/join`.
- `device.join.requested` and the waiting list are delivered to the GM console only.

## 23.2 Session Events

Server to client:

```text
session.started
session.completed
session.cancelled
session.state.updated
```

Client to server:

```text
session.request-state
```

Only the GM can initiate lifecycle changes.

> *As built (release 0.7.1):* the server sends `session.started` and `session.completed` to the screens, that is to every connection that declared the `display` or the `interactive` view (the TVs and the tablet), and to no other. Neither carries a payload, and the other events of this section are not sent yet.
>
> - `session.completed`: the session has ended, by **End session** (§7.4) or by quitting the application while one runs. It is sent **before** the LAN listener closes, so a screen that came over the LAN hears it on its WebSocket (the transport the shipped client uses) and is then disconnected. A connection that is only lost hears nothing, and that is how a screen tells an end from a drop: after `session.completed` it shows the closing card ("Until next time", DESIGN_SYSTEM §9.7.1), otherwise it says it is reconnecting. Either way it keeps trying (§25.3).
> - `session.started`: a session is open. It is sent when one begins, to the screens still connected (one on the GM's own computer), and to every screen that connects while one runs, after its first snapshot. It is the only thing that takes the closing card away, so a screen comes back in the next session with no new pairing, and one that reconnects to the GM's computer while no session runs keeps the card.

## 23.3 Map Events

Client to server:

```text
map.token.move
map.layer.update
map.fog.update
```

Server to client:

```text
map.updated
map.token.moved
map.layer.updated
map.fog.updated
```

`map.token.move` carries `{ instanceId, column, row }`. It never carries a character: for a `PLAYER` device the permitted instance is the one whose definition belongs to the character held by the device, and any other `instanceId` is rejected. For an `INTERACTIVE` device the permitted instances are those whose definition belongs to any character, held or not (from 0.7.1, ADR-034). For a non-GM, an instance that is hidden or does not exist gets the **same** error (`NOT_FOUND`), so hidden tokens cannot be discovered by probing. Moves are applied last-write-wins in arrival order. High-frequency drags are throttled by the client and have their own rate policy (§28).

**As built in release 0.4 (ADR-026).** The message is exactly `{ instanceId, column, row }`, validated with a strict schema: an extra field such as a `characterId` is refused (`VALIDATION_ERROR`), not ignored. The server works out who is asking from the connection's own cookies **on every move**, so a phone that was just freed loses the right at once. It answers the sender with an acknowledgement, `{ "ok": true }` or `{ "ok": false, "code": "…" }`, using the stable codes `FORBIDDEN` (a TV, a waiting device, a phone moving a visible token that is not its own, or the tablet moving a visible token that is not a player character's), `NOT_FOUND` (hidden, on another map, or missing: the same for all three), `BUSINESS_RULE_VIOLATION` (`OUTSIDE_GRID`) and `RATE_LIMITED` (12 moves a second per connection by default). There is no separate `map.token.moved` event: the move reaches every device through its own filtered snapshot, so a device receives only what it may see. The tablet's **Undo** (0.7.1) is this same message back to the previous square, with the same rule and rate limit: it has no message of its own.

All incoming operations must validate:

- Device assignment (waiting list to class).
- Map ownership.
- Campaign membership.
- Map edit permissions.
- Payload structure.
- Position and geometry constraints.

## 23.4 Handout Events

There are no handout events: every handout action is REST (§15), and its result reaches each device through its filtered snapshot (ADR-016, ADR-028). The `handouts` slice:

- **GM:** the whole library, as in §15.1 (GM notes, status, grants and the screens showing each handout).
- **Phone:** the published handouts granted to the character its device holds, in library order; `{ "handouts": [] }` without a character. The character comes from the device's own record, never from a request. Each handout has `id`, `title`, `description`, `contentType`, the content (for a `DOCUMENT`, `document`; a picture's address and pixel size join it as a further `contentType` variant, release 0.5's picture slices) and `updatedAt`, which tells an edit from a newly received handout. For now only document handouts are sent.
- **Tablet and TV:** `{ "shown": <handout> | null }`: only the handout shown on their own target (`interactive` for a tablet, the device's id for a TV), in the phone's shape (`id`, `title`, `description`, `contentType`, `document`, `updatedAt`), or `null` for the map. Both draw it as a card over the dimmed map. The TV has no controls; from release 0.7.1 the tablet has **Back to the map** (§15.9, ADR-034).
- **Never** to a non-GM: GM notes, status, grants, other targets, asset ids or file names. A waiting device gets no `handouts` key at all, not even an empty list. A phone always has the key, because it is a view of its own character's handouts; a phone is sent a new snapshot only when its own view changes, so a draft written by the GM sends it nothing.

## 23.5 Display Events

Client to server:

```text
display.activate
display.deactivate
display.layout.select
```

Server to client:

```text
display.updated
display.content.updated
display.layout.updated
```

Only authorized GM devices may control displays.

## 23.6 Player Events

Server to client:

```text
player.joined
player.left
player.character.updated
```

The server must not broadcast private player information to other players.

---

# 24. Socket.IO Request and Response Pattern

Operations that may fail should use acknowledgements.

Example:

Client:

```ts
socket.emit(
  "map.token.move",
  {
    mapId: "map-uuid",
    tokenId: "token-uuid",
    position: {
      x: 120,
      y: 240
    }
  },
  (response) => {
    if (!response.success) {
      // Handle the error.
    }
  }
);
```

Response:

```json
{
  "success": true,
  "data": {
    "tokenId": "token-uuid",
    "position": {
      "x": 120,
      "y": 240
    }
  }
}
```

Error response:

```json
{
  "success": false,
  "error": {
    "code": "FORBIDDEN",
    "message": "The device cannot modify this token."
  }
}
```

For operations that modify persistent state:

1. Validate the operation.
2. Apply the domain change.
3. Persist the change.
4. Publish the resulting event.
5. Return an acknowledgement.

The server must not broadcast an uncommitted change as successful.

---

# 25. Real-Time Synchronization Rules

## 25.1 Server Authority

The server is authoritative for:

- Entity state.
- Map state.
- Permissions.
- Session state.
- Device state.
- Handout visibility.
- Display state.

Clients send commands or requests, not authoritative state replacements.

## 25.2 Event Ordering

Every event must have:

- A unique event ID.
- A timestamp.
- A stable event type.
- A campaign identifier.
- An optional session identifier.

The server should assign a monotonically increasing sequence number per campaign or session before advanced synchronization is introduced.

## 25.3 Reconnection

When a device reconnects:

1. Reauthenticate the device from its cookie.
2. Revalidate its class and permissions.
3. Rejoin authorized rooms.
4. Receive the complete filtered snapshot for the device's class, with its revision (§22.6).
5. Resume real-time updates.

Clients must not assume they received every message while disconnected; the snapshot replaces any replay. They reconnect by themselves with backoff, detect a dead stream, and restart when iOS brings the page back to the foreground. After a server restart assigned devices reconnect without the GM doing anything.

## 25.4 Idempotency

Operations that may be retried should support an idempotency key.

Example header:

```http
Idempotency-Key: <uuid>
```

The server must prevent duplicate execution for supported operations.

---

# 26. Localization at the API Boundary

InnBoard supports English and Italian.

Localization applies to the user interface, not to the underlying API contract.

## 26.1 API Language Independence

The following values must never be translated:

```text
ACTIVE
COMPLETED
PRIVATE
CAMPAIGN
PLAYER
GM
VALIDATION_ERROR
session.started
map.updated
```

## 26.2 Client Responsibilities

Each client must:

- Load its selected translation resources.
- Translate error codes.
- Translate static labels.
- Format timestamps.
- Format numbers.
- Format dates.
- Format durations.
- Handle pluralization.

## 26.3 Server Responsibilities

The server must:

- Return stable error codes.
- Return stable enum values.
- Return UTC timestamps.
- Advertise supported locales.
- Avoid embedding localized text in persistent domain events.

## 26.4 Future Content Localization

Campaign content localization may be implemented separately in a future version.

It must not change the existing entity identity or replace the original content.

---

# 27. API Security Requirements

## 27.1 Network Security

- Bind to loopback in planning mode, and answer only to `localhost` or `127.0.0.1` as `Host`.
- In a session, bind only to the primary LAN interface (the default route's), leaving out virtual and link-local interfaces.
- Do not expose the server to public interfaces by default.
- **Plain HTTP is the LAN baseline** (ADR-015): iPad and iPhone Safari do not trust self-signed certificates. Clients must work in a non-secure context (no `crypto.randomUUID`, Service Worker, Wake Lock or clipboard API).
- Validate `Origin` on state-changing requests and on the Socket.IO handshake.
- Keep an explicit CORS allowlist (none by default; `table-web` is served by the same origin).
- Protect against DNS rebinding and Host-header abuse.

## 27.2 Input Security

- Validate all JSON payloads.
- Validate query parameters.
- Validate uploaded files.
- Enforce size limits.
- Prevent path traversal.
- Avoid SQL injection through parameterized queries.
- Sanitize content rendered as HTML.
- Treat imported campaign packages as untrusted input.

## 27.3 Authentication Security

- Hash device cookies; never store them in plaintext.
- Use secure random generation for cookies, the GM key and QR tokens.
- Rate-limit `/join`, QR redemption and GM-key attempts, and cap the waiting list.
- Make the tablet QR token single-use and short-lived (five minutes).
- Revoke devices immediately on Disconnect.
- Never put join tokens or the GM key in a log, a terminal shared with a TV, or any non-GM view.
- Avoid logging credentials.
- Revalidate permissions for sensitive operations.

## 27.4 Data Security

- Never return private GM notes to player devices.
- Never expose internal filesystem paths.
- Never return asset storage keys as usable public paths.
- Filter Socket.IO events according to permissions.
- Avoid leaking campaign information through error messages.

---

# 28. API Rate Limits and Resource Limits

The local server should implement configurable limits.

Initial recommendations:

| Operation | Suggested Limit |
|---|---|
| Join requests (`/join`) | 5 per minute per source; waiting list capped |
| GM-key and QR-redeem failures | 10 per minute per source |
| Map image uploads | 30 MB per file (larger images may fail to decode on iOS) |
| Other asset uploads | 50 MB per file |
| General API requests | 300 per minute per device |
| Socket.IO command requests | 60 per minute per device, except token drags |
| Token drag moves | separate policy: client-throttled, a few per second per device |
| Tablet QR token lifetime | 300 seconds, single use |

These limits are starting values and must be validated through testing.

Legitimate high-frequency map interactions may require a separate event policy.

---

# 29. API Versioning and Compatibility

The API version is included in the URL:

```text
/api/v1
```

Breaking changes require a new major API version.

Non-breaking changes may include:

- Adding optional response properties.
- Adding new endpoints.
- Adding optional request fields.
- Adding new event types.

Clients must ignore unknown optional response properties.

Enum changes require special care because adding values can break exhaustive client logic.

All enum consumers should have an explicit unknown-value handling strategy.

---

# 30. Recommended Fastify Structure

```text
packages/server/
├── src/
│   ├── app.ts
│   ├── server.ts
│   │
│   ├── plugins/
│   │   ├── authentication.ts
│   │   ├── authorization.ts
│   │   ├── database.ts
│   │   ├── cors.ts
│   │   └── error-handler.ts
│   │
│   ├── routes/
│   │   ├── system/
│   │   ├── campaigns/
│   │   ├── sessions/
│   │   ├── players/
│   │   ├── characters/
│   │   ├── content/
│   │   ├── maps/
│   │   ├── handouts/
│   │   ├── assets/
│   │   ├── devices/
│   │   ├── displays/
│   │   ├── preferences/
│   │   └── rulesets/
│   │
│   ├── sockets/
│   │   ├── index.ts
│   │   ├── authentication.ts
│   │   ├── session.ts
│   │   ├── map.ts
│   │   └── display.ts
│   │
│   ├── middleware/
│   │
│   └── schemas/
│
├── package.json
└── tsconfig.json
```

Routes must remain thin.

Business logic belongs in application services, not route handlers.

---

# 31. API Client Package

Frontend applications must use a shared API client.

Recommended location:

```text
packages/api-client/
```

The package should provide:

- Typed REST methods.
- Authentication handling.
- Error normalization.
- Socket.IO client configuration.
- Connection state.
- Automatic reconnection.
- Request cancellation.
- Shared Zod schemas where appropriate.

Example:

```ts
interface ApiClient {
  campaigns: {
    list(): Promise<Campaign[]>;
    get(id: CampaignId): Promise<Campaign>;
    create(input: CreateCampaignInput): Promise<Campaign>;
    update(
      id: CampaignId,
      input: UpdateCampaignInput
    ): Promise<Campaign>;
  };

  sessions: {
    list(campaignId: CampaignId): Promise<GameSession[]>;
    start(id: SessionId): Promise<GameSession>;
    end(id: SessionId): Promise<GameSession>;
  };
}
```

The exact client implementation may use TanStack Query for caching and synchronization.

The interactive, display and player views must use the same API contracts as the desktop application.

---

# 32. Testing Strategy

## 32.1 Unit Tests

Test:

- Zod schemas.
- Error normalization.
- Permission policies.
- Request transformations.
- Domain event validation.
- API client methods.

## 32.2 Integration Tests

Test:

- Campaign CRUD.
- Session lifecycle.
- Content CRUD.
- Map operations.
- Handout grants.
- Device join, assignment and disconnect.
- Device disconnect (revocation).
- Asset upload and download.
- Permission enforcement.
- Database transactions.

## 32.3 Socket.IO Tests

Test:

- Authentication.
- Room membership.
- Event validation.
- Unauthorized event rejection.
- Real-time map synchronization.
- Handout revocation.
- Display updates.
- Reconnection.
- Duplicate operation handling.

## 32.4 Security Tests

Explicitly test:

- A player cannot access private GM notes.
- A player cannot access another campaign.
- A display cannot access player-only information.
- A revoked device cannot reconnect.
- A device cannot impersonate another role.
- A user cannot download unauthorized assets.
- A client cannot join arbitrary Socket.IO rooms.
- Invalid, expired or reused QR tokens are rejected.

## 32.5 Localization Tests

Test that:

- API values remain language-independent.
- Error codes remain stable in both locales.
- Both clients can display translated errors.
- Locale changes do not alter persisted domain data.

---

# 33. Definition of Done

An API feature is complete only when:

- Endpoint contracts are documented.
- Request schemas are defined.
- Response schemas are defined.
- Authentication requirements are documented.
- Permission requirements are implemented.
- Error codes are documented.
- Unit tests pass.
- Integration tests pass.
- Security tests are added where relevant.
- Socket.IO events are documented where applicable.
- API client types are updated.
- English and Italian UI translations are provided for new user-facing messages.

---

# 34. Implementation Priorities

The API should be implemented incrementally.

## API Phase 1 — Foundation

- Health check.
- System information.
- Error handling.
- Authentication infrastructure.
- Database integration.
- Zod validation.

## API Phase 2 — Campaign and Session Management

- Campaign endpoints.
- Session endpoints.
- Session notes.
- Active session lifecycle.

## API Phase 3 — Content Management

- Players.
- Characters.
- NPCs.
- Items.
- Locations.
- Content links.

## API Phase 4 — LAN Infrastructure

- Waiting list and device classes.
- Device join, assignment and disconnect.
- Device assignment (waiting list to class).
- Device disconnect (revocation).
- Device preferences.

## API Phase 5 — Player Portal

- Permission-filtered content.
- Handouts.
- Handout grants.
- Player character access.

## API Phase 6 — Display System

- Displays.
- Display layouts.
- Widget configuration.
- Real-time display updates.

## API Phase 7 — Map Engine

- Map CRUD.
- Map layers.
- Map revisions.
- Asset integration.
- Map token operations.
- Real-time synchronization.

## API Phase 8 — Stability

- Security review.
- Performance testing.
- Reconnection handling.
- API contract tests.
- Documentation review.

---

# 35. Open API Decisions

The following decisions should be resolved during implementation:

1. Whether, and how, HTTPS is offered for remote play. Plain HTTP is the LAN baseline (ADR-015).
2. Whether mDNS discovery should be part of the initial join workflow (QR codes and a typed address already work).
3. Whether the desktop application should use the same HTTP API as LAN clients or a separate privileged internal interface.
4. Whether map synchronization should use Socket.IO acknowledgements only or a more advanced operation sequence.
5. Whether asset uploads should support resumable transfers.
6. Whether the API should expose OpenAPI documentation during development.
7. Whether request idempotency should be implemented globally or only for selected operations.

Recommended defaults:

- Use the same domain services for desktop and LAN operations.
- Keep desktop privileged access separate from browser authentication.
- Use Socket.IO acknowledgements for initial real-time operations.
- Use operation IDs for deduplication.
- Keep plain HTTP as the LAN baseline; design an HTTPS trust workflow only when remote play is scheduled.
- Generate OpenAPI documentation from Fastify route schemas.

---

**End of API.md v1.0**