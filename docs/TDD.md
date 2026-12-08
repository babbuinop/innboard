# InnBoard
## Technical Design Document & Product Backlog
**Revision:** 2026-11-24 (specification revision, not a product release; ADR-027)  
**Status:** Initial Product Specification, amended with field experience from an earlier engine  
**Product Type:** Desktop Application  
**Initial Product Languages:** English (en), Italian (it)

> **Changes from 1.1**
>
> - Product renamed from "Chronicle" to **InnBoard**.
> - Four device classes (GM, interactive tablet, TV display, player phone) and a `/join` waiting list replace "Player Portal + Display Mode + pairing codes" (§1, §10, §14).
> - Plain HTTP on the LAN, Safari as reference browser (§14.3, ADR-015, ADR-020).
> - Tokens are a v1 entity (definition + numbered instances); maps have `IMAGE` and `DRAWING` sources with area-based reveal (§6, §11).
> - The repository tree and the ADR list now live only in `ARCHITECTURE.md` (§4, §19).
> - Release order is table-first; see ADR-019.
> - Tailwind CSS and shadcn/ui are confirmed as the UI stack and the design system now specifies how they are implemented (§2.1, `DESIGN_SYSTEM.md` §16, ADR-021).

---

# 1. Product Vision

InnBoard is a desktop application designed to help Game Masters (GMs) prepare, organize, and run tabletop role-playing game sessions.

The application provides a unified workspace for managing campaigns, sessions, maps, NPCs, items, notes, handouts, and other game materials.

During a session, the GM can use InnBoard to manage their private workspace while sharing selected content with players through devices connected over the local network.

The application supports four experiences, one per device class:

1. **GM Workspace:** A private environment for preparing and running campaigns and sessions. It is also available as a second console on the LAN, opened with the GM key.
2. **Interactive Table:** A browser view for the shared tablet in the middle of the table: pan and zoom the map, drag the visible tokens, see the handouts.
3. **Display Mode:** A presentation interface designed for a second monitor, TV, or projector. Read-only, with no controls and no secrets.
4. **Player Portal:** A browser view on each player's phone: pick a character, see the shared map, move only that character's token, receive handouts.

InnBoard is system-agnostic and should support different tabletop RPG systems without requiring changes to its core architecture.

## 1.1 Product Principles

- Local-first: the application must work without an internet connection.
- Desktop-first: the primary experience is a desktop application.
- LAN-enabled: players' devices can connect to the GM's application over the local network.
- Modular: features should be independent and extensible.
- System-agnostic: game rules must not be tightly coupled to the core application.
- Privacy-oriented: the GM controls what information is visible to each player.
- Extensible: cloud synchronization and AI features can be added without redesigning the core.
- Multilingual: the product must support English and Italian from its first release.
- Table-ready: tablet, TV and phones work in Safari (macOS, iPadOS, iOS) over a plain HTTP LAN, with nothing to install on players' devices.
- Secret-safe: hidden content is filtered on the server and never reaches a device that must not see it.

---

# 2. Technology Stack

## 2.1 Desktop Application

| Component | Technology |
|---|---|
| Desktop framework | Electron |
| UI framework | React |
| Language | TypeScript |
| Build tool | Vite |
| Package manager | pnpm |
| Monorepo | Turborepo |
| UI styling | Tailwind CSS, driven by semantic design tokens as CSS variables (`DESIGN_SYSTEM.md` §16) |
| UI components | shadcn/ui, copied into `packages/ui` and built on Radix UI primitives (ADR-021) |
| Icons | Lucide (`lucide-react`) |
| Fonts | Inter, self-hosted and bundled; no CDN |
| State management | Zustand |
| Server state | TanStack Query |
| Validation | Zod |

## 2.2 Backend

| Component | Technology |
|---|---|
| Local API server | Fastify |
| Real-time communication | Socket.IO |
| Data validation | Zod |
| Database | SQLite |
| ORM / migrations | Drizzle ORM |
| Authentication | Join waiting list, GM-assigned device classes, opaque revocable device cookies |

## 2.3 Maps and Rendering

| Component | Technology |
|---|---|
| Map rendering | PixiJS |
| Map interaction | Custom interaction layer |
| Image processing | Extensible asset pipeline |
| Map storage | Local filesystem |

