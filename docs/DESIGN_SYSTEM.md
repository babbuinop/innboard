# InnBoard — Design System
**Document:** `DESIGN_SYSTEM.md`  
**Revision:** 2026-12-02 (specification revision, not a product release; ADR-027)  
**Status:** Proposed design baseline, amended with field experience from an earlier engine  
**Product:** InnBoard  
**Platforms:** Desktop, tablet and mobile web  
**Supported UI languages:** English and Italian

> **Changes from 1.0**
>
> - Product renamed from "Chronicle" to **InnBoard**.
> - Fonts are bundled with the application; no CDN or external font service (§4.1).
> - The GM screen gains a devices panel (waiting list, assignment, QR codes, Disconnect) and the Curtain (§9.4).
> - New designs for the shared **Interactive Table** tablet view and the **Join page** (§9.8, §9.9); Player Portal and Display Mode updated (§9.6, §9.7).
> - Safari (macOS, iPadOS, iOS) is the reference browser: touch targets of at least 44 px, nothing hover-only (§10).
> - Implementation is **Tailwind CSS with shadcn/ui** (agreeing with TDD §2.1): token mapping, Tailwind theme, component table and rules are in §7.0 and §16 (ADR-021).
> - 2026-11-30, release 0.7.1: the GM console's layout is chosen from prototypes. **Planning mode** has an icon rail (§8.1); **Session mode** is the full-screen map with floating panes (§9.4.1); tokens are placed, moved and removed by dragging (§11.2).

---

# 1. Design vision

## 1.1 Product identity

InnBoard is a digital tabletop companion designed to help Game Masters prepare, organize, and run role-playing sessions.

Its interface should feel like a combination of:

- A professional creative workspace
- A digital campaign journal
- A tactical tabletop environment
- A presentation and storytelling tool

The product should evoke the atmosphere of tabletop role-playing games without relying on excessive fantasy decoration.

The interface must remain functional, clear, and efficient.

## 1.2 Design principles

### Immersive, not decorative

Use subtle fantasy-inspired details, textures, and visual elements.

Avoid excessive ornaments, elaborate borders, and decorative typography that reduce usability.

### Information density with hierarchy

The GM needs to access many resources quickly.

Use structured panels, contextual toolbars, tabs, and collapsible sections to manage information density.

### Map-first interaction

Maps are central to the live gaming experience.

Map-related interfaces must prioritize available space, clear controls, and precise interactions.

### Consistency across experiences

Desktop, Player Portal, and Display should share a common design language.

Their layouts may differ according to their purpose.

### Accessibility and readability

The application must remain readable during long sessions, in different lighting conditions, and on different display sizes.

### Functional customization

Users should be able to configure their workspace without breaking visual consistency.

---

# 2. Brand identity

## 2.1 Brand personality

InnBoard should communicate:

- Creativity
- Organization
- Discovery
- Reliability
- Imagination
- Control

The visual identity should be sophisticated but approachable.

Avoid an overly corporate appearance and avoid looking like a generic fantasy game interface.

## 2.2 Visual direction

The recommended direction is:

**Modern dark fantasy workspace.**

Characteristics:

- Deep charcoal surfaces
- Warm parchment-inspired accents
- Muted gold highlights
- Restrained emerald and blue accents
- Clean typography
- Fine borders and subtle shadows
- Minimal decorative flourishes

The visual system should work equally well for fantasy, science fiction, horror, and contemporary role-playing campaigns.

## 2.3 Lamplight (E20)

Decided 2026-12-08 and 2026-12-09, for the Lamplight skin. It replaces the direction in §2.2 when a surface gets its skin; until then the code still follows §2.2, §3.1, §3.3 and §4.1.

- **Fantasy-heavier than §2.2**, through materials and light, not ornament. Materials: parchment and leather textures, ink lines, wax-seal badges (cartoon style, pastel colours, details still open). Light: lamp glow, warm edges, candlelit highlights. No decorative corners or engraved dividers. Genre neutrality is no longer a goal.
- **Solid surfaces.** No glass effect: no translucent panels, no backdrop blur.
- **Dark first**, light designed on the same idea (§3.4). TV always dark (§3.3).
- **Hover opens panels on the console**; tap, click and keyboard focus open them on every device. Nothing is hover-only (§10).
- **Components** follow the GM's references (icon rail with dot grid, collapsible tree with underlined tabs, cards with a glowing card for what matters, a floating dock opening a rich panel, inline chips opening a second card). Mood comes from the palette, not from the references.
- Texture strength, glow strength and where the wax seal appears besides handouts are chosen per surface, on the real screens.

---

# 3. Color system

Use semantic design tokens rather than hardcoded colors.

## 3.1 Dark theme

<text color="secondary" weight="medium" size="xs">PROPOSED CORE PALETTE</text>

| Token | Hex | Usage |
|---|---|---|
| `background` | `#111318` | Application background |
| `surface-1` | `#191D24` | Main panels |
| `surface-2` | `#222833` | Secondary panels |
| `surface-3` | `#2C3441` | Elevated surfaces |
| `border` | `#343D4A` | Borders and separators |
| `text-primary` | `#F0EEE8` | Primary text |
| `text-secondary` | `#A6ACB7` | Secondary text |
| `text-muted` | `#747D8B` | Supporting text |
| `accent` | `#C6A66B` | Primary accent |
| `accent-hover` | `#D7B981` | Accent hover |
| `accent-subtle` | `#3A3022` | Accent background |
| `success` | `#65A985` | Success states |
| `warning` | `#D5A75D` | Warning states |
| `danger` | `#CF6F72` | Errors and destructive actions |
| `info` | `#76A9D4` | Informational states |

## 3.2 Color usage

Gold is the primary brand accent.

Use it for:

- Primary actions
- Selected navigation items
- Active tools
- Important highlights
- Focus indicators

Do not use gold for every interactive element.

Use semantic colors consistently:

- Green: successful operations
- Yellow: warnings and pending actions
- Red: destructive actions and errors
- Blue: information and neutral system messages

## 3.3 Light theme

Both themes ship with Lamplight (E20-US01): a device follows its system setting, the console also has a toggle kept on that device only, and the TV is always dark.

Its direction should be inspired by parchment and paper rather than pure white.

Suggested foundation:

| Token | Hex |
|---|---|
| `background` | `#EDEAE2` |
| `surface-1` | `#F8F6F0` |
| `surface-2` | `#E5E1D7` |
| `surface-3` | `#D9D4C8` |
| `border` | `#C8C1B4` |
| `text-primary` | `#282722` |
| `text-secondary` | `#66645C` |
| `accent` | `#80643A` |

Dark is the default when the system expresses no preference.

## 3.4 Lamplight palette (E20)

Decided 2026-12-09: **Midnight brass** (dark) and **Paper & brass** (light). Midnight blue is the night in dark and the ink in light; brass is the action colour in both, always with dark text on it. These values replace §3.1 and §3.3 when a surface gets its skin. Tokens marked *open* are set while designing the console.

| Token | Dark | Light | Usage |
|---|---|---|---|
| `background` | `#151B26` | `#F4ECD8` | Application background |
| inset | `#0E131B` | `#E8DCBE` | Rail, map ground, wells |
| `surface-1` | `#1E2738` | `#FBF6EA` | Main panels |
| `surface-2` | *open* | *open* | Secondary panels |
| `surface-3` | `#2B3850` | `#D6DEEA` | Elevated and selected |
| `border` (ink line) | text 20 % over background | text 32 % over background | Borders and separators |
| `text-primary` | `#EEE3B0` | `#1E2738` | Primary text |
| `text-secondary` | `#A9A58E` | `#4F5B70` | Secondary text |
| `text-muted` | *open* | *open* | Supporting text |
| `accent` (brass) | `#D4A853` | `#D4A853` | Primary actions, fill only |
| text on accent | `#151B26` | `#151B26` | Labels on brass |
| glow | `#E9B44C` | `#B8862E` | Lamp glow, active tab, selected edge |
| `success` | `#8FB47E` | `#3E7A4E` | Success states |
| `danger` | `#D9644A` | `#A8341F` | Errors and destructive actions |
| `accent-hover`, `accent-subtle`, `warning`, `info` | *open* | *open* | |

