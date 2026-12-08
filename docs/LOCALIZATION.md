# InnBoard — Localization
**Document:** `LOCALIZATION.md`  
**Revision:** 2026-11-24 (specification revision, not a product release; ADR-027)  
**Status:** Proposed implementation baseline, amended with field experience from an earlier engine  
**Product:** InnBoard  
**Initial supported locales:** English (`en`), Italian (`it`)

> **Changes from 1.0**
>
> - Product renamed from "Chronicle" to **InnBoard**.
> - Locale selection for browser devices, including the `/join` page, which must be readable **before** the GM assigns the device (§5.2).
> - Glossary extended with the join, device-class, map and token terms, aligned with the wording already used by the earlier engine (§10).
> - Fonts are bundled with the application and must cover the accented Latin characters of both languages; no CDN fonts (§25).

---

# 1. Purpose

This document defines the internationalization (i18n) and localization (l10n) strategy for InnBoard.

The goal is to make InnBoard fully usable in multiple languages without duplicating application logic or introducing language-specific behavior into the domain layer.

The initial product languages are:

- English (`en`)
- Italian (`it`)

The architecture must allow additional languages to be introduced without requiring structural changes to the application.

This document covers:

- Translation architecture
- Locale management
- Translation files and key conventions
- UI terminology
- Date, time, and number formatting
- Pluralization
- User-generated content
- Search and sorting
- Error messages
- Realtime communication
- Localization testing
- Translation workflow

---

# 2. Core principles

## 2.1 Internationalization first

All user-facing functionality must be designed for localization from the beginning.

Components must not contain hardcoded user-facing strings.

## 2.2 Language-independent domain

The domain layer must never depend on the currently selected UI language.

Domain entities, API contracts, database values, and event names must remain language-independent.

## 2.3 Consistent terminology

The same concept must use the same translation throughout the application.

For example, a campaign, session, player, NPC, map, and handout must not be translated differently in different sections without a documented reason.

## 2.4 User content is not automatically translated

Campaign content is created by users.

InnBoard must preserve its original language and text.

Changing the application language must not translate:

- Campaign descriptions
- Session notes
- NPC descriptions
- Location descriptions
- Item descriptions
- Handouts
- Player-created content

## 2.5 Locale-aware presentation

Dates, times, numbers, currencies, and measurements must be formatted according to the selected locale and relevant user preferences.

## 2.6 Graceful fallback

Missing translations must never cause an application failure.

A deterministic fallback mechanism must be implemented.

---

# 3. Terminology

InnBoard distinguishes three related concepts.

| Term | Definition |
|---|---|
| Internationalization (i18n) | Designing the application to support multiple languages and regional conventions |
| Localization (l10n) | Providing translations and locale-specific presentation |
| Locale | Language and regional formatting identifier, such as `en` or `it-IT` |

The application should use locale identifiers consistently.

Initial application locales:

- `en`
- `it`

Regional variants may be introduced later, for example:

- `en-US`
- `en-GB`
- `it-IT`

Do not create regional variants unless they require meaningful differences in language or formatting.

---

# 4. Localization architecture

Localization is primarily a frontend responsibility.

The backend stores language-independent domain data and returns stable identifiers, values, and error codes.

```text
+--------------------------------------------------+
|                  FRONTEND                        |
|                                                  |
|  React Components                                |
|       |                                          |
|       v                                          |
|  Localization Provider                           |
|       |                                          |
|       v                                          |
|  Translation Resources                           |
|       |                                          |
|       +------ English (en)                       |
|       +------ Italian (it)                       |
|                                                  |
+-----------------------+--------------------------+
                        |
                        | API requests
                        |
+-----------------------v--------------------------+
|                  BACKEND                         |
|                                                  |
|  Application Services                            |
|  Domain Modules                                  |
|  API Contracts                                   |
|  Database                                        |
|                                                  |
|  Language-independent values                     |
|  Stable error codes                              |
|  Stable enum identifiers                         |
|                                                  |
+--------------------------------------------------+
```

The backend must not return translated domain values.

For example:

```json
{
  "status": "in_progress"
}
```

The frontend decides how to display that value:

- English: In progress
- Italian: In corso