## 2.4 Testing and Quality

| Component | Technology |
|---|---|
| Unit testing | Vitest |
| UI testing | React Testing Library |
| End-to-end testing | Playwright |
| Code quality | ESLint |
| Formatting | Prettier |

## 2.5 Future Cloud Infrastructure

The initial product must work entirely locally.

Future cloud functionality may use:

- PostgreSQL for remote persistence.
- S3-compatible object storage for assets.
- A dedicated cloud synchronization service.
- Remote authentication and account management.

Cloud infrastructure must not be a dependency of the initial release.

---

# 3. Architecture Overview

InnBoard should follow a **local-first, modular monolith architecture**.

The desktop application hosts the local backend, database, and asset storage. Other devices connect through the local network.

## 3.1 High-Level Architecture

```text
                 INNBOARD DESKTOP
+------------------------------------------------+
|                                                |
|  React UI                                      |
|  - Campaign Manager                            |
|  - Session Manager                             |
|  - GM Workspace                                |
|  - Map Editor                                  |
|  - Content Manager                             |
|                                                |
+------------------------+-----------------------+
                         |
                         v
+------------------------------------------------+
|              LOCAL APPLICATION SERVER          |
|                                                |
|  Fastify REST API                              |
|  Socket.IO                                     |
|  Authentication and Permissions                |
|  Domain Services                               |
|                                                |
+------------------------+-----------------------+
                         |
              +----------+----------+
              |                     |
              v                     v
       SQLite Database        Local Asset Storage
              |
              v
       Domain Events
              |
              v
       LAN Connected Devices
       - Interactive tablet
       - Display TV
       - Player phones
       - Second GM console
```

## 3.2 Architectural Guidelines

- Keep business logic outside React components.
- Keep domain entities independent of the UI.
- Use explicit service boundaries.
- Validate all external input.
- Enforce permissions on the server.
- Treat the local server as the authoritative source of truth.
- Use events for real-time communication.
- Keep external integrations behind interfaces.
- Avoid premature microservice architecture.

---

# 4. Monorepo Structure

InnBoard is a pnpm and Turborepo monorepo. The **authoritative repository tree is in `ARCHITECTURE.md` §5**; it is not repeated here so the two documents cannot diverge.

In short: `apps/desktop` (Electron and the React GM interface), `apps/server` (Fastify and Socket.IO), `apps/table-web` (one browser shell for the interactive, display, player and join views), shared `packages/*` (domain, application, contracts, database, map-engine, ui, i18n, config, test-utils), `fixtures/demo-campaign` and `docs/` with `docs/adr/`.

Domain logic, infrastructure and UI must remain clearly separated.

---

# 5. Localization and Internationalization (i18n)

Localization is a core product requirement and must be implemented from the beginning.

The first supported languages are:

- English: `en`
- Italian: `it`

English should be the default language for new installations, while users must be able to change the application language at any time.

## 5.1 Localization Scope

All user-facing application elements must be localizable, including:

- Navigation and menus.
- Buttons and labels.
- Dialogs and confirmation messages.
- Form validation errors.
- Notifications and alerts.
- Empty states and onboarding.
- Settings and preferences.
- Tooltips and contextual help.
- Player Portal.
- Display Mode.
- Map editor tools and controls.
- System-generated messages.

Game content created by users must not be automatically translated.

For example, an NPC's name, description, or campaign notes must remain exactly as entered by the GM unless a future translation feature is explicitly requested.

## 5.2 Recommended Localization Architecture

Use a dedicated localization package based on a standard React-compatible internationalization library.

Recommended option: `i18next` with `react-i18next`.

Example structure:

```text
packages/localization/
├── src/
│   ├── index.ts
│   ├── config.ts
│   └── locales/
│       ├── en/
│       │   ├── common.json
│       │   ├── campaigns.json
│       │   ├── sessions.json
│       │   ├── maps.json
│       │   └── settings.json
│       │
│       └── it/
│           ├── common.json
│           ├── campaigns.json
│           ├── sessions.json
│           ├── maps.json
│           └── settings.json
```

Example translation files:

**English**