Rules:

- Brass is a fill, never text, in either theme.
- The light glow is about 2.8:1 on the background: outlines, underlines and glows only, never text.
- The rejected palettes (the night-purple dark one and the cream, mint, blue-grey and orange light one) are not used.

Components use semantic tokens only, so a theme or a design variant changes token values, never components.

---

# 4. Typography

## 4.1 Font direction

Use a highly readable sans-serif font for the application interface.

Recommended combination:

- **Inter:** primary UI font
- **Georgia:** optional editorial or narrative accent

The serif font should be used selectively for campaign titles, chapter headings, or atmospheric content.

It must not be used for dense controls or small interface labels.

Fonts are **bundled with the application** and served from the local server: no CDN, no external font service. Inter is self-hosted (variable `woff2`, Latin and Latin Extended so accented Italian and English both render). Georgia is a system font on Apple devices and is used only with a serif fallback stack. The interface must remain correct if a font fails to load.

**Lamplight (E20), decided 2026-12-09**, replaces the pair above when a surface gets its skin:

- **IM Fell English SC** for titles and headings only. It is small caps only, so titles read in capitals.
- **Alice** for all other text, controls and labels included.
- Both are OFL and bundled like Inter (Latin and Latin Extended). Each has a single weight: emphasis comes from size, colour or switching face, never a synthetic bold. Check the Italian accents and Alice at phone sizes when bundling.

## 4.2 Type scale

| Token | Size | Usage |
|---|---:|---|
| `text-xs` | 12px | Metadata, compact labels |
| `text-sm` | 14px | Secondary UI text |
| `text-base` | 16px | Standard body text |
| `text-lg` | 18px | Emphasized content |
| `text-xl` | 20px | Panel headings |
| `text-2xl` | 24px | Section headings |
| `text-3xl` | 30px | Page headings |
| `text-4xl` | 36px | Campaign titles |

Default body line height should be approximately 1.5.

Use tighter line heights for headings.

Avoid using small text for important information during live sessions.

## 4.3 Typography rules

- Use sentence case for headings and buttons.
- Avoid unnecessary uppercase labels.
- Use tabular numbers for counters, coordinates, timers, and statistics.
- Avoid excessive font-weight variation.
- Preserve readability when text is translated into Italian.

---

# 5. Spacing and layout

## 5.1 Spacing scale

Use a 4px base unit.

| Token | Value |
|---|---:|
| `space-1` | 4px |
| `space-2` | 8px |
| `space-3` | 12px |
| `space-4` | 16px |
| `space-5` | 20px |
| `space-6` | 24px |
| `space-8` | 32px |
| `space-10` | 40px |
| `space-12` | 48px |
| `space-16` | 64px |

Use consistent spacing between related elements.

Prefer spacing and alignment over decorative separators.

## 5.2 Border radius

| Token | Value | Usage |
|---|---:|---|
| `radius-sm` | 4px | Inputs and compact controls |
| `radius-md` | 8px | Buttons and cards |
| `radius-lg` | 12px | Panels and dialogs |
| `radius-xl` | 16px | Large feature surfaces |
| `radius-full` | 999px | Pills and avatars |

## 5.3 Elevation

Use subtle elevation.

- Level 0: page backgrounds
- Level 1: cards and panels
- Level 2: dropdowns and popovers
- Level 3: dialogs and floating windows

Avoid heavy shadows.

Use borders to separate adjacent surfaces where possible.

---

# 6. Iconography