This keeps API behavior consistent regardless of the user's language.

---

# 5. Supported locales

## 5.1 Initial configuration

| Locale | Language | Status | Default |
|---|---|---|---|
| `en` | English | Supported | Yes |
| `it` | Italian | Supported | No |

English is the default fallback locale.

The initial application language may be selected during first launch.

The user must be able to change it later through Settings.

## 5.2 Locale selection priority

The selected locale follows this priority:

1. Explicit user preference stored by InnBoard.
2. Operating system locale during first launch.
3. Application default locale (`en`).

Do not silently override a user's explicit language preference after an application update.

For **browser devices** (tablet, TV, phones) the order is:

1. A language the device's user chose and the device stored.
2. The browser language (`navigator.language`).
3. The campaign's language.
4. `en`.

The `/join` page is shown to a device that nobody has set up yet, so it uses steps 2 and 4 only and must be fully translated. The GM console never changes language because a device did.

## 5.3 Locale persistence

Store the selected locale in application preferences.

The desktop application and browser companion applications may have independent locale preferences.

A player using the Italian Player Portal must not force the GM desktop interface to switch to Italian.

Display devices should also support an independent locale setting.

---

# 6. Translation technology

Use `i18next` with `react-i18next` for React applications.

Recommended packages:

- `i18next`
- `react-i18next`
- `i18next-browser-languagedetector` where appropriate

The desktop application should use its persisted preference as the authoritative locale selection.

Browser clients may use their own persisted locale and browser locale during initial setup.

All applications should share translation resources and conventions through the common i18n package.

## 6.1 Initialization

Suggested initialization:

```ts
import i18next from "i18next";
import { initReactI18next } from "react-i18next";

import enCommon from "./locales/en/common.json";
import itCommon from "./locales/it/common.json";

i18next
  .use(initReactI18next)
  .init({
    resources: {
      en: {
        common: enCommon,
      },
      it: {
        common: itCommon,
      },
    },
    lng: "en",
    fallbackLng: "en",
    defaultNS: "common",
    interpolation: {
      escapeValue: false,
    },
  });

export default i18next;
```

In React, output should be rendered through normal text nodes rather than unsafe HTML interpolation.

Any intentional rich-text rendering must use a controlled and sanitized rendering mechanism.

The example above is a minimal initialization example. Production configuration must load all required namespaces.

---

# 7. Translation file organization

Translation resources must be organized by feature or functional area.

Recommended structure:

```text
packages/i18n/
├── src/
│   ├── index.ts
│   ├── configuration.ts
│   ├── locale-types.ts
│   └── formatting/
│       ├── dates.ts
│       ├── numbers.ts
│       └── relative-time.ts
│
├── locales/
│   ├── en/
│   │   ├── common.json
│   │   ├── navigation.json
│   │   ├── dashboard.json
│   │   ├── campaigns.json
│   │   ├── sessions.json
│   │   ├── players.json
│   │   ├── characters.json
│   │   ├── content.json
│   │   ├── maps.json
│   │   ├── handouts.json
│   │   ├── displays.json
│   │   ├── settings.json
│   │   ├── validation.json
│   │   └── errors.json
│   │
│   └── it/
│       ├── common.json
│       ├── navigation.json
│       ├── dashboard.json
│       ├── campaigns.json
│       ├── sessions.json
│       ├── players.json
│       ├── characters.json
│       ├── content.json
│       ├── maps.json
│       ├── handouts.json
│       ├── displays.json
│       ├── settings.json
│       ├── validation.json
│       └── errors.json
│
└── package.json
```

The exact namespaces may evolve as the application grows.

Avoid creating a separate namespace for every small component.

---

# 8. Translation key conventions

Translation keys must be:

- Descriptive
- Stable
- Feature-oriented
- Independent of the displayed wording
- Written in camelCase

Prefer semantic keys.

Good:

```json
{
  "campaigns": {
    "create": "Create campaign",
    "delete": "Delete campaign",
    "emptyState": "You haven't created any campaigns yet."
  }
}
```

Avoid:

```json
{
  "createCampaignButtonText": "Create campaign"
}
```

A key should describe its meaning, not the UI component where it appears.

## 8.1 Key structure