```json
{
  "common": {
    "save": "Save",
    "cancel": "Cancel",
    "delete": "Delete",
    "loading": "Loading..."
  },
  "campaigns": {
    "title": "Campaigns",
    "create": "Create campaign",
    "empty": "No campaigns yet."
  }
}
```

**Italian**

```json
{
  "common": {
    "save": "Salva",
    "cancel": "Annulla",
    "delete": "Elimina",
    "loading": "Caricamento..."
  },
  "campaigns": {
    "title": "Campagne",
    "create": "Crea campagna",
    "empty": "Non ci sono ancora campagne."
  }
}
```

## 5.3 Localization Rules

1. Never hardcode user-facing strings in application components.
2. All UI text must use translation keys.
3. Translation keys must be organized by feature or domain.
4. Both supported languages must provide equivalent translation keys.
5. Missing translations must be detected during development and testing.
6. Avoid concatenating translated strings to create sentences.
7. Use pluralization support where appropriate.
8. Use locale-aware date, time, number, and currency formatting.
9. Do not assume that English and Italian have identical sentence structures.
10. Avoid using translated strings as database identifiers or business logic values.

## 5.4 Locale Preferences

The application must support:

- Automatic language selection based on the operating system when no preference exists.
- Manual language selection in application settings.
- Persistent user preference.
- Immediate language switching without restarting the application.
- Independent language selection for connected devices where appropriate.

The language preference should be stored separately from campaign data.

Suggested locale settings:

```ts
type SupportedLocale = "en" | "it";

interface UserPreferences {
  locale: SupportedLocale;
}
```

## 5.5 Date, Time, and Number Formatting

Use the JavaScript `Intl` APIs for locale-aware formatting.

Examples:

| Value | English | Italian |
|---|---|---|
| Date | Nov 23, 2026 | 23 nov 2026 |
| Decimal | 1,234.56 | 1.234,56 |
| Time | 7:30 PM | 19:30 |

Store dates and timestamps in a consistent machine-readable format. Apply localization only when displaying them.

## 5.6 User-Generated Content

Localization must not alter:

- Campaign names.
- NPC names.
- Player names.
- Notes.
- Descriptions.
- Custom item names.
- Handout text.
- Imported content.

The application language and the language of campaign content are separate concepts.

## 5.7 Localization Quality Assurance

The test suite must verify:

- Every required translation key exists in both languages.
- Language switching works without restarting.
- No untranslated keys appear in the UI.
- Longer Italian labels do not break layouts.
- Dates, numbers, and times use the correct locale.
- Player Portal and Display Mode respect their language preferences.

---

# 6. Core Domain Model

The domain model must be independent of the UI and of any specific RPG ruleset.

## 6.1 Main Entities

| Entity | Description |
|---|---|
| Campaign | A complete RPG campaign |
| Session | A single game session |
| ActiveSession | Runtime state of an ongoing session |
| Player | A person participating in the campaign |
| Character | A player-controlled character |
| NPC | A non-player character |
| Item | An object or piece of equipment |
| Location | A place in the game world |
| Map | A map with an `IMAGE` or `DRAWING` source, a grid and reveal areas |
| MapLayer | A layer within a map |
| TokenDefinition | What N identical tokens share: name, glyph or image, colour, PC flag, aura |
| TokenInstance | One numbered placement of a definition on a map (position, hidden flag) |
| Encounter | Creature definitions and instances with hit points and initiative (the Encounters beta, ADR-036) |
| Handout | Content shared with players |
| Device | A browser device with a class (`INTERACTIVE`, `DISPLAY`, `PLAYER`) assigned by the GM |
| Display | A presentation output |
| Asset | A stored file or media resource |
| Ruleset | A system-specific rules module |

## 6.2 Entity Relationships

- A Campaign contains multiple Sessions.
- A Campaign contains multiple content entities.
- A Session belongs to one Campaign.
- An ActiveSession references one Session.
- A Map may belong to a Campaign or Session.
- A Map contains multiple MapLayers.
- A Handout belongs to a Campaign or Session.
- A Player may control one or more Characters.
- A Device may be associated with a Player or a Display.
- Assets may be referenced by multiple content entities.

Content ownership and visibility must be independent concepts.

---

