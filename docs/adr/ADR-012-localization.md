# ADR-012: English and Italian localization with i18next

**Status:** Accepted

## Context

The first users speak Italian; the product is meant to be shared in English too.

## Decision

Support `en` and `it` from the first release with i18next. No user-facing text in components, stable namespaced keys, language-independent domain values and error codes, locale-aware formatting. Key parity between languages is tested (LOCALIZATION.md).

## Consequences

- Every feature adds keys to both languages in the same change.
- User-created campaign content is never translated automatically.

Domain events stay language-independent: they carry identifiers, enum values and data, never translated strings (this was ADR-011 in the first version of the TDD).