Use nested objects to organize related strings.

Suggested convention:

```text
feature.context.element
```

Examples:

```text
campaigns.actions.create
campaigns.actions.archive
campaigns.emptyState.title
campaigns.emptyState.description

maps.tools.select
maps.tools.measure
maps.layers.visibility

sessions.status.planned
sessions.status.inProgress
sessions.status.completed
```

## 8.2 Avoid concatenated strings

Do not build sentences by joining translated fragments.

Incorrect:

```ts
t("items.showing") + count + t("items.results");
```

Correct:

```ts
t("items.resultsCount", { count });
```

The translator must be able to control the full sentence structure.

---

# 9. Translation examples

## 9.1 English

```json
{
  "common": {
    "actions": {
      "save": "Save",
      "cancel": "Cancel",
      "delete": "Delete",
      "edit": "Edit",
      "close": "Close"
    },
    "status": {
      "loading": "Loading...",
      "saved": "Saved",
      "error": "Something went wrong"
    }
  }
}
```

## 9.2 Italian

```json
{
  "common": {
    "actions": {
      "save": "Salva",
      "cancel": "Annulla",
      "delete": "Elimina",
      "edit": "Modifica",
      "close": "Chiudi"
    },
    "status": {
      "loading": "Caricamento...",
      "saved": "Salvato",
      "error": "Si è verificato un errore"
    }
  }
}
```

Both language files must expose the same keys.

Missing keys should be detected during development and CI.

---

# 10. RPG terminology glossary

InnBoard is a generic tabletop role-playing application.

Its terminology must be understandable across different game systems.

Some terms may have multiple valid translations depending on the context.

Maintain a shared glossary for consistency.

| English | Italian | Notes |
|---|---|---|
| Campaign | Campagna | Core concept |
| Session | Sessione | Gaming session |
| Game Master (GM) | Game Master (GM) | Keep GM as the abbreviation |
| Player | Giocatore | Campaign participant |
| Character | Personaggio | Player character |
| Non-Player Character (NPC) | Personaggio non giocante (PNG) | Use PNG in compact UI where appropriate |
| Map | Mappa | General map |
| Dungeon | Dungeon | Commonly retained in Italian |
| Handout | Handout / Materiale condiviso | Prefer Handout as a feature name; explain where needed |
| Encounter | Incontro | Game encounter |
| Initiative | Iniziativa | Combat order |
| Token | Token | Map representation |
| Fog of War | Nebbia di guerra | Map visibility |
| Layer | Livello | Map layer |
| Grid | Griglia | Map grid |
| Loot | Bottino | Generic reward |
| Quest | Missione | Generic objective |
| Inventory | Inventario | Character inventory |
| Ruleset | Sistema di gioco | Ruleset configuration |
| Display | Schermo | Presentation device |
| Join page | Pagina di collegamento | `/join`, shown by an unassigned device |
| Waiting for the GM | In attesa del GM | Join page title (the earlier catalog says "DM"; InnBoard uses the glossary term "GM" in both languages) |
| Waiting list | Dispositivi in attesa | GM console section |
| Tablet / TV / Phone | Tablet / TV / Telefono | The three classes the GM assigns |
| Disconnect | Scollega | GM action that makes a device unknown again |
| Curtain | Sipario | Covers the GM console at once |
| Reveal area | Area nascosta / Area rivelata | Rectangle the GM hides or shows |
| Player version (of a map) | Versione per i giocatori | Image with the secrets erased |
| Taken (character) | Occupato | A character already held by a phone |

## 10.1 Glossary rules

1. Use the same translation across the entire application.
2. Do not translate proper names.
3. Do not assume all users play fantasy games.
4. Preserve commonly accepted RPG terms when translation would be unnatural.
5. Allow system-specific terminology to be provided by optional ruleset modules.
6. Document exceptions.

The glossary should be version-controlled.

---

# 11. Pluralization

Pluralization must use the plural rules provided by i18next and `Intl.PluralRules`.

Never implement pluralization through manual conditionals based on language.

Example:

```json
{
  "players": {
    "count_one": "{{count}} player",
    "count_other": "{{count}} players"
  }
}
```

Italian:

```json
{
  "players": {
    "count_one": "{{count}} giocatore",
    "count_other": "{{count}} giocatori"
  }
}
```

Usage:

```ts
t("players.count", { count: playerCount });
```

Pluralization must be tested with:

- 0
- 1
- 2
- Larger values

Use ICU message formatting if future translation requirements become more complex.

---

# 12. Date and time formatting

Use the JavaScript `Intl.DateTimeFormat` API, through the helpers of `@innboard/i18n` (`formatDate`, `formatDateTime`; `formatNumber` and `formatBytes` for numbers). The UI never formats a date or a number by hand: `scripts/intl.test.mjs` fails if it does.

Do not manually format date strings.

Examples:

| Context | English | Italian |
|---|---|---|
| Short date | 11/23/2026 | 23/11/2026 |
| Long date | November 23, 2026 | 23 novembre 2026 |
| Time | 7:30 PM | 19:30 |

These examples assume an English-US formatting convention and Italian-Italy formatting convention. The locale should determine the actual output.

## 12.1 Storage rules

- Store timestamps in UTC.
- Transmit timestamps in ISO 8601 format.
- Convert timestamps to the user's selected timezone for presentation.
- Do not store formatted date strings in the database.

## 12.2 Timezone

Locale and timezone are separate settings.

A user may use the English interface while living in Italy.

The application should support an explicit timezone preference or use the operating system timezone as the default.

---

# 13. Number and currency formatting

Use `Intl.NumberFormat`.

Examples:

| Value | English | Italian |
|---|---|---|
| 1,000 | 1,000 | 1.000 |
| 25.50 | 25.50 | 25,50 |
| 75% | 75% | 75% |

Currency formatting must use an explicit currency code.

Do not assume that language determines currency.

For example, an English-speaking user may still use EUR.

Measurements and game values must retain their underlying numeric representation independently of their formatted display.

---

# 14. Relative time and durations

Use localized formatting for relative time.

Examples:

- A few minutes ago
- Yesterday
- In 3 days
- Pochi minuti fa
- Ieri
- Tra 3 giorni

Use `Intl.RelativeTimeFormat` or an established localization utility.

Durations such as timers and session lengths should be formatted consistently.

Examples:

- 1 hour 30 minutes
- 1 ora e 30 minuti

Do not store localized duration strings.

---

# 15. User-generated content

User-generated content must be treated differently from interface translations.

Examples:

- Campaign names
- NPC names
- Session notes
- Character descriptions
- Location descriptions
- Item descriptions
- Handouts
- Custom rules

These values must be stored exactly as entered, preserving their original language.

Changing the application locale must not alter them.

## 15.1 Content language

A future-compatible content model may include an optional language field:

```ts
interface LocalizedContentMetadata {
  language?: string;
}
```

This metadata indicates the language in which the content was written.

It does not automatically translate the content.

## 15.2 Multilingual content

Multilingual variants may be supported in a future release.

If implemented, variants must be explicitly associated with the same logical content entity.

Example:

```text
NPC: The Blacksmith

Variants:
- English description
- Italian description
```

Do not duplicate the NPC entity simply because its description exists in multiple languages.

This feature is optional and should not be required for the initial release.

---

# 16. Search and sorting

Search behavior must be locale-aware where appropriate.

Use `Intl.Collator` for localized string comparison.

Search should support:

- Case-insensitive matching
- Appropriate diacritic handling
- Locale-aware sorting
- Partial text matching

Italian accented characters should be handled correctly.

Do not assume that all content is written in the user's selected application language.

Search across user-generated content should preserve the original text.

A future search implementation may support multiple indexed languages.

---

# 17. Error messages and validation

The backend must return stable error codes.