# 7. Database Design

Use SQLite for local persistence and Drizzle ORM for schema management and migrations.

## 7.1 Initial Tables

### Campaign and Session

- `campaigns`
- `sessions`
- `active_sessions`
- `session_notes`

### Players and Characters

- `players`
- `characters`

### Game Content

- `npcs`
- `items`
- `locations`
- `content_links`

### Maps

- `maps`
- `map_layers`
- `map_areas`
- `map_revisions`
- `token_definitions`
- `token_instances`

### Sharing

- `handouts`
- `handout_grants`

### Devices and Displays

- `devices`
- `displays`
- `display_layouts`

### Infrastructure

- `assets`
- `session_events`
- `rulesets`
- `sync_operations`

## 7.2 Database Guidelines

- Use UUIDs for entity identifiers.
- Enable foreign key constraints.
- Enable SQLite WAL mode.
- Use migrations for all schema changes.
- Use JSON fields only when structured flexibility is necessary.
- Store large files outside the database.
- Store timestamps consistently in UTC.
- Keep localization preferences outside campaign content.
- Avoid storing translated UI labels in the database.

The detailed SQL schema, indexes, enums, and constraints will be specified in `DOMAIN_MODEL.md`.

---

# 8. API Design

The local backend exposes a REST API for standard operations and Socket.IO for real-time events.

## 8.1 API Conventions

Base path:

```text
/api/v1
```

Use JSON request and response bodies.

Validate all incoming data using Zod schemas.

## 8.2 Main Endpoints

### Campaigns

```text
GET    /campaigns
POST   /campaigns
GET    /campaigns/:id
PATCH  /campaigns/:id
DELETE /campaigns/:id
```

### Sessions

```text
GET    /campaigns/:id/sessions
POST   /campaigns/:id/sessions
GET    /sessions/:id
PATCH  /sessions/:id
DELETE /sessions/:id
```

### Maps

```text
GET    /maps
POST   /maps
GET    /maps/:id
PATCH  /maps/:id
DELETE /maps/:id
```

### Content

```text
GET    /content
POST   /content
GET    /content/:id
PATCH  /content/:id
DELETE /content/:id
```

### Devices

```text
POST   /join                 # unknown device registers, receives a short ID
GET    /devices              # GM: waiting list and assigned devices
POST   /devices/:id/assign   # GM: { class: INTERACTIVE | DISPLAY | PLAYER }
DELETE /devices/:id          # GM: disconnect (the device becomes unknown again)
```

There are no pairing codes (ADR-014). See `API.md` §17 for the full contract.

### Displays

```text
GET    /displays
POST   /displays
PATCH  /displays/:id
DELETE /displays/:id
```

API responses must use stable, language-independent identifiers and error codes. The client translates error messages using its active locale.

---

# 9. Real-Time Communication

Socket.IO is used for communication between the desktop application and connected devices.

## 9.1 Main Events

```text
session.started
session.paused
session.ended

map.updated
map.token.moved
map.fog.updated

handout.shared
handout.revoked

display.updated

device.connected
device.disconnected

player.joined
player.left
```

## 9.2 Event Envelope

All events should follow a common structure:

```ts
interface EventEnvelope<T> {
  id: string;
  type: string;
  timestamp: string;
  campaignId: string;
  sessionId?: string;
  payload: T;
}
```

Events must contain domain data rather than pre-translated UI strings.

Domain events are a language-independent record for history and diagnostics. What devices receive in real time is a **per-viewer filtered snapshot with a revision**, sent after every commit when that viewer's view changed (ADR-016). In v1 `map.fog.updated` means "the reveal state of a map changed".

Clients are responsible for rendering messages in their selected language.

---

# 10. Permissions and Visibility

The GM must have complete control over what each player can access.

## 10.1 Roles and device classes

- `GM`: the desktop app, and a second console opened on the LAN with the GM key.
- `INTERACTIVE`: the shared tablet. Pan and zoom, drags the visible tokens, shows handouts.
- `DISPLAY`: a TV or projector. Read-only, no controls.
- `PLAYER`: a player's phone, bound to one character (PC) through its session.

The GM assigns the class. A device only declares the view it wants; the server compares it with its session.