Use Lucide icons as the standard icon library (`lucide-react`, which is also shadcn/ui's default). Import icons one by one so unused ones are not bundled; never load an icon font or a remote sprite.

Rules:

- Use consistent 16px, 20px, and 24px sizes.
- Prefer recognizable icons.
- Use tooltips for ambiguous controls.
- Avoid mixing multiple icon styles.
- Do not use emoji as standard interface icons.
- Icons accompanying important actions should have accessible labels.

For map tools, use recognizable and visually distinct icons.

---

# 7. Component system

The UI should be implemented using reusable components.

## 7.0 Implementation with shadcn/ui

Each component below is a shadcn/ui component copied into `packages/ui` and restyled only through the tokens of §16.

| Design system | shadcn/ui component | Notes |
|---|---|---|
| Buttons (§7.1) | `Button` | Primary is `default`; Tertiary is `outline`; plus `secondary`, `ghost`, `destructive`. Sizes `sm`, `default`, `lg`, and `touch` (at least 44 px) for `table-web` |
| Text input, textarea, search, number (§7.2) | `Input`, `Textarea` | Search is `Input` with a Lucide icon; number uses `tabular-nums` |
| Select | `Select` | On phones a native `<select>` is acceptable |
| Checkbox, radio group, toggle | `Checkbox`, `RadioGroup`, `Switch` | |
| Date picker | `Calendar` in a `Popover` | Uses the active locale |
| Cards (§7.3) | `Card` | |
| Dialogs and drawers (§7.4) | `Dialog`, `AlertDialog` (destructive confirmation), `Sheet` (side drawer) | |
| Tabs (§7.5) | `Tabs` | |
| Tables and lists (§7.6) | `Table`, `ScrollArea` | TanStack Table when sorting or filtering is needed |
| Tooltips | `Tooltip` | Not the only explanation of a control on touch views |
| Notifications (§11.5) | `Sonner` (toast) | |
| Context menus (§11.3) | `ContextMenu`, `DropdownMenu` | |
| Search and quick switch | `Command` | |
| Resizable DM Screen panels (§9.4) | `Resizable` | |
| Empty, loading and error states (§14) | `Skeleton`, `Alert`, `Badge` | |
| Map canvas, tokens, map tools (§9.5) | **not shadcn/ui** | PixiJS in `map-engine`; tool toolbars use `Toggle` and `ToggleGroup` |

## 7.1 Buttons

Variants:

- Primary
- Secondary
- Tertiary
- Ghost
- Destructive

Sizes:

- Small
- Medium
- Large

Rules:

- Primary buttons should be reserved for the main action in a context.
- Destructive actions must have clear visual differentiation.
- Icon-only buttons require accessible labels and tooltips.
- Disabled states must remain distinguishable.

## 7.2 Inputs

Standard input components:

- Text input
- Textarea
- Search input
- Number input
- Select
- Checkbox
- Radio group
- Toggle
- Date picker

All inputs must support:

- Default state
- Focus state
- Disabled state
- Error state
- Optional helper text

Validation messages should explain how to fix the problem.

## 7.3 Cards

Cards are used for:

- Campaigns
- Sessions
- NPCs
- Items
- Locations
- Handouts
- Maps

Cards should have a consistent structure:

- Optional thumbnail
- Title
- Supporting information
- Optional status
- Optional contextual actions

Avoid making every piece of content a card. Dense management views may use tables and lists instead.

## 7.4 Dialogs and drawers

Use dialogs for short, focused tasks.

Use side drawers for contextual editing that should preserve the user's position in the main workspace.

Avoid nested dialogs.

Destructive confirmation dialogs must explain the consequences of the action.

## 7.5 Tabs

Use tabs for closely related views within the same context.

Do not use tabs as a substitute for application navigation.

## 7.6 Tables and lists

Use tables for structured data and management workflows.

Use lists for browsing content and selecting resources.

Support:

- Empty states
- Loading states
- Sorting where relevant
- Search and filtering
- Selection
- Contextual actions

---

# 8. Application navigation

The desktop application should have a persistent primary navigation area.

Recommended structure:

```text
INNBOARD
|
+-- Dashboard
|
+-- Campaigns
|   +-- Campaign overview
|   +-- Sessions
|   +-- Players
|   +-- Characters
|   +-- NPCs
|   +-- Items
|   +-- Locations
|   +-- Handouts
|
+-- Map Library
|
+-- Settings
```

Campaign-specific navigation should appear when a campaign is selected.

The current campaign and session should always be visually identifiable.

Navigation should be collapsible to provide more room for the workspace.

## 8.1 GM console navigation (release 0.7.1)

Chosen by the GM on 2026-11-30 from four throwaway prototypes (release 0.7.1). It is the navigation the console has today; the tree above stays the long-term target as content management arrives (0.9).

The console has two **modes**:

- **Planning**: everything that is not live (the library, the open campaign, the studio, settings).
- **Session**: the table that is live (§9.4.1). **Start session** switches to Session mode at once.

Planning mode has a **left icon rail**, 64 px wide, always visible:

```text
+----+-----------------------------------------------------------+
| ☰  | Planning                                  [▶ Start session] |
|----+-----------------------------------------------------------|
| ✎  |                                                           |
| ▶• |                                                           |
|----|                     Page content                          |
| ▤  |              (Library, Campaign, Studio, Settings)        |
| ▢  |                                                           |
| ◫  |                                                           |
| ☺  |                                                           |
| ✉  |                                                           |
|    |                                                           |
| ⚙  |                                                           |
+----+-----------------------------------------------------------+
```

- From the top: the menu button, **Planning**, **Session** (with a live dot while a session runs; while none runs, it starts one), then **Library**, **Campaign**, and the studio's **Maps**, **Characters and tokens** and **Handouts**. **Settings**, which holds the language, sits at the bottom. The campaign and studio items appear only while a campaign is open.
- The menu button opens the labels over the content (an overlay 256 px wide). Choosing an item closes them. Nothing is hover-only, and every item is a 48 px touch target.
- The top bar of every Planning page carries **Start session**. While a session runs, it carries **Back to the session** instead.
- The **Library** page stays reachable with a campaign open: it marks that one (to move or remove it, close it first), and opening another closes it. While a session runs the library can be read and nothing in it changed.
- **Session mode** has no rail and no top bar: the menu button opens the same labels over the map (§9.4.1), and the devices and the Curtain are there.
- The studio's own pages (Maps, Characters and tokens, Handouts) are laid out as in §9.3.1.

---

# 9. Core workspace designs

## 9.1 Dashboard

Purpose: provide a quick overview of the user's campaigns and upcoming work.

Primary elements:

- Recent campaigns
- Recent sessions
- Upcoming sessions
- Quick actions
- Recently edited content

The dashboard should prioritize resuming work over presenting statistics.

## 9.2 Campaign workspace

Purpose: organize all information related to a campaign.

Layout:

- Campaign header
- Campaign navigation
- Main content area
- Optional contextual sidebar

The campaign header should show:

- Campaign title
- System or ruleset, if configured
- Campaign status
- Relevant quick actions

## 9.3 Session preparation

Purpose: prepare the next game session.

Suggested sections:

- Session overview
- Agenda
- Notes
- Maps
- NPCs
- Items
- Locations
- Handouts
- Preparation checklist

The user should be able to associate existing campaign content with a session without duplicating it.

### 9.3.1 Studio pages (release 0.7.1)

Chosen by the GM on 2026-11-30 from four throwaway prototypes (variant D, "B to browse, C to edit", release 0.7.1). The studio is the Planning side of the console (§8.1): its three pages sit inside the rail and the top bar. Each page is **browsed as a gallery** and **edited the way it is played**: a map in a full-screen editor like Session mode (§9.4.1), a handout in place, at the size the table reads it.

```text
Maps (gallery)                                    Map editor
+-------------------------------------------+    +-------------------------------------------------+
| Maps                       [New dungeon]  |    | [← All maps  Reading room | Select | Draw an   |
| The Sunken Archive                        |    |  area | Players' view]     [Map|Grid|Areas|    |
| +--------+ +--------+ +--------+ +-----+  |    |                             Tokens|Players]    |
| | ▦ map  | | ▦ map  | | ▦ map  | | +   |  |    |        (the map, full size)  | inspector |     |
| | Hall   | | Reading| | Gallery| |Upld |  |    |   rooms, tokens (S1) (S2)    |           |     |
| |Picture | |2 rooms | |Drawn   | +-----+  |    |                              +-----------+     |
| |3 rooms | |3 tokens| |calibr.!| | +   |  |    +-------------------------------------------------+
| +--------+ +--------+ +--------+ |Drawn|  |    | THE SUNKEN ARCHIVE  [▦][▦][▦][+Pic][+Drawn] ... |  strip
+-------------------------------------------+    +-------------------------------------------------+

Handouts (board)                                  Handout editor
+-------------------------------------------+    +------------+------------------------+-----------+
| Drafts       | Published    | Archived    |    | + Document | ← All handouts  size:  | Status    |
| +----------+ | +----------+ | +---------+ |    | + Picture  |  [a phone] [the TV]    | ○ Draft   |
| | (peek)   | | | (peek)   | | | (peek)  | |    | titles…    | +--------------------+ | ● Publ.   |
| | A plan   | | | A letter A | | Notice AB| |    |            | | Title              | | Who gets  |
| |Publish → | | |←Unpub Arch→| |←Unarchive| |    |            | | HEADING (in place) | | it        |
| +----------+ | +----------+ | +---------+ |    |            | +--------------------+ | Your notes|
+-------------------------------------------+    +------------+------------------------+-----------+
```

**Maps.**

- **Gallery**: one section per dungeon (its name edited in place), each map a card with its thumbnail, *Picture* or *Drawn*, its room and token counts, and a warning badge for what is still missing (*calibrate the grid*, *no rooms*, *no caption*). No calibration is recorded, so *calibrate the grid* means a picture map whose grid is on and still the one it started with. A map that is on the table, or cannot be drawn, says so too. The last cards add a map: **Upload a picture map**, **Add a drawn map**. **New dungeon** at the top.
- **Editor**: opening a card (or adding a map) turns the page into the map, full size, like Session mode. Top left, one floating bar: **← All maps**, the map's name, **Select**, **Draw an area** (picture maps only) and **Players' view**. Top right, an inspector with tabs: **Map** (name, caption, delete), **Grid** (picture maps; a dot while not calibrated), **Areas** or **Rooms**, **Tokens**, and **Players** (the players' picture) or **Display** (a drawn map's overlays and options). At the bottom, the **strip** of every map, grouped by dungeon, with *+ Picture*, *+ Drawn* and *+ Dungeon*, to jump between maps without going back. The map sits beside the bar and the inspector, never under them; the bar also shows *On the table* and fits the whole map again. **Map** also holds *Show on table*, the picture's size and its replacement. A drawn map has no *Grid* tab, so its calibration is under **Display**; *Show the grid* is with the calibration.
- **Areas**: with *Draw an area*, drag across the squares it covers. With *Select*, tap a room on the map (or in the list) to choose it, then name it, switch **Hidden at start**, or delete it. A hidden room is striped for the GM and blank in *Players' view*.
- **Tokens**: NPC tokens are placed on any map while planning, not only on the map on the table (player characters are not listed: they are placed in Session mode, §11.2). Each row is a token's coin, its name (with how many stand on this map), a **How many** number and **+1**. Drag the coin onto a square to place its next numbered copy, or **+1** for the first free square (the first with nothing on it, in reading order). **How many** (1 to 20; the button then reads **+4**) makes that many numbered copies on consecutive squares in reading order from the dropped or first free square, all or none (the route's `count`): a run that would leave the grid places nothing and says why. On the map, drag a copy to move it; drop it off the map to take it off (§11.2). *On this map* lists each copy (S1, S2…: the token's letter and the copy's number) with **Visible** / **Hidden** and a remove button. Player character tokens already on the map are drawn and can be moved, never taken off here. While a typed grid is not applied, nothing can be placed or moved: its squares are not the saved ones. A hidden copy keeps its dashed, faint look in Session mode too. **New copies start hidden** is on by default, so a prepared encounter stays off the table screens until the GM shows it. Hidden copies are dashed and faint for the GM and absent in *Players' view*.