Example:

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "Resource not found",
    "details": {}
  }
}
```

The frontend should use the error code to retrieve a localized message.

English:

```json
{
  "NOT_FOUND": "We could not find that."
}
```

Italian:

```json
{
  "NOT_FOUND": "Non abbiamo trovato quello che cerchi."
}
```

The backend message is intended for diagnostics or API consumers.

The frontend should not rely on English error messages to determine application behavior.

## 17.1 Validation

Validation errors should use stable identifiers and parameters.

Example:

```ts
{
  code: "FIELD_REQUIRED",
  field: "campaignName"
}
```

The frontend translates the message and field label using the active locale.

Validation must not depend on hardcoded language-specific strings.

---

# 18. API and realtime localization

The HTTP API and Socket.IO events must remain language-independent.

Examples of stable event names:

```text
session.started
session.ended
map.token.moved
handout.published
device.connected
```

Event payloads should contain:

- Stable identifiers
- Domain values
- Timestamps
- Revision numbers
- Structured parameters

They must not contain presentation-ready localized messages unless a future feature explicitly requires localized content.

Each connected client renders events using its own locale.

This allows a GM using English and a player using Italian to participate in the same session.

---

# 19. Dynamic content and interpolation

Translation resources may contain variables.

Example:

```json
{
  "welcome": "Welcome back, {{name}}."
}
```

Usage:

```ts
t("welcome", { name: playerName });
```

Rules:

- Use named interpolation parameters.
- Avoid concatenating translated text.
- Do not inject untrusted HTML.
- Escape or sanitize content according to the rendering context.
- Use pluralization features for quantities.

The same translation must support different user names and content values without language-specific logic in components.

---

# 20. Localization of map and editor interfaces

Map-related interfaces require special attention because of their high information density.

Requirements:

- Tool names must be translated.
- Tooltips must be translated.
- Context menus must be translated.
- Layer types must use consistent terminology.
- Keyboard shortcuts must remain functional regardless of language.
- Coordinates and measurements must use locale-aware number formatting where appropriate.

Map coordinates and internal geometry values must remain language-independent.

Do not translate internal identifiers such as layer types or tool IDs.

---

# 21. Keyboard shortcuts

Keyboard shortcuts must not rely exclusively on translated labels.

Define shortcuts using stable action identifiers.

Example:

```ts
const shortcuts = {
  "map.undo": "Ctrl+Z",
  "map.redo": "Ctrl+Shift+Z",
  "map.save": "Ctrl+S"
};
```

The UI displays localized action names while the underlying shortcut mapping remains stable.

Account for operating-system differences, especially Control versus Command.

Shortcut conflicts must be validated.

---

# 22. Translation fallback

The fallback locale is English (`en`).

Fallback behavior:

1. Use the selected locale if the translation exists.
2. If the translation is missing, use English.
3. If neither exists, expose a development warning and use a safe fallback identifier or text.
4. Never crash the application because a translation is missing.

Missing translations should be visible during development and detected in CI.

Production logging should avoid exposing unnecessary internal implementation details to end users.

---

# 23. Translation workflow

## 23.1 Source language

English is the source language for translation resources.

New interface features should first define their English translation keys.

Italian translations must be added before the feature is considered complete.

## 23.2 Development workflow

When adding a new user-facing string:

1. Identify its functional namespace.
2. Add a semantic translation key.
3. Add the English value.
4. Add the Italian value.
5. Use the key through the localization API.
6. Validate interpolation parameters.
7. Check both languages in the relevant UI.
8. Run translation completeness tests.

## 23.3 Translation quality

Translations should be natural rather than literal.

Italian UI wording should be concise and consistent with the RPG terminology glossary.

Avoid machine-translated strings without human review.

## 23.4 Key removal

When removing a translation key:

- Search all application references.
- Remove it from all supported locales.
- Check for dynamically referenced keys.
- Run translation validation.

Do not leave obsolete keys indefinitely.

---

# 24. Testing strategy

Localization must be part of the standard test process.

## Unit tests

Test:

- Locale initialization
- Locale switching
- Fallback behavior
- Interpolation
- Pluralization
- Date formatting
- Number formatting
- Error message translation

## Integration tests

Test:

- Persisted language preference
- Locale-specific API error rendering
- Realtime messages across different client locales
- Browser client locale independence
- Missing translation handling

## UI tests

Test all major interfaces in both English and Italian.

Prioritize:

- Dashboard
- Campaign workspace
- Session preparation
- DM Screen
- Map Editor
- Player Portal
- Display Mode
- Settings

## Italian: the sheet and the overflow check

`node scripts/italian-sheet.mjs` writes every key with its English and Italian text to `.logs/italian-sheet.csv`, to be read as a whole. `apps/e2e/tests/flows/italian-overflow.spec.ts` opens the phone, the tablet, the TV and the console in Italian at their sizes and names any text that is clipped or overflows its box.

## Visual regression

Test text expansion and layout integrity.

Italian translations may be longer than English strings.

Check:

- Button widths
- Navigation labels
- Dialog layouts
- Tooltips
- Tables
- Responsive navigation
- Map editor panels

No interface should rely on fixed text widths unless truncation is intentional and the full content remains accessible.

---

# 25. Accessibility and localization

Localized interfaces must remain accessible.

Requirements:

- Set the correct HTML `lang` attribute.
- Use semantic labels.
- Ensure screen-reader announcements are localized.
- Preserve accessible names for icon-only buttons.
- Avoid communicating meaning through color alone.
- Ensure translated validation errors are associated with their inputs.
- Support text expansion and zoom.
- Bundle the fonts with the application (no CDN, no external font service) and make sure they cover the accented Latin letters of both languages.
- Components copied from shadcn/ui contain English strings (the screen-reader "Close" in dialogs and sheets, calendar and pagination labels). Replace every one with an i18n key when the component is added, and pass the active locale to the date picker. A check (a lint rule or a test) rejects string literals in JSX text and in `aria-label` in `packages/ui`.
- Keep touch targets at least 44 px high even with the longest translation.

For example:

```html
<html lang="it">
```

The language attribute must update when the user changes the application locale.

---

# 26. Future language support

The localization architecture should allow additional locales to be introduced.

Potential future languages:

- Spanish (`es`)
- French (`fr`)
- German (`de`)
- Portuguese (`pt-BR`)

Adding a language should require:

1. New translation resources.
2. Locale registration.
3. Translation completeness validation.
4. Formatting tests.
5. UI review.

It should not require changes to:

- Domain entities
- Database identifiers
- API routes
- Realtime event names
- Business rules

---

# 27. Implementation phases

## Phase 1 — Infrastructure

- Add i18next
- Create shared i18n package
- Define locale identifiers
- Configure English fallback
- Define translation namespaces
- Implement locale persistence

## Phase 2 — Core UI translation

- Translate application navigation
- Translate dashboard
- Translate campaign management
- Translate session management
- Translate settings
- Translate common components

## Phase 3 — Specialized interfaces

- Translate DM Screen
- Translate Map Editor
- Translate Player Portal
- Translate Display Mode
- Translate the join, waiting list and device assignment workflows

## Phase 4 — Formatting and validation

- Implement date and time formatting
- Implement number formatting
- Implement pluralization
- Localize validation and error messages
- Implement search and sorting behavior

## Phase 5 — Quality assurance

- Add translation completeness checks
- Add localization unit tests
- Add English and Italian E2E coverage
- Review text expansion
- Validate accessibility
- Review RPG glossary consistency

---

# 28. Definition of done

Localization is ready for release when:

- English and Italian are fully supported.
- All user-facing strings use translation resources.
- The user's language preference persists.
- Each browser client can use its own language.
- API and realtime contracts remain language-independent.
- Dates, times, numbers, and pluralization are locale-aware.
- User-generated content is preserved unchanged.
- Error messages are localized using stable error codes.
- Missing translations are detected during development and CI.
- Major interfaces have been visually validated in both languages.
- The terminology glossary is applied consistently.
- Additional languages can be added without domain or API changes.

---

# 29. Final localization decisions

| Decision | Selected approach |
|---|---|
| Initial languages | English and Italian |
| Source translation language | English |
| Translation framework | i18next + react-i18next |
| Translation storage | JSON resources |
| Default fallback | English |
| Locale persistence | Application preferences |
| Domain language | Language-independent |
| API language | Language-independent |
| Realtime language | Language-independent |
| User-generated content | Preserved in original language |
| Date and number formatting | JavaScript Intl APIs |
| Pluralization | i18next plural rules |
| Future language expansion | Supported by architecture |

**Final direction:** InnBoard must provide a genuinely bilingual experience, not simply translated labels. English and Italian clients must be able to use the same campaign, session, and realtime environment independently, without language differences affecting stored data or application behavior.