## 10.2 Visibility Levels

- `PRIVATE`: visible only to the GM.
- `CAMPAIGN`: visible to authorized campaign participants.
- `SESSION`: visible during a specific session.
- `SHARED`: explicitly shared with selected players.
- `PUBLIC`: visible to all connected participants where appropriate.

## 10.3 Security Rules

- Permissions must be enforced by the backend.
- Hiding a UI element is not sufficient authorization.
- Tokens must be revocable.
- A device must be assigned a class by the GM before it can access anything; an unassigned device sees nothing.
- Player devices must never access private GM notes.
- Display devices must receive only the content assigned to them.
- Hidden content (hidden areas, hidden tokens, GM notes, drawing code, original images that have a player version, join tokens) is filtered on the server by each module's `filter(state, viewer)`, never hidden with CSS.
- For a non-GM, a hidden token, a hidden area, a wall and something that does not exist give the same answer.
- A player's character comes from the device, never from the request body; a phone can move only its own PC's token.
- Every feature with hidden data has a test that searches everything a non-GM device received for the secret.

---

# 11. Map Engine

PixiJS will be used to render interactive maps.

## 11.1 Map Features

The map engine should support:

- Image-based maps (`IMAGE` source) with an optional player version of the image.
- Drawn maps (`DRAWING` source): scenes produced by campaign-provided drawing code, rendered on the server per viewer class.
- Multiple layers.
- Grid overlays.
- Grid configuration (origin and square size).
- Token placement (definitions with numbered instances).
- Token movement.
- Reveal areas: rectangles the GM shows or hides. Free-form fog of war comes later.
- Zoom and pan.
- Layer visibility.
- Player and GM views.
- Map import and export.

## 11.2 Map Layers

Suggested initial layer types:

- Background.
- Terrain.
- Objects.
- Tokens.
- Fog of war.
- Annotations.

The engine must separate map data from map rendering.

## 11.3 Future Editor Features

Advanced map editing will be developed after the initial release.

Potential features:

- Drawing tools.
- Walls and obstacles.
- Measurement tools.
- Dungeon construction.
- Custom assets.
- Reusable map components.
- Advanced fog-of-war editing.

---

# 12. Ruleset System

InnBoard must not depend on a single RPG system.

Rulesets should be implemented as independent modules.

Example interface:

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

The initial implementation should provide a generic ruleset.

Future rulesets may add:

- Character sheets.
- Attributes and skills.
- Dice mechanics.
- Equipment rules.
- Combat systems.
- Game-specific terminology.

Ruleset modules may provide localized labels and descriptions, but must not override the application's global locale.

---

# 13. Display System

Display Mode is intended for a second monitor, television, or projector.

## 13.1 Display Widgets

The display system should use modular widgets.

Initial widgets:

- Map.
- Image.
- Handout.
- Text.
- Initiative tracker.
- Session information.
- Custom background.

## 13.2 Display Layout

The GM must be able to:

- Create layouts.
- Add and remove widgets.
- Resize and position widgets.
- Save layouts.
- Switch layouts during a session.
- Control display visibility independently from the GM workspace.

---

# 14. LAN Architecture

The desktop application hosts a local server accessible through the LAN.

## 14.1 Connection Flow

1. The GM starts the desktop application. Planning mode listens on loopback only.
2. The GM presses **Start session**. The LAN listener opens on the primary LAN address.
3. The GM console shows the address and a generic join QR code.
4. A device opens `/join` and shows a short ID. It appears in the console's waiting list.
5. The GM presses **Tablet**, **TV** or **Phone** for that ID; the device moves on to its view by itself.
6. Phones open `/player` and pick a character; QR codes on the console can enter a phone directly as a character or turn a scanning device into the tablet.
7. **End session** closes the LAN listener.

See `ARCHITECTURE.md` §9.1 and §14.2 for the full flow and ADR-014.

## 14.2 Network Requirements

- Support multiple simultaneous devices.
- Support automatic device discovery where possible.
- Provide a manual connection address as a fallback.
- Handle temporary disconnections.
- Reconnect devices when possible.
- Keep session state synchronized.
- Support revoking connected devices.

## 14.3 Security

