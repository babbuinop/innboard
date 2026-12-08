# ADR-040: Going public: three public branches, updates, MIT and a landing page

**Status:** Accepted

Amends ADR-031 (a private `master`, generated public branches) and ADR-039 (installers built from `stable`). Decided with the GM on 2026-12-08 for the first public beta, `v1.0.0-beta.1`.

## Context

The first public beta needs a public home, a way for installed copies to receive new releases, a licence, and a first page that a non-technical visitor can use without meeting the code. The installers are unsigned (ADR-039), and on macOS the standard Electron updater installs only into an app signed with a developer identity.

## Decision

- **A public repository under the project's own account.** Its history starts from **one squashed commit** with the neutral author (as ADR-031 planned).
- **The product is renamed InnBoard before beta.1** (chosen 2026-12-08: the board at the inn where the party gathers; no clash found among tabletop tools, unlike Questboard). The application id and product name decide where an installation keeps its data, so they are pinned by a test from beta.1 on; the application id names the product, not the account (`app.innboard.desktop`), so the repository can move without a second install appearing on Windows; changing them afterwards would need a data migration.
- **Three public branches:** `dev` takes every publish and is the default branch and the base of contributions; `beta` takes each beta release (it replaces ADR-031's `stable` in that role); `stable` takes only releases the GM declares stable, and stays empty until `v1.0.0`. All three are protected on the host.
- **Installers and updater files are built from `beta`** (ADR-039 otherwise stands) into a draft release. Publishing the draft by hand is the moment installed copies see the update. Beta releases are normal releases, not prereleases, so the host's "latest" link and the updater find them; the builder is told not to name a channel after the `-beta.n` version. **One update channel until `v1.0.0`**; the split into a beta and a stable channel is decided when the first stable release is.
- **Updates:** at start, at most once, the application asks the host for the latest release. On Windows and Linux it downloads it and installs it when the application quits (a restart is offered only when no session is running). On macOS, unsigned, it shows a banner linking to the landing page. A GM setting turns the check off; a network failure is silent.
- **Updates never cost data:** the data folder lives outside the application, a test pins the identity that names it, a campaign is backed up the first time a newer release opens it, and a campaign written by a newer release is refused (already true: `TOO_NEW`).
- **Licence: MIT**, no contributor agreement. Outside work still arrives as patches ported to `master` (ADR-031 amendment). Because the public commits have a neutral author, each contributor is credited in the list in `CONTRIBUTING.md`, added when the patch lands, unless they ask not to be. So that they also appear in the host's contributor graph, the next `dev` sync commit carries a `Co-authored-by` for them, the only exception to ADR-031's "no trailer". The GM asks for it with an empty commit of their own carrying `Credit: <id>+<login>@users.noreply.github.com`; the publish script reads that trailer only from commits the GM authored (a ported patch keeps its contributor as author, so nothing written in a patch is read), refuses any other kind of address, builds the trailer's name from the login, and runs it through the leak check. It remembers the last published `master` commit in a local ref (`refs/publish/dev-source`), so each credit goes out once.
- **The landing page** is a static page kept on `master` (on the allowlist) and deployed to the host's pages from `beta`: what the product is, screenshots of the demo campaign only, a download button for the visitor's system, first-launch help for the unsigned-app warnings, and a link to the source. It is the address that is shared; the repository is one click further.

## Amendment (2026-12-08): what runs on which branch

| What runs | `dev` and pull requests to it | `beta` | `stable` |
| --- | --- | --- | --- |
| `pnpm check` on Linux and Windows | yes | yes | yes |
| `pnpm check` on macOS | | | yes |
| Performance timings, report only | yes | | yes |
| Browser tests (WebKit) | | on the GM's Mac, three times, before the tag (`pnpm release`) | same |
| Package and smoke test on all three systems | | yes | yes |
| Draft release and landing page | | yes | decided at `v1.0.0` |

Workflow output is plain text: the scripts turn the test tools' marks into words.

## Amendment (2026-12-08, later): delivery

- **One human gate: publishing the draft**, after the by-hand checklist. Everything before it is automated, everything after it automatic. The steps on the GM's computer (tag, publish, promote, push) stay as they are.
- **The draft's notes are the version's CHANGELOG section**; a missing section fails the release job.
- **The landing page deploys when a release is published**, not on a push of `beta`, so it never describes a download that is not out yet.
- **CI checks the updater feed**: the `latest*.yml` files name files that are in the draft, with the right version and checksums. A real update (the previous beta moving to the new one on quit) is on the by-hand checklist.
- **A bad release is fixed forward**: the updater never downgrades, so the cure is the next `beta.N`; the broken release's updater files are taken down at once so no further copy takes it. No staged rollout until there are users to stage across.
- **The app is never signed with a paid developer account.** macOS stays on the banner and a manual update for good; Windows keeps its unsigned-app warning.
- Package managers (Homebrew, winget, Flathub) are not planned before `v1.0.0`.

## Consequences

- MIT allows commercial reuse, including a paid version by someone else. Accepted.
- macOS users update by hand: the app is never signed with a paid account (amendment above).
- The application makes one outbound request per start, which the threat model records; it can be turned off.
- The performance budgets (0.10 ticket 10) and the Windows and Linux checks on every `dev` publish wait for the public repository's free runners; on shared runners the budgets report, they do not fail the run.
