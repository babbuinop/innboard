# InnBoard — Architecture
**Document:** `ARCHITECTURE.md`  
**Revision:** 2026-11-24 (specification revision, not a product release; ADR-027)  
**Status:** Proposed architecture baseline, amended with field experience from an earlier engine  
**Product:** InnBoard  
**Platform:** Desktop-first, LAN-enabled, cloud-ready  
**Primary language:** TypeScript

> **Changes from 1.0**
>
> - Product renamed from "Chronicle" to **InnBoard**.
> - Four device classes (GM, interactive tablet, TV display, player phone) and a **join waiting list** replace pairing codes (§14).
> - **Plain HTTP** on the LAN is the supported baseline; HTTPS is an optional future (§15).
> - **Per-viewer filtered snapshots** replace the transactional outbox for v1 (§10–§11, ADR-016).
> - One `table-web` application replaces `player-web` and `display-web` (§5, §16).
> - Map sources, tokens as definition + numbered instances, and the secret-filtering rule are specified (§12, §14.4).
> - Session lifecycle (planning on loopback, LAN opens on "Start session") added (§9.1).
> - Repo tree and ADR index in this document are the **single source of truth**; ADRs now have files in `docs/adr/` (§28).
> - Implementation phases re-ordered table-first (§27).
> - Styling is Tailwind CSS with shadcn/ui components, matching TDD §2.1 and DESIGN_SYSTEM §16 (§4, ADR-021).

---

## 1. Purpose

This document defines the technical architecture of InnBoard.

It translates the product requirements, domain model, and API specification into an implementation blueprint covering:

- Application structure and runtime boundaries
- Frontend and backend responsibilities
- Domain and application layers
- Persistence and data access
- Real-time communication
- LAN device connectivity
- Map rendering and synchronization
- Asset management
- Security and authorization
- Localization
- Testing and deployment
- Architectural evolution

The architecture prioritizes a reliable local-first experience while allowing future remote access and cloud hosting without requiring a fundamental rewrite.

## 2. Architectural principles

### 2.1 Local-first

A InnBoard campaign must remain usable without an internet connection.

The desktop application owns the campaign data and runs the local application server. Internet access is optional and must not be required for core session management.

### 2.2 Server-authoritative state

The backend is the authoritative source of campaign and session state.

Clients may maintain local presentation state and optimistic UI updates, but persistent changes must be validated and committed by the server.

### 2.3 Modular monolith

InnBoard will initially be implemented as a modular monolith.

The application has clearly separated modules, but they run within a single desktop application and backend process.

This avoids the operational complexity of microservices while preserving boundaries that can support future extraction.

### 2.4 Domain-first design

Business rules belong in the domain and application layers, not in React components, HTTP handlers, or Socket.IO listeners.

### 2.5 Content and presentation separation

Campaign content, such as NPCs, locations, items, and notes, must be independent from the way it is presented.

The same content can appear in the GM interface, a player handout, or a presentation display without duplicating its underlying data.

### 2.6 Security by default

LAN connectivity does not imply trust.

Every browser device must be identified, assigned an explicit class by the GM, and authorized per request. The GM's privileged desktop context must remain isolated from browser-facing clients.

### 2.7 Extensibility without premature complexity

Rulesets, map tools, AI integrations, and cloud capabilities must be designed as extension points.

They must not introduce unnecessary dependencies into the core campaign management workflow.

---

## 3. High-level system architecture

InnBoard consists of four principal runtime areas:

1. Desktop application
2. Local backend
3. Browser-based companion clients
4. Optional external integrations

```text
+---------------------------------------------------------+
|                    INNBOARD DESKTOP                    |
|                                                         |
|  +----------------------+  +--------------------------+ |
|  | React Desktop UI     |  | Desktop Main Process     | |
|  |                      |  |                          | |
|  | Campaign Management  |  | Application Lifecycle    | |
|  | Session Management   |  | Window Management        | |
|  | Map Editor           |  | Local Server Lifecycle   | |
|  | DM Screen            |  | Secure IPC                | |
|  | Content Editors      |  | File System Access       | |
|  +----------+-----------+  +-------------+------------+ |
|             |                            |              |
|             +-------------+--------------+              |
|                           |                             |
|  +------------------------v--------------------------+  |
|  |                 LOCAL BACKEND                     |  |
|  |                                                   |  |
|  |  API Layer             Realtime Gateway           |  |
|  |  Application Services  Event Dispatcher           |  |
|  |  Domain Modules        Authorization              |  |
|  |  Persistence Layer     Asset Manager               |  |
|  +------------------------+--------------------------+  |
|                           |                             |
|  +------------------------v--------------------------+  |
|  | SQLite Database + Local Asset Storage              |  |
|  +---------------------------------------------------+  |
+---------------------------+-----------------------------+
                            |
                       Local Network
                            |
           +----------------+----------------+
           |                |                |
     +-----v------+   +-----v------+   +-----v------+
     | Player     |   | Interactive|   | Display    |
     | phone      |   | tablet     |   | TV         |
     +------------+   +------------+   +------------+
```