**Characters and tokens.**

- **Player characters** as cards (the initial in the portrait's place until 0.8, the name, *Phone XXXX* or *No phone yet*, the number of handouts), and **Tokens** as large coins with their name and how many copies are on maps. A last card adds one of each.
- A card opens its editor in a side sheet from the right: a character's name, its phone (**Free it**), its QR (shown only while a session runs, greyed in Planning, as today), its handouts and delete; a token's name, letter, colour and delete (which says how many copies go with it).
- An add card opens the sheet on an empty form, and nothing is made until **Add**: a placeholder character would reach the phones' pickers. The sheet then stays on what was made. Names, letters and colours are saved with **Save**; closing the sheet drops what was not saved. A refusal is said inside the sheet. A player character's token has no coin: it goes with its character.

**Handouts.**

- **Board**: three columns, **Drafts** ("only you see them"), **Published** ("reach the characters they are granted to") and **Archived** ("off every phone, kept for later"). Each card shows a peek of the handout itself, its title and the initials of the characters it is granted to, with one-tap moves: **Publish →**, **← Unpublish**, **Archive →**, **← Unarchive**. **New document** and **New picture** at the top. There is no direct unpublish (ADR-028): **← Unpublish** is *archive* then *unarchive*, so the handout also leaves any screen showing it, keeps its grants, and, if the second step is refused, stays archived. While a screen shows a handout, the board also lists the screens, with **Back to the map**. Session mode's **Handouts** pane stays one list, with its form editor.
- **Editor**: opening a card (or creating one) turns the page into the handout itself, edited **in place**: the title, heading, subtitle, sections, quote and caption are typed where they appear, with a dashed underline on focus, at the size of **a phone** or **the TV** (the handout components' `reading` and `screen` scales); **+ Section** adds one. A picture handout shows its picture, tapped to replace. On the left, the **titles** of every handout with *+ Document* and *+ Picture*, to jump between them; **← All handouts** goes back to the board. On the right: **Status** (Draft, Published, Archived), **Who gets it** (a 48 px row per character; a warning while the handout is not published), and **Your notes**, marked *only you* (the GM notes, never sent to a table device). Under them: **Show on…** for a published handout, the screens while one shows something, and **Delete**.
- **Saving**: nothing is sent while typing, so a published handout never reaches the phones half written. **Save** (or Enter in a one-line text) sends what was typed; a new document is made only by **Create**, and has no status or grants before. A change of status and **Show on…** save the unsaved text first, and do nothing if that is refused. Going to another handout or back to the board with unsaved text asks first (the rail does not). **Status** offers the board's moves, so *Archived* has no direct way to *Published*.
- Every text field wraps: a long heading continues on the next line instead of being cut.

## 9.4 DM Screen

The DM Screen is the primary live-session workspace.

It must prioritize fast access and minimal distraction.

Suggested layout:

```text
+-----------------------------------------------------------+
| Campaign / Session                  Devices   Session     |
+-------------+-----------------------------+---------------+
|             |                             |               |
| Quick       |                             | Notes         |
| References  |        Main Workspace       |               |
|             |                             | NPCs          |
| Initiative  |        Map / Content        |               |
|             |                             | Handouts      |
| Shortcuts   |                             |               |
+-------------+-----------------------------+---------------+
|                    Session Controls                       |
+-----------------------------------------------------------+
```

Configurable panels:

- Notes
- Initiative tracker
- NPC quick reference
- Player list
- Map overview
- Encounter information
- Rules references
- Timers

Requirements:

- Panels can be resized and rearranged.
- Panel visibility can be toggled.
- Layouts can be saved.
- Important actions should be reachable without navigating away.
- The main workspace should be able to occupy most of the available screen.
- Session controls must remain accessible.

The DM Screen must support a distraction-free full-screen mode.

### 9.4.1 Session mode (release 0.7.1)

Chosen by the GM on 2026-11-30 from the prototypes (see §8.1). It is the first shape of the layout above: the map is the whole window, and the panels float over it.

```text
+-----------------------------------------------------------------+
| [☰]                                  ● 192.168.1.50  [TV] Cover End |
|  +-------------+                                  +-----------+ |
|  | ⠿ Table   ✕ |                                  | ⠿ Handouts✕| |
|  | maps…       |        MAP ON THE TABLE          | …         | |
|  +------------◢+        (full window)             +----------◢+ |
|  +-------------+                                                |
|  | ⠿ Tokens  ✕ |                                                |
|  +------------◢+                                                |
| [Table][Tokens and PCs][Handouts][Devices 1]                    |
+-----------------------------------------------------------------+
```

- **The map fills the window.** The GM sees hidden rooms striped, and the TV and the players never see them.
- **Rooms are revealed and hidden by clicking them on the map.** There is no separate list of switches. A click or tap that moves more than 10 px is a drag, which moves the map; a token on a room is picked up instead. Where two areas overlap, the smaller one answers, so that one inside another can still be reached. From the keyboard, a cursor on the map does the same (§11.2).
- A drawn map's **overlays and display options** are not in Session mode: they stay on the Maps page, reached through the menu.
- **Show on table** (release 0.8): a badge at the top, beside the menu button, names the map on the table, with the toggle that puts the map being edited on the table or takes it off. The map being edited is console-only state; the table follows only this toggle (and **Clear the table**).
- **Session controls** float at the top right: the table's address, **Open TV window** (ADR-033), **Cover** (the Curtain), and **End session**.
- **The menu button** (top left) opens the §8.1 rail as an overlay, to reach Planning, Library or Settings without ending the session.
- **Floating panes**: **Table**, **Tokens and PCs**, **Handouts** and **Devices**.
  - **Table** holds every dungeon's maps (one tap opens a map for editing in the window, without showing it), **Player view**, **Grid** and **Clear the table**. **Player view** and **Grid** change this console only: Player view shows the players' picture with what is hidden covered and no hidden token (for a drawn map, the table's own drawing).
  - **Tokens and PCs** lists the player characters and the tokens, each *on map* or *off map*, with a coin to take it by and **Show** / **Hide** for each one on the map (§11.2).
  - The **dock** at the bottom left shows or hides each pane. Any number of panes can be open at once, and the dock is always above them.
  - A pane is **moved** by its title bar and **resized** by a grip in its bottom-right corner (a 44 px target). The pane touched last comes to the front.
  - A pane never covers the dock, and one that would end up off screen (a smaller window) is pulled back. Panes live between the session controls (80 px from the top) and the dock (88 px from the bottom), wholly on screen, at least 280 by 160 px.
  - On the first visit **Table** and **Tokens and PCs** are open on the left, Table in front.
- **The pane layout is remembered between evenings**: which panes are open, which is in front, and each one's position and size. It belongs to the GM's installation, not to the campaign, so it is **not** in the campaign folder, in the database or in `localStorage` (the console's CSP is unchanged, ADR-025).
  - **Where**: `pane-layout.json` in Electron's `userData` folder, written by the main process through two preload calls, `innBoard.paneLayout.load()` and `.save(text)`, which carry the text and nothing else (the sender is checked like every other call). It is written whole (a temporary file, then a rename) and is at most 16 KB. In a plain browser there is no bridge and nothing is kept.
  - **What**: `{ "version": 1, "layout": { open, order, rects } }`, in screen pixels. The page validates it on reading; anything missing, repeated, not a number or from another version is **not an error**: the default layout is used. A kept layout is not changed to fit the window: the panes are pulled back on screen as they are shown, so a layout from a bigger window is whole again on a bigger one.
  - **When**: read once as the console opens, saved 250 ms after the GM stops moving a pane, and at once when the console closes. What the GM does before the old layout is read wins over it. A write that fails is ignored.
- **Tokens** are placed, moved and taken off by dragging (§11.2).

### Devices panel

The dock's **Devices** pane holds:

- A **Waiting for you** list: each unassigned device with its short ID and a hint ("Mac · Safari"), and three buttons: **Tablet**, **TV**, **Phone**. The ID is what identifies the device; the hint can be wrong.
- The connected devices by class, with **Disconnect**, and for phones the character they hold with a **Free** action.
- **QR codes**, drawn on this console only: generic join, single-use tablet (5 minutes, with a *New tablet QR* button), one per character, and another GM screen. The panel says which codes are secrets.
- A summary line such as "GM 1 · tablet 1 · TV 1 · phones 4".

### Curtain

Because a TV in screen-mirroring mode shows everything on the host computer, the console has a **Curtain**: `Esc` twice, or the *Cover the screen* button, covers it at once with a dark screen. Clicking the curtain removes it. The recommended setup is an extended display, with `/display` full-screen on the TV and the console on the computer.

The console can also be opened on the GM's own tablet; every control must be usable by touch (44 px).

## 9.5 Map Editor

The Map Editor is a spatial workspace.

Recommended layout:

```text
+-----------------------------------------------------------+
| File   Edit   Map   View                  Save / Export   |
+----------+-----------------------------------+------------+
|          |                                   |            |
| Tools    |                                   | Properties |
|          |                                   |            |
| Layers   |           Map Canvas              | Selection  |
|          |                                   |            |
| Assets   |                                   | Settings   |
|          |                                   |            |
+----------+-----------------------------------+------------+
| Coordinates / Zoom / Grid / Selection Status              |
+-----------------------------------------------------------+
```

Primary components:

- Tool palette
- Layer panel
- Map canvas
- Properties panel
- Asset browser
- Contextual toolbar
- Status bar

The canvas must receive the largest possible portion of the available space.

Map-specific rules:

- The map canvas should have a neutral background.
- Grid visibility and opacity must be configurable.
- Selected objects must be clearly distinguishable.
- Active tools must have a clear selected state.
- Zoom and pan controls must be accessible.
- Editing actions should provide undo and redo where appropriate.

The editor must support keyboard shortcuts, but shortcuts should never be the only way to access an action.

## 9.6 Player Portal

The Player Portal is the view of a player's **phone**. The shared tablet in the middle of the table has its own view (§9.8).

On first open the player picks a character from a list; a character already held by another phone is shown as *taken*. After that the phone shows the shared map, moves only that character's token, and receives handouts.

Visual direction:

- Simplified navigation
- Larger touch targets
- Minimal administrative controls
- Clear presentation of shared campaign content

Primary sections:

- Campaign overview
- Character
- Shared map
- Handouts
- Party information

Players should see only the information authorized for them.

Avoid exposing the complexity of the GM interface.

### 9.6.1 Phone layout (release 0.7.1)

Chosen by the GM on 2026-11-30 from three throwaway prototypes (variant B, release 0.7.1). It is designed for 375 x 667 (iPhone SE, 2nd generation) in portrait.

```text
+-----------------------------------+
| (A) Ada                       ⋯   |  header: who you are
| [ Character (1) ][     Map      ] |  segmented control
|-----------------------------------|
| New handout: The keeper's seal    |  banner, only while one
|               [Later]  [ Read ]   |  is being announced     
|-----------------------------------|
|  +------+                         |
|  |  A   |  Ada                    |  Character tab
|  |      |                         |
|  +------+                         |
|  HANDOUTS                         |
|  +-----------+  +-----------+     |
|  | preview   |  | preview   |     |  tiles, two columns
|  | New       |  |           |     |
|  | Title     |  | Title     |     |
|  +-----------+  +-----------+     |
+-----------------------------------+
```

- **The header** is always on top: the character's portrait (round) and name. Tapping it opens a bottom sheet with **Change character…** and **Cancel**. Changing character always asks first: "Stop playing Ada?", saying the character stays on the map and keeps its handouts, with **Change character** and **Keep playing Ada**.
- **The tabs** sit under the header as a segmented control: **Character** first and selected when the phone opens, **Map** second. Each half is a 44 px target. The Character tab shows the number of unread handouts.
- **The Character tab**: the portrait (a 3:4 frame), the name, and that character's handouts as tiles in two columns. A picture shows the picture itself, and a document shows its heading. An unread tile carries a **New** badge. Tapping a tile opens the handout full screen with a large **Close** at the bottom (as in 0.5).
- **A new handout does not open by itself.** A banner under the tabs names it, with **Read** and **Later**, on either tab. **Later**, or reading it from its tile, removes the banner. The tile keeps the **New** badge until it is read. With several, the banner names the newest and says how many: **Read** opens the newest and **Later** puts them all off, and either removes the banner; reading an older one from its tile only lowers the number.
- **The Map tab**: the map fills the space under the header. The GM's caption is a small label at the top left. **Find me** (centres and zooms on the phone's own token) and **Whole map** are stacked at the bottom right, and nothing else is placed there. One finger pans, two fingers pinch, and the phone's own token is dragged (ringed in the accent colour).
- **No map on the table**: the Map tab says "Nothing on the table yet" and that the map appears when the GM puts one out.
- **The connection drops**: a "Reconnecting…" bar across the top, over everything.
- **The picker** (no character yet) keeps its content: a list of characters with their portraits, a taken one disabled and marked as taken by another phone.
- **Until the portrait exists** (release 0.8: set in the studio; editing it from the phone comes later), every portrait slot shows the character's initial on a neutral frame. There are no statistics or HP until the Encounter module (the Encounters beta, ADR-036).

## 9.7 Display Mode

Display Mode is designed for a second screen or television.

Its purpose is to present content to the entire group.

Supported content:

- Maps
- Images
- Handouts
- NPC portraits
- Location descriptions
- Session information
- Custom presentation layouts

Design rules:

- Use large text.
- Minimize navigation.
- Remove unnecessary editing controls.
- Maintain strong contrast.
- Avoid dense information layouts.
- Support full-screen presentation.
- Ensure content is readable from a distance.

The display should prioritize content over application chrome.

A display has **no controls and receives no secrets**: it shows only what the GM selected, already filtered on the server. A TV that has not been assigned yet shows only the generic join QR code and its short ID, never a secret code. It is assigned from the GM's waiting list, because a TV browser cannot scan a QR code.

### 9.7.1 TV layout (release 0.7.1)

Chosen by the GM on 2026-11-30 from three throwaway prototypes (variant B, "Stage", release 0.7.1). It is designed for a 1920 x 1080 screen seen from the sofa: the TV is a window on the GM's Mac, mirrored (ADR-033).

```text
+--------------------------------------------------------------+
|                    The reading room                          |  banner (the caption)
|   +---------------------------+                              |
|   |  (A)        (S1)          |                              |
|   |  Ada                      +----+                         |  the whole map, fitted;
|   |       (B)       (S2)      |    |                         |  PC names under tokens
|   |       Bram                +----+                         |
|   +---------------------------+                              |
+--------------------------------------------------------------+

idle (no map on the table)
+--------------------------------------------------------------+
|        +--------+                                            |
|        |   QR   |        Waiting for a phone                 |  generic join QR only;
|        +--------+        (C) Cora                            |  names, never a code
|       Scan to join                                           |
|    http://192.168.1.50:47821                                 |
+--------------------------------------------------------------+
```

- **No controls, ever.** The whole map is always fitted to the screen; nobody pans or zooms a TV.
- **The caption narrates.** When the GM puts a map out (or another one), its caption appears as a large title card in the middle over the dimmed map for about three seconds, then settles into a thin banner across the top. A map without a caption has neither. A map put out behind a shown handout is announced once the handout is gone.
- **Names under the PCs' tokens**, always, outlined so they read on any floor; a name is kept inside the map, so it is not cut: on the last row, with no room underneath, it goes above its token, and at a side it moves inwards. Other tokens show their glyph only; an option to show an important NPC's name on the TV, set on its token definition from the console, comes in release 0.8 (it is a new field, so a migration, which a patch may not carry: ADR-027).
- **Changes are visible from across the room**: a moved token glides to its new square, and a revealed room fades in.
- **A shown handout** is a card over the blurred, dimmed map (or over the idle screen), so the room stays in view behind it. Its type sizes are the handout components' `screen` size, unchanged; a picture fits the card. Only the GM's **Back to the map** removes it.
- **Idle** (no map on the table): an ambient screen with the large **generic** join QR, "Scan to join" and the table's address. Beside it, the names of the characters **no phone holds yet**, each removed as soon as a phone takes it; when every character is held, only the QR stays. A phone scans the generic code and chooses its character in the picker. A character QR code is a join token and never appears on a TV (API §17.7).
- **An unassigned TV** still shows only the join page (§9.9): its short ID and the generic QR, nothing of the campaign.
- **The connection drops**: a "Reconnecting…" pill at the top centre.
- **The session ends**: a closing card, "Until next time", and the window stays open until the GM closes it (ADR-033).

## 9.8 Interactive Table

The Interactive Table is the view of the shared tablet in the middle of the table.

- Full-screen map with pan and zoom by touch.
- Drag the **PCs'** tokens (from release 0.7.1, ADR-034; any visible token before); hidden tokens and hidden areas are never sent to the device.
- Handouts appear over the map and the table can close them (from release 0.7.1, ADR-034).
- No administrative controls: assignment and disconnection belong to the GM.
- Safari on iPad is the reference; no feature depends on hover.

### 9.8.1 Tablet layout (release 0.7.1)

Chosen by the GM on 2026-11-30 from three throwaway prototypes (variant B, "Stage you can touch", release 0.7.1). It is the TV's Stage (§9.7.1) with hands on it, designed for an iPad in landscape (1180 x 820 points; reference device: iPad 8th generation) lying **flat in the middle of the table**. Everything reads one way up, like the TV: the GM did not want text facing both sides.

```text
+--------------------------------------------------------+
|                  The reading room                      |  banner (the caption)
|   +-----------------------+                            |
|   |  (A)        (S1)      |                            |  pan, pinch; PCs drag
|   |  Ada                  +---+                        |
|   |       (B)      (S2)   |   |                        |
|   |       Bram            +---+                        |
|   +-----------------------+                            |
|            [ Bram moved   Undo ]       [ ⛶ Whole map ] |  undo, 6 s after a move here
+--------------------------------------------------------+

a shown handout
+--------------------------------------------------------+
|     +--------------------------------------+           |
|     |  A torn plan                         |           |  card over the blurred,
|     |  (picture or document)               |           |  dimmed map
|     +--------------------------------------+           |
|                                 [ Back to the map ]    |
+--------------------------------------------------------+
```

- **The caption narrates, as on the TV.** A new map is announced by a title card over the dimmed map for about three seconds, which settles into a thin banner across the top. A map without a caption has neither.
- **Names under the PCs' tokens**, outlined so they read on any floor; other tokens show their glyph only.
- **Touch**: one finger pans, two fingers pinch, and **only the PCs' tokens drag** (ADR-034); a monster or NPC does not move under a finger. The square a dragged token will land on is highlighted, and a token moved from elsewhere glides to its new square. A revealed room fades in. Letting the table move NPCs too is a console option for a later release (a persisted setting is a migration, ADR-027).
- **Undo**: after a move made on the tablet, a pill at the bottom says who moved, with **Undo**, for six seconds; it puts the token back on its previous square, and is offered only while the token is still where it was dropped.
- **Whole map** (56 px, with its icon) at the bottom right: the only control on the map.
- **A shown handout** is a card over the blurred, dimmed map, at the handout components' `screen` size, with a document scrolling inside the card. **Back to the map** at the bottom right lets the table close it (ADR-034); the GM's console sees it close.
- **Idle** (no map on the table): the TV's idle screen (§9.7.1), the large **generic** join QR, "Scan to join", the table's address and the names of the characters no phone holds yet. The tablet is within reach, so a late phone scans it there.
- **The connection drops**: a "Reconnecting…" pill at the top centre.
- **The session ends**: the closing card, "Until next time".

## 9.9 Join Page

The Join page (`/join`) is what an unassigned device shows.

- A large short **ID** and the sentence "Waiting for the GM" in the device's language.
- Nothing else about the campaign: an unassigned device sees no campaign content.
- When the GM assigns the device, the page moves to its view by itself.
- A phone can also choose "I am a player: choose my character" to enter the Player Portal directly.
- Error states: an expired or already used QR code says so in plain words and asks for a new one; a character link that is no longer valid says that.

---

# 10. Responsive behavior

The desktop application is optimized for desktop screens.

The browser clients must support different device sizes.

## 10.1 Breakpoints

| Breakpoint | Width | Intended layout |
|---|---:|---|
| Small | 0–639px | Mobile |
| Medium | 640–1023px | Tablet |
| Large | 1024–1439px | Small desktop |
| Extra large | 1440px+ | Full desktop workspace |

These are initial design breakpoints, not rigid constraints.

## 10.2 Mobile

- Single-column layouts
- Bottom or compact navigation
- Touch-friendly controls: targets of at least 44 px, and nothing that requires hover
- Reduced information density
- Collapsible secondary sections

## 10.3 Tablet

- Two-column layouts where useful
- Persistent navigation when space allows
- Touch-friendly map controls
- Optional collapsible panels

## 10.4 Desktop

- Multi-panel layouts
- Keyboard shortcuts
- Resizable panels
- Contextual toolbars
- High-density information views

---

# 11. Interaction patterns

## 11.1 Hover and selection

Hover should provide contextual information.

Selection must remain visually distinct from hover.

Important states must also be accessible without a mouse.

## 11.2 Drag and drop

Use drag and drop for:

- Reordering panels
- Organizing map layers
- Placing tokens
- Associating content with sessions
- Managing assets

Provide alternative controls when drag and drop is unavailable or inaccessible.

**Tokens on the GM console (release 0.7.1, §9.4.1):**

- **Place**: drag a token from the *Tokens and PCs* pane onto a square of the map. A token's coin places its next numbered copy, one at a time; a player character stands on a map once, so its coin places it and then moves it. A new token is hidden from the table while the pane's **Hidden from the table** is on (off until the GM turns it on).
- **Move**: drag it on the map (or its coin in the pane onto a square). It lands on the square under the pointer.
- **Take off**: drag it from the map and drop it anywhere that is not the map (a pane, the dock, the margin around the grid). There is no separate remove button. A coin dragged out of the pane and let go off the map does nothing: that is a drag given up.
- **The pane** lists the player characters, then the tokens, each *on map* or *off map* for the map on the table; under a token, its copies on that map. Each one on the map has **Show** / **Hide**.
- Dragging uses pointer events (mouse, pen and touch alike), so it works on Safari on iPad. The square under the pointer is highlighted and the token's coin travels with the pointer; a token lifted from the map stays faint in its old square until it is dropped. A press that moves no more than 10 px is not a drag, and `Esc` gives a drag up.
- **From the keyboard** (settled in release 0.7.1): the map takes the keyboard (`Tab`) and shows a **cursor** square.
  - Arrows move the cursor. The first key only shows it.
  - `Enter` or `Space` picks up the token on the square, or drops the one in hand; on a square with no token, with nothing in hand, it **reveals or hides the room** there. As with a click, a token on a room is picked up instead.
  - `Delete` or `Backspace` takes off the token in hand or under the cursor.
  - `Esc` lets go (a second `Esc` still covers the screen).
  - `Enter` or `Space` on a coin in the pane takes that token in hand and moves the keyboard to the map, on its square or in the middle of the map.
  - A line of text, announced to screen readers, says the column, the row and what is there, with the keys. It stays out of the half of the map the cursor is in.
  - A pointer on the map or a drag from the pane, and the keyboard leaving the map, put the cursor away.

**Tokens in the studio's map editor (release 0.7.1, §9.3.1):** the same gestures on any map of the open campaign, for NPC tokens only: drag from the *Tokens* tab to place (the next numbered copy, hidden by default), drag on the map to move, drop off the map to take off. **+1** places a copy on the first free square without dragging. Several copies at once: each token has a **How many** number (1 to 20) next to its **+1**, used by the drag and the button alike; the copies go on consecutive squares in reading order, all or none (the route's `count`, API.md, tokens). The keyboard works as on the GM console, except that `Enter` on a room chooses it, as a click does.

## 11.3 Context menus

Context menus may provide secondary actions for maps, tokens, NPCs, and content entries.

Essential actions must remain available through visible controls or keyboard navigation.

## 11.4 Undo and redo

Undo and redo should be supported in complex editing workflows, especially the Map Editor.

The interface must make it clear which actions can be undone.

## 11.5 Notifications

Use non-blocking notifications for routine events.

Examples:

- Changes saved
- Handout published
- Device connected
- Asset uploaded

Use persistent or blocking feedback only when user intervention is required.

---

# 12. Accessibility

InnBoard should aim for WCAG 2.2 AA where applicable.

Requirements:

- Sufficient text contrast
- Visible keyboard focus
- Keyboard-accessible navigation
- Semantic HTML
- Accessible form labels
- Descriptive error messages
- Screen-reader support
- Reduced motion support
- No reliance on color alone to convey status

Interactive controls should have a minimum target size of 44 × 44 CSS pixels on touch interfaces where practical.

Map interactions should have alternative controls for actions that would otherwise require precise pointer movement.

---

# 13. Motion and transitions

Motion should communicate state changes and spatial relationships.

Recommended durations:

| Interaction | Duration |
|---|---:|
| Hover | 100–150ms |
| Button feedback | 100–150ms |
| Tooltip | 150–200ms |
| Drawer | 200–250ms |
| Dialog | 150–200ms |
| Panel resize | Immediate or minimal |
| TV: banner and handout card coming in | 500–600ms |
| TV: dimming the map | 700ms |
| TV: a token gliding to its square | 700ms |
| TV: a revealed room fading in | 900ms |
| TV: title card, from arriving to settled | 3s |

Avoid excessive animation.

Respect operating-system reduced-motion preferences.

Map animations should never interfere with precise interaction or live-session responsiveness.

---

# 14. Empty, loading, and error states

Every major feature must define:

### Empty state

Explain what the user can do next.

Example: no campaigns yet, with a clear create-campaign action.

### Loading state

Use skeletons or localized loading indicators where appropriate.

Avoid unnecessary full-screen loading overlays.

### Error state

Explain:

- What failed
- Whether data was saved
- What the user can do next

### Offline state

Because InnBoard is local-first, distinguish between:

- No internet connection
- Local backend unavailable
- LAN device disconnected
- Asset unavailable

These conditions must not be presented as the same error.

---

# 15. Customization

InnBoard should allow users to personalize their workspace.

Initial customization capabilities:

- Collapsible navigation
- Resizable DM Screen panels
- Saved DM Screen layouts
- Configurable map toolbars
- Display layouts
- Theme preference
- UI language preference

Customization should not compromise accessibility or consistency.

Workspace preferences should be stored separately from campaign content.

---

# 16. Design tokens and implementation: Tailwind CSS and shadcn/ui

The interface is built with **Tailwind CSS** and **shadcn/ui** (TDD §2.1, ADR-021). shadcn/ui is not a dependency: its CLI copies components into `packages/ui`, where they become InnBoard code, built on Radix UI primitives (accessible dialogs, menus, selects, tabs) and styled with Tailwind utilities that read semantic CSS variables.

## 16.1 Layers

1. **Tokens**: CSS variables in `tokens.css`. The single source of truth for colour, radius and shadow.
2. **Theme**: Tailwind maps the variables to utilities (`bg-background`, `text-foreground`, `border-border`, `rounded-md`).
3. **Components**: shadcn/ui components in `packages/ui` that use only those utilities.
4. **Features**: compose components. They never contain a colour value.

## 16.2 Structure

```text
packages/ui/
├── components.json          # shadcn/ui CLI configuration
├── src/
│   ├── components/          # shadcn/ui components, copied in and owned (button.tsx, dialog.tsx, …)
│   ├── lib/utils.ts         # cn() = clsx + tailwind-merge
│   ├── styles/
│   │   ├── tokens.css       # CSS variables: dark theme on :root, light on [data-theme="light"]
│   │   └── theme.css        # Tailwind theme mapping (@theme)
│   └── index.ts
└── package.json
```

Apps (`desktop`, `table-web`) import `@innboard/ui/styles` once and add `packages/ui` to Tailwind's content sources.

## 16.3 Token mapping

shadcn/ui expects its own variable names. The design tokens of §3 map as follows:

| Design token (§3) | CSS variable | Tailwind utility |
|---|---|---|
| `background` | `--background` | `bg-background` |
| `text-primary` | `--foreground` | `text-foreground` |
| `surface-1` (panels) | `--card`, `--card-foreground` | `bg-card` |
| `surface-2` (secondary) | `--secondary`, `--muted` | `bg-secondary`, `bg-muted` |
| `surface-3` (elevated) | `--popover`, `--popover-foreground` | `bg-popover` |
| `border` | `--border`, `--input` | `border-border`, `border-input` |
| `text-secondary` | `--foreground-secondary` | `text-foreground-secondary` |
| `text-muted` | `--muted-foreground` | `text-muted-foreground` |
| `accent` (gold) | `--primary` | `bg-primary` |
| `accent-hover` | `--primary-hover` | `hover:bg-primary-hover` |
| text on gold | `--primary-foreground` | `text-primary-foreground` |
| `accent-subtle` | `--accent`, `--accent-foreground` | `bg-accent` |
| focus indicator (gold) | `--ring` | `ring-ring` |
| `danger` | `--destructive`, `--destructive-foreground` | `bg-destructive` |
| `success`, `warning`, `info` | `--success`, `--warning`, `--info` (+ `-foreground`) | `bg-success`, … |

**Watch the name clash:** the design system's *accent* (gold) is shadcn's **`primary`**. shadcn's `accent` is the subtle highlight for hovered and selected menu items, which is the design system's `accent-subtle`.

## 16.4 Tokens

> **QR codes** use two extra tokens, `--qr-background` (`#ffffff`) and `--qr-foreground` (`#000000`), that are **not** switched by the theme. A QR code must stay dark on light, with a four-module quiet zone, in every theme or scanners fail.

The values below repeat §3. §3 is the design decision; `tokens.css` is its only implementation, and if the two ever differ, `tokens.css` is corrected to match §3.

Dark is the default and lives on `:root`; the light (parchment) theme is a future `[data-theme="light"]` block. Components never branch on the theme (no `dark:` variants): switching themes only changes variables.

```css
:root {
  --background: #111318;
  --foreground: #f0eee8;
  --foreground-secondary: #a6acb7;
  --muted-foreground: #747d8b;

  --card: #191d24;
  --card-foreground: #f0eee8;
  --secondary: #222833;
  --secondary-foreground: #f0eee8;
  --muted: #222833;
  --popover: #2c3441;
  --popover-foreground: #f0eee8;

  --border: #343d4a;
  --input: #343d4a;

  --primary: #c6a66b;
  --primary-hover: #d7b981;
  --primary-foreground: #111318;
  --accent: #3a3022;
  --accent-foreground: #f0eee8;
  --ring: #c6a66b;

  --destructive: #cf6f72;
  --destructive-foreground: #111318;
  --success: #65a985;
  --warning: #d5a75d;
  --info: #76a9d4;

  --radius: 8px;
}

[data-theme="light"] {
  --background: #edeae2;
  --foreground: #282722;
  --foreground-secondary: #66645c;
  --card: #f8f6f0;
  --secondary: #e5e1d7;
  --popover: #d9d4c8;
  --border: #c8c1b4;
  --primary: #80643a;
  /* The remaining light values are defined when the light theme is scheduled. */
}
```

The contrast of `primary-foreground` on `primary`, and of every text token on its surface, is validated in the accessibility phase (§12, §18).

## 16.5 Tailwind theme

```css
@import "tailwindcss";

@theme inline {
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-foreground-secondary: var(--foreground-secondary);
  --color-muted-foreground: var(--muted-foreground);
  --color-card: var(--card);
  --color-secondary: var(--secondary);
  --color-muted: var(--muted);
  --color-popover: var(--popover);
  --color-border: var(--border);
  --color-input: var(--input);
  --color-primary: var(--primary);
  --color-primary-hover: var(--primary-hover);
  --color-primary-foreground: var(--primary-foreground);
  --color-accent: var(--accent);
  --color-ring: var(--ring);
  --color-destructive: var(--destructive);
  --color-success: var(--success);
  --color-warning: var(--warning);
  --color-info: var(--info);

  --radius-sm: 4px;
  --radius-md: 8px;
  --radius-lg: 12px;
  --radius-xl: 16px;

  --font-sans: "Inter", system-ui, -apple-system, sans-serif;
  --font-serif: Georgia, "Times New Roman", serif;
}
```

- **Type scale and spacing need no override.** Tailwind's defaults already equal the tokens: `text-xs` is 12 px up to `text-4xl` at 36 px (§4.2), and its spacing unit is 4 px, so `space-N` in §5.1 is Tailwind's `N` (`p-4` is 16 px, `gap-8` is 32 px).
- **Radius** follows §5.2 (`rounded-sm` 4 px for inputs, `rounded-md` 8 px for buttons and cards, `rounded-lg` 12 px for panels and dialogs, `rounded-full` for pills).
- **Elevation** (§5.3): the shadow utilities `shadow-sm`, `shadow-md` and `shadow-lg` are redefined to the three subtle levels (cards and panels, dropdowns and popovers, dialogs).
- Use `tabular-nums` for counters, coordinates and timers (§4.3).
- **Tailwind 4 needs Safari 16.4 or later.** The foundation phase confirms that the table's real iPad and iPhone meet it; if not, Tailwind 3.4 is used with the same variable names.

## 16.6 Rules

1. **No raw colours or arbitrary values in class names** (`bg-[#c6a66b]`, `text-[13px]`). Use the semantic utilities. A lint rule or test enforces it.
2. Components consume semantic utilities only, and never use `dark:` variants.
3. Variants are declared with `class-variance-authority`; class names are merged with `cn()`.
4. shadcn/ui components are **owned code**. Where a shadcn default conflicts with this document, the design tokens win. Upgrades are manual (`shadcn diff`); local changes are noted in the file header.
5. The map engine reads token values from CSS at runtime (`getComputedStyle`), so PixiJS never keeps a second copy of the palette.
6. **Offline**: Tailwind is compiled at build time; icons come from `lucide-react`, imported one by one; fonts are bundled (§4.1). No CDN script, stylesheet or font.
7. **Touch and Safari**: `table-web` uses a `touch` size of at least 44 px on every control. Radix tooltips open on hover or focus only, so a touch view never relies on one to explain a control: icon-only controls have an `aria-label` and, where the meaning is not obvious, visible text. On phones a native `<select>` is acceptable. Nothing may need hover.
8. **Localization**: shadcn/ui components contain English strings (for example the screen-reader "Close" in dialogs and sheets, and calendar and pagination labels). Replace them with i18n keys when a component is added, and give date pickers the active locale. A check guards `packages/ui` against string literals (LOCALIZATION §25).
9. No secure-context API (`crypto.randomUUID`, clipboard, and so on) in components; `table-web` runs on plain HTTP (ADR-015).

---

# 17. Design system governance

The design system is a shared product foundation.

Rules:

1. New components should reuse existing primitives where possible.
2. New visual patterns must be documented.
3. Design tokens must be changed centrally.
4. Accessibility must be considered during component development.
5. Components must support both English and Italian text lengths.
6. Feature-specific components should remain within their feature when they are not reusable.
7. Shared components should not contain campaign-specific business logic.
8. Shared components live in `packages/ui` as shadcn/ui components and use only the semantic utilities of §16: no raw colours, no arbitrary values.
9. A component added from shadcn/ui is reviewed before it is merged: tokens only, English strings replaced by i18n keys, a `touch` size where `table-web` uses it.

Each shared component should document:

- Purpose
- Variants
- Sizes
- States
- Accessibility behavior
- Usage examples

---

# 18. Design system implementation phases

## Phase 1 — Visual foundation

- Install Tailwind CSS and initialise shadcn/ui in `packages/ui` (`components.json`)
- Confirm Tailwind 4 against the real iPad and iPhone (Safari 16.4 or later), or fall back to 3.4
- Define color tokens (`tokens.css`) and the Tailwind theme (`theme.css`) from §16
- Define typography (self-hosted Inter), spacing and sizing
- Define borders and elevation
- Implement theme infrastructure

## Phase 2 — Core components

Added with the shadcn/ui CLI, then reviewed (§17 rule 9): tokens only, strings localized, `touch` size.

- Buttons
- Inputs
- Selects
- Cards
- Dialogs
- Drawers
- Tabs
- Tooltips
- Notifications
- Tables and lists

## Phase 3 — Application shell

- Desktop navigation
- Campaign workspace
- Page layouts
- Responsive browser shell

## Phase 4 — Specialized interfaces

- DM Screen
- Map Editor
- Player Portal
- Display Mode

## Phase 5 — Accessibility and refinement

- Keyboard navigation
- Focus management
- Contrast validation
- Reduced motion
- Responsive testing
- Localization layout testing

---

# 19. Definition of done

The design system is ready for product implementation when:

- Core design tokens are centralized.
- Shared components have documented variants and states.
- Desktop navigation and workspace patterns are defined.
- DM Screen and Map Editor layouts are established.
- Player Portal and Display Mode have responsive foundations.
- Accessibility requirements are documented.
- English and Italian text expansion is considered.
- Theme changes can be implemented without rewriting components.
- Every semantic token of §3 is mapped to a CSS variable and a Tailwind utility (§16.3), and no component contains a raw colour.
- The shadcn/ui components in use render correctly in Safari on iPad and iPhone over plain HTTP, offline, in both languages.
- Feature teams can build interfaces without introducing inconsistent visual patterns.

**Final design direction:** InnBoard should feel like a refined digital tabletop workspace: dark, focused, immersive, and highly functional. The map and the campaign content should always take priority over decorative interface elements.