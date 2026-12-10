# ADR-027: Versioning

**Status:** Accepted

## Context

Until release 0.4 the version said nothing: no git tags, all fourteen workspace packages at `0.1.0`, the specification documents at "Version 1.1" (a number that also named a roadmap release, "1.1 Cloud Foundations"), and one commit per release. Nothing answered "which release is this?". The product will also stay in beta after every planned feature is done, so "1.0" cannot mean "finished".

## Decision

- **A release is an annotated git tag** `vMAJOR.MINOR.PATCH[-beta.N]`, created when the release's full check passes (`pnpm exec turbo run build typecheck lint test --force`, the smoke test, and `pnpm e2e` three times in a row). The tags `v0.1.0` to `v0.4.0` were added retroactively to the four existing commits; history was not rewritten.
- **0.x means not for the public, usable for our campaign** (from 0.7). Roadmap releases 0.1 to 0.11 are `v0.N.0`.
- **1.x are public betas**: `v1.0.0-beta.1`, `v1.1.0-beta.1`, `v1.2.0-beta.1`, `v1.3.0-beta.1`, with `.N` for fixes. The roadmap numbers stay. A plain **`v1.0.0` is tagged only when the GM explicitly declares the product stable**; it is a decision, not a feature. The quality gate for that decision is: every beta limit in the changelog closed or accepted, the real-device checks (README) done on the iPad, iPhone and TV, and `pnpm e2e` green three times in a row.
- **Amended 2026-12-08: betas are `v1.0.0-beta.N` only.** `v1.1.0-beta.1` would sort after `v1.0.0`, so the plan above could never end in a stable `v1.0.0`. Every beta, a named milestone or a fix, takes the next `N` (`beta.2`, `beta.3`, …; semver compares them as numbers, so `beta.10` follows `beta.9`). The backlog lists milestones by **name**, and the CHANGELOG records which tag shipped each; fixes are not planned in the backlog. `v1.0.0` is still the GM's declaration (the target is after The Assistant, ADR-036 as amended); features after it are `1.1`, `1.2`, … each released on `beta` first.
- **Amended 2026-12-10: a story held back from a milestone ships as `v1.0.0-beta.N.M`.** When a milestone is released without one of its stories, that story ships later as `beta.N.1` (then `.2`), after `beta.N` and before the next milestone's `beta.N+1`, so the number still says which milestone it belongs to. First use: the in-app tour (E20-US02), held back from Lamplight (`beta.3`), ships as `v1.0.0-beta.3.1`. Fixes still take the next `N`. Semver and both updaters order it correctly; `pnpm release` accepts it.
- **A patch tier `0.x.Z` exists** (amended 2026-11-27, first used by 0.7.1). A patch may carry small additive features: one ticket each, with its own user story, `en` and `it` strings and tests, no new module, no new realtime command, no new database migration; a new HTTP route or snapshot field is allowed if `API.md` and `DOMAIN_MODEL.md` change in the same commit. It is an annotated tag only when it ships a user-visible change; a patch of repository work with no product change (0.7.2) has no tag and no bump. Anything bigger waits for the next minor.
- **One product version.** It lives in the root `package.json` and in the two shipping apps, `apps/server` (reported by `/health`) and `apps/desktop` (Electron's `app.getVersion()`), and a test keeps the three equal. The internal packages are private libraries at `0.0.0` and are never bumped.
- **The specification documents carry a dated revision**, not a version, so they cannot be confused with a release.
- **`CHANGELOG.md`** records what each release delivered and its known limits.
- **Commits** are small and conventional, one per user story (`feat(handouts): E07-US02 …`), not one per release.

## Consequences

- Bumping a release means three `package.json` files, the changelog and the tag; the version test fails if one is forgotten.
- Tags are local: the repository has no remote, and none is created without asking.
- Moving from 0.11 to 1.0.0-beta.1 changes the meaning of the number (public), which is intended; ADRs and commits that cite "release 0.x" stay valid.