- Devices are identified by an opaque cookie and assigned a class by the GM; tablet and per-character QR tokens are single-use or time-limited.
- Use revocable access tokens; store hashes, never plaintext.
- Validate every request, plus the `Host` and `Origin` headers.
- Restrict access to authorized resources.
- Plain HTTP is the supported LAN baseline because iPad and iPhone Safari do not trust self-signed certificates (ADR-015). HTTPS is an optional future for remote play.
- Do not expose the local server to the public internet by default.
- Join tokens and the GM key are secrets: they appear only in the GM console, never on a TV, in a log or in another view.

---

# 15. Cloud Readiness

Cloud functionality is not part of the initial MVP.

However, the architecture should avoid decisions that make future synchronization unnecessarily difficult.

## 15.1 Future Capabilities

- User accounts.
- Remote campaign access.
- Cloud backups.
- Multi-device synchronization.
- Remote player connections.
- Shared campaign management.

## 15.2 Synchronization Model

The future synchronization layer should use explicit operations.

Suggested entity:

```ts
interface SyncOperation {
  id: string;
  entityType: string;
  entityId: string;
  operation: "CREATE" | "UPDATE" | "DELETE";
  timestamp: string;
  payload: unknown;
  status: "PENDING" | "SYNCED" | "FAILED";
}
```

Conflict resolution must be designed before implementing multi-device editing.

---

# 16. Backup and Export

The application must support exporting campaigns independently of cloud services.

## 16.1 Campaign Package

Suggested format:

```text
campaign-name.campaign.package
```

The package should contain:

- Campaign metadata.
- Sessions.
- Notes.
- Characters.
- NPCs.
- Items.
- Locations.
- Maps.
- Map layers.
- Handouts.
- Assets.
- Ruleset metadata.

The package format must be versioned.

## 16.2 Backup Requirements

- Manual backup.
- Restore from backup.
- Export individual campaigns.
- Import campaigns.
- Validate imported packages.
- Warn about incompatible package versions.

---

# 17. Testing Strategy

Testing must cover the domain, infrastructure, UI, and connected-device experience.

## 17.1 Unit Tests

- Domain services.
- Business rules.
- Permission policies.
- Validation schemas.
- Localization utilities.
- Ruleset interfaces.

## 17.2 Integration Tests

- REST API.
- SQLite persistence.
- Database migrations.
- Socket.IO events.
- Device join, assignment and disconnect.
- Asset storage.
- Permission enforcement.

## 17.3 End-to-End Tests

- Create a campaign.
- Create and manage sessions.
- Add NPCs and items.
- Import a map.
- Start a session.
- Connect a player device.
- Share a handout.
- Update a display.
- End a session.

## 17.4 Localization Tests

- English and Italian translation completeness.
- Language switching.
- Locale persistence.
- Date and number formatting.
- Missing translation detection.
- UI layout under longer translated strings.

---

# 18. Non-Functional Requirements

| Requirement | Target |
|---|---|
| Application startup | Under 5 seconds on supported hardware |
| LAN communication | Target p95 under 200 ms |
| Connected devices | At least 10 in initial release |
| Offline operation | Full core functionality |
| Data persistence | Local SQLite database |
| Backup | Manual export and restore |
| Localization | English and Italian |
| Language switching | No application restart |
| Security | Server-side authorization |
| Architecture | Modular and cloud-ready |

These values are initial engineering targets and should be validated through performance testing.

---

# 19. Architecture Decision Records

The decision index and the ADR files are owned by `ARCHITECTURE.md` §28 and `docs/adr/`. This document does not keep its own numbering.

The decisions that shape this document: ADR-001 Electron, ADR-002 React and TypeScript, ADR-003 modular monolith, ADR-004 SQLite, ADR-005 Fastify, ADR-006 Socket.IO, ADR-007 PixiJS, ADR-011 local-first, ADR-012 localization with i18next and language-independent domain events, ADR-013 ruleset modules, and from the earlier engine's experience ADR-014 join waiting list, ADR-015 plain HTTP LAN, ADR-016 filtered snapshots, ADR-017 device classes, ADR-018 token definition and instances, ADR-019 table-first order, ADR-020 Safari reference and single shell.

---

**End of Technical Design Document v1.2**