Any number of devices of each class can connect. The GM console may also be opened from a second device on the LAN (for example the GM's own tablet) with the GM key (§14).

The desktop application is the owner of the local backend lifecycle.

Browser clients connect to the local backend over the LAN. They never access the database or filesystem directly.

## 4. Technology stack

| Area | Technology | Responsibility |
|---|---|---|
| Desktop runtime | Electron | Desktop packaging and native integration |
| Frontend | React | User interface |
| Language | TypeScript | Shared application language |
| Build | Vite | Frontend development and bundling |
| Backend | Fastify | HTTP API and middleware |
| Realtime | Socket.IO | Live updates and synchronization |
| Database | SQLite | Persistent structured data |
| ORM | Drizzle ORM | Database access and migrations |
| Map rendering | PixiJS | Interactive map rendering |
| Styling | Tailwind CSS | Utility styling driven by semantic design tokens (CSS variables) |
| UI components | shadcn/ui (Radix UI) | Accessible components copied into and owned by `packages/ui` |
| Icons and fonts | Lucide, Inter (self-hosted) | Bundled with the application; no CDN |
| UI state | Zustand | Local interface state |
| Server state | TanStack Query | API data and caching |
| Validation | Zod | Runtime validation |
| Monorepo | pnpm + Turborepo | Dependency and workspace management |
| Testing | Vitest | Unit and integration tests |
| E2E testing | Playwright | Browser and desktop workflow tests |

Versions should be pinned and updated through controlled dependency upgrades.

## 5. Repository structure

Use a pnpm monorepo.

```text
innboard/
├── apps/
│   ├── desktop/
│   │   ├── build/            # electron-builder resources: icon.png, made by pnpm icons
│   │   ├── electron/
│   │   │   ├── main.ts
│   │   │   ├── preload.ts
│   │   │   └── windows/
│   │   ├── src/
│   │   │   ├── app/
│   │   │   ├── features/
│   │   │   ├── components/
│   │   │   ├── stores/
│   │   │   ├── hooks/
│   │   │   └── i18n/
│   │   └── package.json
│   │
│   ├── server/
│   │   ├── src/
│   │   │   ├── bootstrap/
│   │   │   ├── http/
│   │   │   ├── realtime/
│   │   │   ├── modules/
│   │   │   ├── infrastructure/
│   │   │   ├── harness/      # the exported test harness (0.7, ADR-032): a real server on a throwaway campaign folder,
│   │   │   │                 # devices, the importer and the secret search; demo-exports.ts builds the demo exports that Try the demo campaign copies; test-server.ts, the real server on throwaway folders, which the server's own tests use too (it needs socket.io-client at run time, so the server package lists it as a dependency). Built to dist/harness.js, which a campaign pack
│   │   │   │                 # outside this repository imports by path; it carries no campaign content (README, "Testing a campaign pack")
│   │   │   └── index.ts
│   │   └── package.json
│   │
│   ├── table-web/            # ONE shell for every browser device class
│   │   ├── src/
│   │   │   ├── app/          # shell: join, view selection, reconnect
│   │   │   ├── views/        # interactive/, display/, player/, join/
│   │   │   └── i18n/
│   │   └── package.json
│   │
│   └── e2e/                  # Playwright (WebKit) against the real server on the LAN address
│       ├── screenshots.ts    # run by hand: retakes the landing page's screenshots from the demo
│       ├── icons.ts          # run by hand (pnpm icons): renders the app icon for the installers
│       └── tests/            # specs by device: console/, tablet/, tv/, phone/, and flows/ for those that cross
│                             # devices; fixtures.ts at the root. A folder appears with its first spec
│
├── packages/
│   ├── domain/
│   │   ├── campaign/
│   │   ├── session/
│   │   ├── content/
│   │   ├── maps/
│   │   ├── handouts/
│   │   └── shared/
│   │
│   ├── application/
│   │   ├── commands/
│   │   ├── queries/
│   │   ├── services/
│   │   └── ports/
│   │
│   ├── contracts/
│   │   ├── http/
│   │   ├── realtime/
│   │   ├── schemas/
│   │   └── shared/
│   │
│   ├── database/
│   │   ├── schema/
│   │   ├── migrations/           # the installation database (devices, campaign library)
│   │   ├── campaign-migrations/  # each campaign folder's database (ADR-030), run when it is opened
│   │   └── repositories/
│   │
│   ├── map-engine/           # release 0.3: coordinates, view-math (fit, pinch, area drag), map-view (PixiJS)
│   │   ├── rendering/        # the folders below arrive with tokens, drawing and fog
│   │   ├── layers/
│   │   ├── interaction/
│   │   └── tools/
│   │
│   ├── drawing/              # SERVER-ONLY (ADR-032): loads a campaign's pack code (`drawings({ draw })`) and renders its
│   │                         # drawings to SVG per viewer (GM, table). Lint keeps every client package and app from importing it.
│   │                         # The server loads the pack once, when a campaign opens (`campaign-folders.ts`), and gives the application
│   │                         # only the `DrawingSource` port (`describe`, `render`) on the open campaign's scope
│   ├── ui/                   # Tailwind theme, design tokens, shadcn/ui components
│   │   └── brand/            # app icon and favicon sources (DESIGN_SYSTEM §6.1)
│   ├── client/               # typed API client and realtime connection, shared by the browser apps
│   ├── i18n/
│   ├── config/
│   └── test-utils/
│
├── fixtures/
│   └── demo-campaign/        # the fictional demo campaign: demo.json (inputs), pack/ (its drawings, shipped; the builder adds their words as texts.js) and README;
│                             # built by test-utils/src/demo-campaign.ts (pictures: demo-art.ts); no real content
│
├── site/                     # the public landing page: static HTML, no build; demo-campaign screenshots, retaken by `pnpm screenshots` (ADR-040)
│
├── scripts/                  # quiet check and check:full, e2e:ticket, e2e:release, release and their tests (ADR-029);
│                             # lib/lock.mjs: one heavy run at a time across worktrees (ADR-035);
│                             # demo-campaign.mts builds the demo campaign into a running throwaway server; demo-exports.mts writes its export per language, into the desktop's dist/demo at build and dev time; italian-sheet.mjs writes the en/it sheet;
│
├── docs/
│   ├── TDD.md
│   ├── ARCHITECTURE.md       # owns this tree and the ADR index
│   ├── DOMAIN_MODEL.md
│   ├── API.md
│   ├── LOCALIZATION.md
│   ├── DESIGN_SYSTEM.md
│   ├── adr/                  # one file per architectural decision (ADR-NNN-slug.md)
│   └── security/             # the threat model
│
├── package.json
├── pnpm-workspace.yaml
├── turbo.json
└── README.md
```

**Where tests live** (the tree leaves the `test/` folders out). Every app and package keeps its tests in a `test/` folder, never next to the code (`scripts/test-layout.test.mjs` fails the check otherwise):

- A unit test mirrors its source file: `packages/domain/src/map.ts` → `packages/domain/test/map.test.ts`, `apps/desktop/renderer/src/Session.tsx` → `apps/desktop/renderer/test/`, `apps/desktop/electron/` → `apps/desktop/test/electron/`.
- A test of a feature across the server has no single source file: it goes in `test/<feature>/` without repeating the feature in its name (`apps/server/test/handouts/grants.test.ts`).
- Helpers only tests import go in `test/support/`. What shipped code imports too stays in `src/` (`apps/server/src/harness/`, all of `packages/test-utils`).
- A `test/` folder has the same lint layer boundary as the `src/` it tests.

The repository structure is a starting point. Modules should only be split into additional packages when they have a clear independent responsibility.

This tree is the **single source of truth**. Other documents refer to it instead of repeating it. A private campaign never lives in this repository: it is data outside it, loaded at run time (§21, "Campaign packs").

## 6. Application layers

The backend follows a layered architecture.

### 6.1 Domain layer

Contains business concepts and rules.

Responsibilities:

- Domain entities and value objects
- Invariants and business constraints
- Domain events
- Domain-level validation

Examples:

- Campaign
- Session
- Player
- Character
- NPC
- Item
- Location
- Map
- Map Layer
- Handout
- Device

The domain layer must not depend on:

- Fastify
- Socket.IO
- Electron
- React
- SQLite
- Drizzle ORM

### 6.2 Application layer

Coordinates use cases.

Responsibilities:

- Commands and queries
- Transaction boundaries
- Permission checks
- Repository interfaces
- Domain event orchestration
- Application-level workflows

Example:

```ts
interface MoveTokenCommand {
  campaignId: string;
  mapId: string;
  tokenId: string;
  x: number;
  y: number;
  actorDeviceId: string;
}

interface MoveTokenResult {
  tokenId: string;
  x: number;
  y: number;
  revision: number;
}
```

A `MoveToken` use case should:

1. Load the campaign and map.
2. Verify the actor's permissions.
3. Validate the requested coordinates.
4. Update the domain state.
5. Persist the change.
6. Record the resulting event.
7. Publish the committed event to connected clients.

### 6.3 Infrastructure layer

Implements technical dependencies.

Responsibilities:

- SQLite repositories
- File and asset storage
- Socket.IO transport
- HTTP infrastructure
- Logging
- Device token storage
- Network discovery
- Device join, assignment and QR token handling

Infrastructure implements interfaces defined by the application layer.

### 6.4 Presentation layer

Contains user interfaces and transport adapters.

Responsibilities:

- React components
- HTTP controllers
- Socket.IO handlers
- Form validation
- UI navigation
- Local presentation state

Presentation components must not implement business rules.

## 7. Backend module boundaries

The backend is divided into functional modules.

| Module | Responsibility |
|---|---|
| System | Application status, configuration and diagnostics |
| Campaign | Campaign lifecycle and configuration |
| Session | Session lifecycle and notes |
| Players | Player and character management |
| Content | NPCs, items, locations and reusable content |
| Maps | Maps, sources, grid, reveal areas, layers and revisions |
| Tokens | Token definitions and numbered instances on maps (position only) |
| Encounters | Creature definitions and N instances with hit points and initiative (the Encounters beta, ADR-036) |
| Handouts | Player-facing content and access grants |
| Devices | Join waiting list, class assignment, authentication and device management |
| Displays | Presentation targets and layouts |
| Assets | File metadata, storage and validation |
| Preferences | User and application preferences |
| Rulesets | Optional system-specific extensions |

Each module owns its use cases, validation, repository interfaces, and domain logic.

Modules communicate through application services or explicit domain events rather than importing each other's database implementation.

## 8. Dependency rules

The dependency direction must remain consistent:

```text
Presentation
     |
     v
Application
     |
     v
Domain

Infrastructure ---> Application interfaces
Infrastructure ---> Domain types
```

Rules:

1. Domain modules cannot import infrastructure.
2. Application services cannot depend on HTTP or Socket.IO.
3. Controllers cannot access database repositories directly.
4. Realtime handlers must invoke application services.
5. Frontend applications consume shared contracts, not backend internals.
6. Shared packages must not become a dumping ground for unrelated functionality.

Enforce package boundaries with lint rules and TypeScript project references where practical.

## 9. Desktop runtime

Electron is responsible for the native desktop environment.

### Main process

The main process owns:

- Application startup and shutdown
- Window lifecycle
- Local backend lifecycle
- Native filesystem operations
- Secure inter-process communication
- OS integration
- Application updates

### Renderer process

The renderer hosts the React desktop application.

It must not have unrestricted Node.js access.

Use:

- `contextIsolation: true`
- `nodeIntegration: false`
- A restricted preload API
- Explicit IPC channels
- Strict validation of IPC payloads

The renderer should communicate with the backend through a controlled client abstraction.

### Backend lifecycle

On startup:

1. Initialize application configuration.
2. Open the SQLite database.
3. Apply pending migrations.
4. Initialize repositories and services.
5. Start the Fastify server.
6. Initialize Socket.IO.
7. Report backend readiness to Electron.
8. Open the main application window.

On shutdown:

1. Stop accepting new requests.
2. Notify connected clients.
3. Finish or cancel pending operations safely.
4. Flush persistent work.
5. Close database connections.
6. Release network resources.

The application must not leave orphaned server processes.

### 9.1 Session lifecycle: planning is private, the table opens on demand

The server has two modes, so that preparing a campaign never exposes anything to the network:

| Mode | Listener | Reachable by | Purpose |
|---|---|---|---|
| Planning | `127.0.0.1` only, `Host` header must be `localhost` or `127.0.0.1` | the desktop app | Campaign library, characters, maps, handouts, token and encounter preparation |
| Session | LAN interface (default port configurable) | tablets, TVs, phones, optionally a second GM console | Running the table |

- **Start session** opens a second listener on the primary LAN address and the session port (default 47821) over the same state, and shows the GM key and the join QR code in the GM console. **End session** closes it and disconnects the devices that came through it. The topology, the `Host` rules and the URL layout are in ADR-024.
- While a session runs, the campaign cannot be switched and the application cannot be quit without confirmation.
- Planning edits go through the same application services as live edits: what the GM prepares is what the table plays.
- Devices that were assigned in a previous session reconnect on their own at the next one (§14.2).
- The GM console has a **Curtain** (`Esc` twice, or a button) that covers it with a dark screen at once, because a TV in screen-mirroring mode shows everything on the host computer.

## 10. API and realtime architecture

The HTTP API is the primary interface for commands and queries.

Socket.IO provides live updates and collaborative interactions.

### HTTP

Responsibilities:

- CRUD operations
- Authentication, join and device assignment
- Campaign management
- Asset uploads and downloads
- Snapshot retrieval
- Administrative operations

API contracts are defined in `packages/contracts`.

Fastify route schemas should be the source of truth for runtime validation and OpenAPI generation.

### Realtime

Responsibilities:

- Live map updates
- Token movement
- Handout publication and revocation
- Display updates
- Player status
- Session state notifications

Realtime handlers must not directly modify database records.

They invoke the same application services used by HTTP handlers.

### Event flow

```text
Client Action
     |
     v
Socket.IO Handler
     |
     v
Application Service
     |
     v
Domain Validation
     |
     v
Database Transaction
     |
     v
Persisted State (new revision) + Domain Event
     |
     v
Viewer Filter (one result per connected device)
     |
     v
Realtime Dispatcher
     |
     +----> GM console(s)
     +----> Interactive tablets
     +----> Display TVs
     +----> Player phones
```

Persistent state must be committed before anything is broadcast, and nothing is broadcast that the receiving device may not see (§11, §14.4).

### 10.1 Walkthrough: a phone joins and the GM gives it a class

A real path through the code, from the phone's first request to the GM's console updating. Names are the actual files.

1. **The phone opens `/join`** on the LAN address. `registerRequestGuards` (`guards.ts`) checks that the `Host` is an IP literal (the LAN listener refuses names, ADR-024). `table-web` posts `/api/v1/join`.
2. **`routes/devices.ts`** rate-limits by the caller's address, then calls `DeviceService.join` with the `pr_device` cookie, if there is one. A known cookie returns the same device; an unknown one creates a `WAITING` device with a four-character short ID (`createDevice`, domain), stores only the **hash** of the new cookie, and answers with `Set-Cookie`. Nothing is returned that a phone could use to impersonate another device.
3. **`DeviceService` calls `bus.commit()` after saving.** `StateBus` bumps the revision and tells its listeners. A change is announced only after it has been persisted.
4. **The phone opens its realtime connection** with `view: join`. In `realtime/gateway.ts` the handshake runs `resolveContext` (cookies and socket address become "is this the GM, and which device") and `authorizeView` (may that context open this view). A waiting device is a `WAITING` viewer.
5. **The gateway publishes at most once per 150 ms** (to the devices; the GM's own console is never held back. A change reaches them after 30 ms, so one action's commits merge; a burst reaches the screens as a few snapshots, the last change always included), asks `SnapshotService.load` to read every module once, then, for each connected socket, `project` runs each module's `filter(state, viewer)`. A waiting device receives only `{ shortId }`; the GM receives the whole devices list. A socket whose filtered result did not change receives nothing.
6. **The GM sees the new device** in the Devices panel, reads the short ID off the phone, and picks a class. The console posts `/api/v1/devices/:id/assign`; `requireGm` checks the caller, `DeviceService.assign` runs `assignDevice` (domain: only the three browser classes exist), saves, and commits.
7. **The commit triggers step 5 again.** For the phone's socket, `push` now authorizes the viewer as `DEVICE`, emits `assigned { view }`, and `table-web` navigates to the view of its class. From here the phone receives the snapshots of that class.

The same loop carries every later feature: a service saves and commits, the bus fires, and each device receives only what its own `filter` returns.

## 11. Change publishing

A successful domain mutation must not produce a broadcast that describes state which was never persisted, and a device must never receive state it is not allowed to see.

### 11.1 Per-viewer filtered snapshots (v1)

Within one database transaction the server:

1. Validates and applies the command on the domain state.
2. Persists the change and increments the revision of the affected aggregate (campaign state, map, token set).
3. Appends a domain event to the session event log (history and audit; see DOMAIN_MODEL §26).
4. Commits.

After the commit, the realtime dispatcher computes, **for every connected device**, the view its class is allowed to see (the module `filter()` described in §14.4). It sends that view only if it differs from the last one that device received.

- A connecting or reconnecting device always receives the **complete filtered snapshot** with its revision, so no event replay is needed to recover.
- Messages are idempotent: a client that receives the same revision twice, or an older one, ignores it.
- Delivery to clients is state, not a stream of domain events. Domain events remain language-independent records for history, diagnostics and a future synchronization layer.
- Conflicts on shared state (for example two people moving the same token) are resolved **last write wins** in server arrival order; the client reconciles with the authoritative snapshot.

Why not deltas: a delta must be filtered per viewer too, and a missed delta leaves a device silently wrong. A filtered snapshot is a few kilobytes on a LAN and cannot drift. Deltas may be added per module later as an optimization, after profiling (§25).

### 11.2 Transactional outbox (deferred)

The previous version of this document required a transactional outbox. For v1 it is **deferred** (ADR-016): the application is one process on one SQLite database, and a crash between commit and broadcast is repaired by the full snapshot every device receives on reconnect.

Revisit the outbox if cloud synchronization or remote players need guaranteed, ordered, replayable delivery. If introduced, each event must carry: event ID, type, aggregate ID, aggregate revision, timestamp, actor ID and payload, and clients must tolerate duplicates.

## 12. Map engine architecture

The map engine is a separate package.

It is responsible for rendering and interaction, not campaign persistence.

### Rendering

PixiJS renders:

- Background maps
- Grid overlays
- Map layers
- Tokens
- Labels
- Measurement tools
- Fog of war
- Selection indicators

### Layer model

A map is composed of independent layers.

Suggested layer types:

- Background
- Terrain
- Objects
- Tokens
- Lighting
- Fog of war
- GM annotations

Layer visibility and editability depend on user role and map configuration.

### Interaction model

Map tools should be implemented as independent interaction modules.

Examples:

- Select
- Pan
- Zoom
- Move token
- Measure
- Draw
- Reveal fog
- Place object

Tools emit structured commands. They do not directly write to the database.

### Coordinate system

Use a consistent world coordinate system independent of the rendered viewport.

The renderer converts between:

- Screen coordinates
- World coordinates
- Grid coordinates

This ensures that zooming and viewport resizing do not alter persistent map positions.

### Map synchronization

The backend maintains authoritative map revisions.

A client mutation includes:

- Map ID
- Operation ID
- Expected revision
- Operation payload

The server validates the operation and returns the committed revision.

If the expected revision is stale, the server rejects the mutation or requests reconciliation according to the operation's conflict policy.

Token movement may support optimistic local rendering, but the UI must reconcile with the authoritative result.

### Map sources and reveal

A map has exactly one **source**:

| Source | Content | Notes |
|---|---|---|
| `IMAGE` | An uploaded raster image (PNG or JPEG, up to 30 MB) | Optional **player version**: the same image, same size, with secrets erased. Grid is calibrated by origin X/Y and square size in pixels. Images above about 16 megapixels may fail to decode on iPad and iPhone; the GM console warns |
| `DRAWING` | A scene produced by drawing code that ships with a campaign | Executed on the server only and rendered to SVG **per viewer class**. The drawing code and the secret layers never leave the server. Used by campaigns with procedural maps |

**Reveal** in v1 is area based: a map has rectangular areas (column, row, width, height in grid squares) that the GM hides or shows. Free-form fog of war and line of sight are later features (later epics).

- With an `IMAGE` that has **no player version**, a hidden area *covers* the map for players but does not *censor* it: the original file remains downloadable. The GM console must say so.
- With a player version, non-GM devices receive **only** the player version; the original is never served to them.
- PixiJS renders what the server sent for that viewer. The client never holds a layer it may not see.

### Tokens

Tokens follow a **definition + numbered instances** model:

- A `TokenDefinition` holds what is shared: name, glyph or image, colour, whether it is a player character (PC), an optional aura radius.
- A `TokenInstance` is one placement: the definition, a number (Goblin 1, Goblin 2, …), the grid position on a map, and a `hidden` flag.
- N identical creatures are **one definition and N instances**, never N definitions.
- Tokens are position-only. Hit points, initiative and dice belong to the Encounters module, which references token instances but does not change this model.
- A player phone moves only the instance of its own PC. The PC comes from the device, never from the request. For a non-GM, a hidden token, a hidden area and a wall produce the **same** answer (§14.4).

## 13. Asset management

Assets include:

- Map images
- Tokens
- Portraits
- Handout images
- Audio files
- Other campaign attachments

Store asset files separately from relational metadata. Release 0.3 stores map pictures in `assets/images/<id>.<ext>` (the database keeps their description and a SHA-256, so the same picture is one file); the other folders arrive with their features.

Suggested layout:

```text
data/
├── innboard.sqlite
├── assets/
│   ├── maps/
│   ├── tokens/
│   ├── portraits/
│   ├── handouts/
│   └── attachments/
├── backups/
└── logs/
```

Asset metadata should include:

- Asset ID
- Original filename
- Storage path
- MIME type
- File size
- Content hash
- Creation timestamp
- Associated campaign

Use content hashes to detect duplicate files and verify integrity.

Uploads must validate file size, MIME type, extension, and actual file content.

Asset access must be authorized independently from metadata access.

Do not expose arbitrary filesystem paths through HTTP endpoints.

## 14. Devices, authentication and authorization

What can attack these rules, and the answer to each threat, is in [the threat model](security/threat-model.md).

InnBoard has distinct security contexts. LAN connectivity does not imply trust.

### 14.1 Security contexts and device classes

The **desktop privileged context** (Electron main process and the GM renderer) has access to all GM functionality. It must not be exposed to browser clients or serialized into browser-accessible tokens.

Browser devices belong to one of four **classes**, assigned by the GM:

| Class | Typical device | Capabilities |
|---|---|---|
| `GM` | the desktop app; optionally a second console opened from the LAN with the GM key | everything |
| `INTERACTIVE` | the shared tablet in the middle of the table | pan and zoom, drags the **PCs'** tokens (ADR-034), shows handouts |
| `DISPLAY` | a TV or projector | full-screen presentation; no controls; no secrets |
| `PLAYER` | each player's phone | picks a character (PC), sees the map, moves **only** its own token, receives handouts |

A device never chooses its own class. It declares the **view** it wants to open; the server compares that with the capabilities of its session (assigned class, GM key, chosen PC). A phone that asks for the GM view is rejected with `403`. A browser device must never acquire GM permissions by modifying a request or client-side state.

### 14.2 Join workflow: the waiting list

There is no pairing code. A device the GM has not set up goes through a **waiting list**:

1. The device opens `/join` (typed, from the generic join QR code on the GM console or on a waiting TV). It receives an opaque device cookie and shows a short **ID**.
2. It appears in the GM console, section *Screens › Waiting for you*, with the same ID and a guess at what it is (for example "Mac · Safari"). The guess is only a hint: an iPad's Safari announces itself as a Mac and two iPads look alike, so **the ID is what identifies the device**.
3. The GM presses **Tablet**, **TV** or **Phone**; the device moves on to the right view by itself.
4. The assignment is persisted and survives restarts. **Disconnect** makes the device unknown again: its open page is sent back to `/join`, and a phone gives up its PC.

**Phones** open `/player` and pick a PC; no assignment is needed. A PC taken by a phone shows as "taken" to the others, and the GM can free it.

**QR codes are drawn on the GM console only**, never on the TV or in a log, because some carry secrets:

| QR code | What scanning does | Lifetime |
|---|---|---|
| Join (generic) | opens `/join` | permanent, carries no secret |
| Tablet | the scanning device becomes an interactive tablet | single use, 5 minutes, a new one replaces the old |
| One per character (release 0.4) | the phone enters already as that PC, taking it over from a stale session | until the server restarts |
| Another GM screen | opens the console with the GM key | the key itself; show only to a trusted device |

A TV browser cannot scan a QR code, so a TV always goes through the waiting list. A web app launched from the iOS Home Screen keeps cookies separate from Safari's: assign it from the waiting list rather than by QR code.

Credentials are opaque random tokens in `HttpOnly` cookies. The server stores hashes, never plaintext, and every credential is revocable. The GM key is generated at every start. A GM session left without a change for 12 hours ends too. After a restart, a GM console opened over the LAN loses access (its sessions live in memory) and asks to be reopened with the new key; a console opened from `localhost` needs no key.

The waiting list is capped and `/join` is rate-limited, so an unknown device on the network cannot flood the console.

### 14.3 Authorization

Authorization is enforced by the backend. A permission check considers:

- Device identity and class
- The PC chosen by a player device (taken **from the device, never from the request body**)
- Campaign membership and settings
- Resource ownership or visibility
- Current session state

The client may hide unavailable controls, but that is not a security boundary.

### 14.4 Secret filtering

Hidden campaign information is filtered **on the server**, never hidden with CSS or by trusting the client.

1. Every module exposes a `filter(state, viewer)` function that returns exactly what that viewer may receive. The core never sends raw state.
2. Hidden areas, hidden tokens, GM notes, drawing code, the original image of a map that has a player version, and join tokens **never** reach a non-GM device: not in snapshots, not in API responses, not in error messages, not in asset URLs.
3. For a non-GM, a hidden token, a hidden area, a wall and a thing that does not exist produce the **same** answer.
4. Join tokens appear only in the GM snapshot and in the QR codes the GM console draws. Never in a log, a terminal, a TV or any other view.
5. **Definition of done:** every feature that adds data a viewer must not see adds a test that searches everything a non-GM device received (snapshots, API bodies, headers, asset lists) for the secret value.

## 15. LAN networking and transport security

The local backend is accessible to devices on the same network only while a session is running (§9.1).

### Network binding

The backend must:

- Bind to loopback in planning mode.
- Bind to the primary LAN interface in session mode: the interface of the default route, leaving out virtual and link-local interfaces. The GM console lets the GM pick another interface for its QR codes.
- Never expose the service to public interfaces by default.

### Transport: plain HTTP is the supported baseline

iPad and iPhone Safari do not trust a self-signed certificate without the user installing and enabling a profile, and a browser that does not trust the certificate refuses the WebSocket upgrade as well. Asking players to do that at the table is not acceptable. Therefore (ADR-015):

- The LAN listener serves **plain HTTP**. Authentication relies on opaque cookies, the waiting list and the GM's assignment.
- Client code must work in a **non-secure context**: no `crypto.randomUUID`, Service Worker, Wake Lock or clipboard API. Generate identifiers on the server.
- The server validates the `Host` header (planning mode accepts only `localhost` and `127.0.0.1`, so a web page cannot reach it through DNS rebinding) and the `Origin` of state-changing requests and Socket.IO handshakes.
- HTTPS remains an **optional future** setting for remote play. If it is introduced it needs a clear certificate generation and trust workflow, and it must not become a requirement for local play.

### Network discovery

mDNS may be used to advertise the local server. Discovery is optional: devices connect through a typed address or a QR code. The generic join QR code contains only the connection URL.

## 16. Client application architecture

InnBoard has two client applications.

### Desktop application

Primary responsibilities:

- Campaign management and session preparation
- Map and dungeon editing
- Content management
- GM console and DM screen
- Device management (waiting list, assignments, QR codes, disconnect)
- Session control (start, end, Curtain)

### Table web application (`table-web`)

One browser application with **one shell** and one view per device class (§14.1): `join`, `interactive`, `display`, `player`. The device declares the view it wants; the server decides whether it may have it.

- **interactive**: pan and zoom, drags the PCs' tokens (ADR-034), shows handouts.
- **display**: read-only, full-screen presentation of what the GM selected. No controls. No secrets.
- **player**: character selection, own character information, the shared map, own token, handouts.

Rules for every view:

- Safari (macOS, iPadOS, iOS) is the **reference browser**. Touch targets are at least 44 px and nothing requires hover.
- It works offline: no CDN, no external fonts, no remote scripts.
- It never receives hidden GM content in an API response or realtime message (§14.4).
- It reconnects by itself (backoff), detects a dead stream, and restarts when iOS brings the page back to the foreground.

Using one shell lets the views share the API client, the realtime client, localization and the map renderer without three build pipelines. Views keep separate navigation and interaction models; do not force them into one universal interface (ADR-020).

### Shared frontend packages

Common functionality is shared where useful:

- API client
- Realtime client
- Localization
- Shared UI primitives
- Common content renderers

## 17. State management

Use different mechanisms for different categories of state.

| State | Technology |
|---|---|
| Persistent domain state | SQLite |
| Remote server state | TanStack Query |
| Local UI state | Zustand |
| Realtime connection state | Realtime client store |
| Map viewport state | Map engine local state |
| Temporary editor state | Feature-local React state |

Avoid duplicating the full domain state in multiple frontend stores.

The server remains authoritative for persistent campaign data.

## 18. Localization

The initial product languages are:

- English (`en`)
- Italian (`it`)

Localization applies to all user-facing applications.

### Rules

1. No user-facing text should be hardcoded in components.
2. Translation keys should be stable and namespaced.
3. API enum values and error codes must remain language-independent.
4. Dates, times, and numbers must use locale-aware formatting.
5. User-created content must not be automatically translated.
6. The selected locale must persist in application preferences.

Suggested structure:

```text
packages/i18n/
├── locales/
│   ├── en/
│   │   ├── common.json
│   │   ├── campaign.json
│   │   ├── session.json
│   │   ├── maps.json
│   │   └── errors.json
│   └── it/
│       ├── common.json
│       ├── campaign.json
│       ├── session.json
│       ├── maps.json
│       └── errors.json
```

The desktop application and browser clients may have independent locale preferences.

## 19. Ruleset architecture

The core application must remain generic.

A ruleset module may provide:

- Character data schemas
- Attribute definitions
- Skill definitions
- Optional validation
- Rule-specific content templates
- Character sheet rendering
- Optional calculations

Ruleset integrations must not redefine core campaign, session, map, or handout behavior.

A ruleset should be registered through an explicit extension interface.

Avoid implementing a universal rules engine until actual supported systems require one.

## 20. AI integration architecture

AI is an optional application service.

It must not be a dependency of the core application.

Potential capabilities:

- NPC generation
- Location descriptions
- Encounter preparation
- Session summaries
- Search across campaign notes
- Handout drafting
- Adventure brainstorming

### Integration rules

1. AI features must be opt-in.
2. External AI providers must be accessed through provider adapters.
3. Campaign data must not be transmitted without explicit user consent.
4. GM-only content must never be included in player-facing AI outputs by default.
5. AI-generated content must be treated as a draft.
6. AI actions must not silently modify persistent campaign data.

Suggested abstraction:

```ts
interface AIProvider {
  generateText(input: AIRequest): Promise<AIResponse>;
}
```

This permits future support for hosted providers and local models.

## 21. Database strategy

SQLite is the primary persistence layer.

Use Drizzle ORM for schema definition, queries, and migrations.

### Rules

- Use foreign keys.
- Enable WAL mode where appropriate.
- Keep transactions short.
- Index frequently queried foreign keys.
- Store timestamps consistently in UTC.
- Use explicit migrations.
- Avoid storing large binary files in relational tables.
- Back up the database and assets as a consistent unit.

### Repository boundaries

Repositories are owned by their corresponding domain modules.

Application services depend on repository interfaces, not Drizzle-specific implementations.

Two scopes, two owners (ADR-030). The installation's repositories (devices, the campaign library) are bound once at start-up. Every campaign-scoped repository, the unit of work that guards them and the campaign's file store come from the **open campaign** (the `OpenCampaign` port, `packages/application/src/open-campaign.ts`), which the composition root holds in one place (`OpenCampaignSlot`, `apps/server`). Services and snapshot modules ask it on every call and never keep what it returns, so opening another campaign swaps them all at once. Routes never see it: they get only the open campaign's files, to stream them.

### Backup and restore

A backup must include:

- SQLite database
- Asset directory
- Application metadata required to restore the installation

A restore workflow must validate the backup before replacing current data.

The initial implementation should favor a simple reliable backup strategy over complex incremental backup mechanisms.

### Campaign packs

- A campaign's private content (names, plots, maps, handouts, drawing code) belongs to the campaign and lives in the application's data folder or in a campaign folder the GM chose. It **never** lives in this repository.
- A campaign is exported and imported as a versioned package.
- A campaign pack may carry **server-side code**, such as the drawing code of `DRAWING` maps (§12). Pack code runs in the server process and is as trusted as the GM's own files: it is loaded only from folders the GM opened in planning mode, and a device on the LAN can never upload it.
- Automated tests use the fictional campaign in `fixtures/demo-campaign/`.

## 22. Cloud-readiness

InnBoard v1 is local-first.

The architecture should nevertheless avoid assumptions that make future remote hosting impossible.

Prepare for:

- Configurable host and port
- Configurable storage backend
- Explicit authentication providers
- Database access through repository interfaces
- No reliance on desktop-only globals in domain code
- Stateless HTTP handlers where practical
- Explicit user and device identities

Do not introduce cloud infrastructure in v1 solely for hypothetical future requirements.

A future hosted deployment may replace SQLite with PostgreSQL and local assets with object storage.

The domain and application layers should remain largely unchanged.

## 23. Logging and diagnostics

Use structured logs.

Log categories:

- Application lifecycle
- HTTP requests
- Realtime connections
- Authentication
- Database operations
- Asset operations
- Synchronization
- Errors

Logs must never include:

- Plaintext authentication tokens
- Join tokens, QR tokens and the GM key
- Unnecessary personal information
- Private campaign content by default

Provide a diagnostics view with:

- Application version
- Backend status
- Database status
- LAN status
- Connected device count
- Active session
- Storage usage
- Recent errors

## 24. Testing strategy

### Unit tests

Test:

- Domain invariants
- Application services
- Permission policies
- Validation rules
- Localization utilities
- Map coordinate transformations

### Integration tests

Test:

- Database repositories
- Transaction boundaries
- API endpoints
- Authentication
- Authorization
- Event publishing
- Asset access
- Migration behavior

### Realtime tests

Test:

- Device connection
- Role-specific room membership
- Event authorization
- Duplicate event handling
- Reconnection
- Revision conflicts
- Outbox recovery

### End-to-end tests

Important workflows:

1. Create a campaign.
2. Create a session.
3. Import a map.
4. Join a phone through `/join`, assign it as a player and pick a character.
5. Join a TV and assign it as a display.
6. Start a session.
7. Publish a handout.
8. Move a token.
9. Update a display.
10. Stop the session.
11. Close and reopen InnBoard.
12. Verify persisted state.

### Browser tests

Playwright runs against **WebKit** (Safari's engine), with projects for iPhone, iPad and desktop Safari, against the **real built server as a separate process**. Cover the join → assign → view flow for each device class, touch-sized targets and reconnection.

Open the pages at the computer's **LAN address, never `127.0.0.1`**: loopback is treated as a secure context, so `crypto.randomUUID` and similar APIs would work there and fail at the table. The tests assert `window.isSecureContext === false`. When the computer has no LAN address the tests are skipped with that reason, never passed silently.

Run them several times: this layer found three races that unit tests with fake sockets could not (the join page opening its socket before it had a cookie, a device assigned in the gap before its socket connected, and a default object recreated on every render that reconnected forever). Final confirmation still happens on the real iPad and iPhone before a release.

### Security tests

Test:

- Unauthorized access to GM data
- Privilege escalation attempts, including a phone declaring the GM view
- Expired or reused tablet QR tokens
- Revoked device credentials
- Invalid origins and `Host` headers
- Malformed uploads
- Asset path traversal
- Unauthorized realtime events
- **Secret search**: for every feature with hidden data, serialize everything each non-GM class received (snapshots, API bodies, headers, asset lists) and assert that the secret value is absent
- A phone cannot move a token that is not its own PC, and a hidden token, a hidden area and a wall give a non-GM the same answer
- Join tokens appear only in the GM snapshot

## 25. Performance considerations

Initial targets should be validated through profiling rather than assumed.

Priorities:

- Fast desktop startup
- Responsive campaign navigation
- Smooth map panning and zooming
- Low-latency local realtime updates
- Efficient asset loading
- Stable memory usage during long sessions

Map rendering should avoid unnecessary React re-renders.

Large maps should use appropriate texture management and rendering optimizations.

Assets should be loaded on demand where possible.

## 26. Build and deployment

The desktop application is packaged for supported operating systems.

The build pipeline should:

1. Run type checking.
2. Run linting.
3. Run unit tests.
4. Run integration tests.
5. Build shared packages.
6. Build the backend.
7. Build frontend applications.
8. Package Electron.
9. Run smoke tests on the packaged application.

Development and production environments must use different configuration profiles.

The packaged application must include the required local web assets and server runtime.

## 27. Implementation phases

Phases are **table-first**: each one is a vertical slice that ends with something the GM can use at the table. An earlier engine was the behavioural and test reference for phases 2 to 6 (ADR-019).

### Phase 1 — Foundation (release 0.1)

- Initialize monorepo
- Configure TypeScript and build system
- Configure Electron
- Create React desktop shell
- Start local Fastify server (loopback)
- Configure SQLite and migrations
- Implement structured logging
- Establish shared contracts
- Localization infrastructure with `en` and `it` and a key-parity test

### Phase 2 — Devices and realtime (release 0.2)

- Planning and session modes, Start / End session (§9.1)
- `/join` waiting list, device classes, GM key, QR codes (§14.2)
- Socket.IO gateway with per-viewer filtered snapshots (§11)
- `table-web` shell with the join, interactive, display and player views
- Authorization policies and the secret-search test helper

### Phase 3 — Maps (release 0.3)

- Asset manager
- `IMAGE` maps with player version, grid calibration and reveal areas
- Dungeons and maps
- PixiJS rendering with zoom, pan and pinch on the console, the tablet, the TV and the phones (the console loads Pixi's eval-free build because of its CSP, ADR-025)
- GM map preview and calibration UI

### Phase 4 — Tokens and handouts (releases 0.4 and 0.5)

- Token definitions and numbered instances, hidden tokens (§12)
- Player characters, PC ownership by device
- Token dragging on the interactive tablet and on phones
- Handouts and handout sharing

### Phase 5 — Studio (release 0.6)

- Campaign library (create, open, add a campaign by path)
- Planning dashboard: characters, maps, handouts, tokens
- Curtain, TV-mirroring guidance, reconnect after restart

### Phase 6 — Our campaign on InnBoard (release 0.7)

- `DRAWING` maps with server-side drawing code from a campaign pack
- Parity and rehearsal tests run on the private campaign pack

### Phase 7 — Campaign, session and content management (releases 0.8 to 0.10)

- Campaign and session CRUD, session notes
- NPCs, items, locations and content links; character portraits
- GM workspace and search
- Backup, restore, export and import

### Phase 8 — Quality and extensibility (releases 0.10 and 1.0)

- Diagnostics and performance profiling
- Ruleset extension interface
- Release packaging and smoke tests on the packaged application

### Phase 9 — The betas (named milestones, ADR-036 as amended; tags `v1.0.0-beta.N`, ADR-027 as amended)

- The Demo Table: the demo campaign shipped in the app, covering every manual check, each with a test
- Lamplight: the visual identity (skin, not layout) and an in-app tour on the demo
- The Assistant: the AI graph (Assistant, RAG, Writer, Summarizer), OpenAI-compatible provider, local embeddings (ADR-041); target for the stable `v1.0.0`
- The Cartographer: rooms and free fog on picture maps; dungeons drawn from scratch as declarative data (ADR-042)
- The Dungeon Weaver: the Dungeon and Room filler nodes
- Bring Your Hero: the first ruleset (SRD 5.2) and character sheets brought from the public builder
- Encounters: creature definitions and N instances with hit points and initiative, combat tracker views for the GM, the interactive tablet and the TV, secret filtering of enemy statistics, the Creature node
- The Workshop: walls, measurement, reusable assets

Cloud synchronization is off the backlog; ADR-011 keeps it possible.

## 28. Architectural decisions

Each decision has a file in `docs/adr/` named `ADR-NNN-slug.md` with *Context*, *Decision*, *Consequences* and *Status*. This table is the index. Other documents refer to it instead of keeping their own numbering.

| ID | Decision | Status | File |
|---|---|---|---|
| ADR-001 | Electron desktop runtime | Accepted | `adr/ADR-001-electron-desktop-runtime.md` |
| ADR-002 | React + TypeScript frontend | Accepted | `adr/ADR-002-react-typescript-frontend.md` |
| ADR-003 | Modular monolith backend | Accepted | `adr/ADR-003-modular-monolith.md` |
| ADR-004 | SQLite local persistence | Accepted | `adr/ADR-004-sqlite-persistence.md` |
| ADR-005 | Fastify HTTP API | Accepted | `adr/ADR-005-fastify-http-api.md` |
| ADR-006 | Socket.IO realtime transport | Accepted | `adr/ADR-006-socketio-realtime.md` |
| ADR-007 | PixiJS map rendering | Accepted | `adr/ADR-007-pixijs-map-rendering.md` |
| ADR-008 | Server-authoritative persistent state | Accepted | `adr/ADR-008-server-authoritative-state.md` |
| ADR-009 | Separate desktop and browser security contexts | Accepted | `adr/ADR-009-security-contexts.md` |
| ADR-010 | Transactional outbox for critical events | Deferred (see ADR-016) | `adr/ADR-010-transactional-outbox.md` |
| ADR-011 | Local-first, cloud-ready architecture | Accepted | `adr/ADR-011-local-first-cloud-ready.md` |
| ADR-012 | English and Italian localization (i18next) | Accepted | `adr/ADR-012-localization.md` |
| ADR-013 | Generic core with optional ruleset modules | Accepted | `adr/ADR-013-ruleset-modules.md` |
| ADR-014 | Join waiting list instead of pairing codes | Accepted | `adr/ADR-014-join-waiting-list.md` |
| ADR-015 | Plain HTTP on the LAN | Accepted | `adr/ADR-015-plain-http-lan.md` |
| ADR-016 | Per-viewer filtered snapshots, outbox deferred | Accepted | `adr/ADR-016-filtered-snapshots.md` |
| ADR-017 | Four device classes (GM, interactive, display, player) | Accepted | `adr/ADR-017-device-classes.md` |
| ADR-018 | Token definition plus numbered instances | Accepted | `adr/ADR-018-token-definition-instances.md` |
| ADR-019 | Table-first release order; the earlier engine frozen until parity | Accepted | `adr/ADR-019-table-first-order.md` |
| ADR-020 | Safari as reference browser; one `table-web` shell | Accepted | `adr/ADR-020-safari-single-shell.md` |
| ADR-021 | Tailwind CSS and shadcn/ui for the interface | Accepted | `adr/ADR-021-tailwind-shadcn-ui.md` |
| ADR-022 | Toolchain and pinned versions | Accepted | `adr/ADR-022-toolchain-versions.md` |
| ADR-023 | Devices belong to the installation; holds belong to the campaign (amended 0.6) | Accepted | `adr/ADR-023-devices-belong-to-installation.md` |
| ADR-024 | Listener topology, URL layout and who counts as the GM | Accepted | `adr/ADR-024-listeners-and-url-layout.md` |
| ADR-025 | Maps are dungeon levels, installation-level, with one active map and anonymous covers | Accepted | `adr/ADR-025-maps-active-map-covers.md` |
| ADR-026 | Characters and tokens: installation-level, one holder per character, who may move what | Accepted | `adr/ADR-026-characters-and-tokens.md` |
| ADR-027 | Versioning: tags, beta prereleases, one product version | Accepted | `adr/ADR-027-versioning.md` |
| ADR-028 | Handouts: installation-level, image or document, granted per character, filtered per viewer | Accepted | `adr/ADR-028-handouts.md` |
| ADR-029 | Workflow guards: quiet check, narrow and release e2e, a release script, and a command guard (check and e2e policy amended by ADR-035) | Accepted | `adr/ADR-029-workflow-guards.md` |
| ADR-030 | A campaign is a folder: own database and files, a library, one open campaign, scoped routes | Accepted | `adr/ADR-030-campaign-is-a-folder.md` |
| ADR-031 | A private `master`, generated public `dev` and `stable` branches, an allowlist and a leak check | Accepted, amended by ADR-040 | `adr/ADR-031-private-master-public-branches.md` |
| ADR-032 | Pack code in the campaign folder, the unchanged drawing contract, drawn maps rendered per class as SVG textures, overlays, no covers | Accepted | `adr/ADR-032-pack-code-and-drawn-maps.md` |
| ADR-033 | A TV window opened by the console on the GM's own computer, assigned without pairing | Accepted | `adr/ADR-033-tv-window-on-the-gm-computer.md` |
| ADR-034 | The tablet moves the PCs only, closes its own handout and undoes its last move | Accepted | `adr/ADR-034-tablet-moves-pcs-and-closes-its-handout.md` |
| ADR-035 | Test cost: cached check, e2e three-in-a-row only at release, one heavy run at a time | Accepted | `adr/ADR-035-test-cost.md` |
| ADR-036 | Encounters and the AI assistant move in the betas; cloud foundations last (amends ADR-019's order) | Accepted | `adr/ADR-036-beta-order.md` |
| ADR-037 | Campaign notes are Markdown files in the campaign folder (amends ADR-030; replaces the NPC, Item, Location and content-link entities) | Accepted | `adr/ADR-037-campaign-notes-are-markdown-files.md` |
| ADR-038 | Backups, export and portable campaigns: one zip format, import forks, backups outside the folder, one name rule on every system | Accepted | `adr/ADR-038-backups-export-and-portable-campaigns.md` |
| ADR-039 | Installers are built by CI from the `stable` branch (macOS, Windows, Linux; unsigned) | Accepted, amended by ADR-040 | `adr/ADR-039-installers-built-from-stable.md` |
| ADR-040 | Going public: three public branches, updates, MIT and a landing page | Accepted | `adr/ADR-040-going-public.md` |
| ADR-041 | The AI assistant is a LangGraph.js graph of specialized nodes (OpenAI-compatible provider, local embeddings, GM-only proposals) | Accepted | `adr/ADR-041-ai-graph-of-specialized-nodes.md` |
| ADR-042 | Dungeons from the map editor and the AI are declarative data; AI-written code never runs | Accepted | `adr/ADR-042-dungeons-are-declarative-data.md` |

## 29. Open architectural decisions

The following decisions require validation during implementation:

### HTTPS for remote play

Plain HTTP is the LAN baseline (ADR-015). Decide only when cloud or remote players are scheduled how, and whether, HTTPS is offered and what its trust workflow is.

### Native module packaging

**Resolved for macOS (release 0.1, ADR-004):** `better-sqlite3` 13 uses Node-API prebuilds and loads unchanged in Node and Electron. Still to validate before 1.0: the same on Windows and Linux, and `asar` unpacking and code signing of the native file in the packaged application.

### Network discovery

Choose the initial mDNS implementation and fallback connection workflow.

### Map conflict handling

Define operation-specific conflict policies for token movement, layer editing, and fog-of-war updates.

### Event retention

Determine how long dispatched events remain available for reconnect and recovery.

### Asset transfer

Determine whether large asset uploads require resumable transfer in the first release.

### Database concurrency

Validate SQLite transaction and WAL behavior under simultaneous desktop and LAN activity.

### Ruleset extensions

Define whether extensions are built-in packages only or may eventually support third-party plugins.

### AI provider configuration

Decided (ADR-036, ADR-041): no account; one OpenAI-compatible adapter (OpenRouter, Ollama, LM Studio, OpenAI), the key in Electron `safeStorage`, a notice at setup saying where the notes are sent, and AI off by default.

---

## 30. Definition of architectural success

The architecture is successful when:

- InnBoard works fully offline for its core desktop workflows.
- Browser clients can connect over a local network.
- Browser clients cannot escalate their privileges.
- GM-only content remains inaccessible to players, and a secret-search test proves it for every feature with hidden data.
- An unassigned device sees nothing of the campaign.
- Tablet, TV and phones work in Safari over plain HTTP.
- Our current campaign runs on InnBoard with the behaviour proven by rehearsal tests (release 0.7).
- All persistent mutations pass through application services.
- Realtime updates are published only after persistence.
- Maps remain responsive during normal session use.
- Campaign content is reusable across different presentation surfaces.
- English and Italian interfaces can evolve independently of domain logic.
- New rulesets and integrations can be added without rewriting the core.
- A future hosted backend remains technically feasible.

**Final architectural direction:** InnBoard v1 should be a local-first Electron application backed by a modular Fastify server, with SQLite persistence, a shared TypeScript domain/application core, and browser-based LAN clients. Keep the system deliberately simple at deployment time, but strict about module boundaries, authorization, and synchronization.

## Performance budgets

Measured on a large campaign made on the spot (500 linked notes, 30 maps, 40 tokens, 6 phones, 2 tablets, a TV): the campaign opens in under 2 s, the Campaign manager draws its graph in under 1 s, a token moved on one tablet shows on another in under 300 ms. Run only with `INNBOARD_PERF=1`; they report `OK` or `OVER` and never fail a run (ADR-040).
