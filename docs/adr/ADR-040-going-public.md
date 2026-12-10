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

## Amendment (2026-12-09): macOS updates itself, still unsigned

Replaces "macOS stays on the banner and a manual update for good" above. The banner was chosen because electron-updater's macOS installer (Squirrel.Mac) installs only into an app signed with a developer identity. That rules out the standard installer, not an update: an application may replace its own bundle, and a file it downloads itself carries no quarantine flag, so Gatekeeper does not stop the new version. Only the first install meets the unsigned-app warning. Several unsigned Electron apps already do this.

- **macOS installs updates itself, like Windows and Linux:** at start, at most once, the app reads `latest-mac.yml`, downloads the `.zip` for its architecture into its own data folder, checks it, and replaces its bundle **after it quits** (a restart is offered only when no session is running, as on the other systems). Squirrel.Mac is not used: the macOS path is our own code, in the same `Updates` decision.
- **The swap** is a detached script started as the app quits. It waits for the app's process to end, unpacks the new bundle next to the old one with `ditto`, moves the old one aside, moves the new one in, deletes the old one only once the new one is in place, and puts the old one back on any failure. It does not reopen the app unless the GM asked for a restart.
- **Every macOS update is signed with our own Ed25519 key**, not Apple's: CI signs each `.zip` with a private key held in the repository's secrets, and the app checks the signature with Node's `crypto` against the public key in its source, on top of the feed's sha512. An update with a missing or wrong signature is discarded silently, like a network failure. A stolen account can then publish a release but cannot get it installed on a Mac. (Windows and Linux keep electron-updater's sha512 check for now; signing them the same way is a later decision.)
- **The banner stays as the fallback** wherever the bundle cannot be replaced: the app runs from a translocated path (started from the `.dmg` or from Downloads before being moved to Applications) or its folder is not writable. Then it links to the landing page as before.
- **The installers add a `.zip` per architecture** next to each `.dmg`, and the feed check requires `latest-mac.yml` and a valid signature for each `.zip`.
- Still **never signed with a paid developer account**; the ad-hoc signature (`identity: '-'`, needed on Apple silicon) is unchanged and travels inside the `.zip`.
- **A lost private key** cannot be replaced from inside the app: a new key needs one manual download from the landing page. The key is backed up outside the repository; no rotation scheme until there is a reason.

Not documented by Apple, so checked by hand on each macOS release: that a replaced ad-hoc bundle starts without a warning on the current macOS. If a macOS version starts to refuse it, the fallback banner is the way back.

## Amendment (2026-12-10): the macOS installers are built on the GM's Mac

Hosted macOS runners never picked the job up (Apple silicon before, Intel now), even on the free public repository. A self-hosted runner was considered and rejected: on a public repository a pull request runs its own workflow files, so a fork could aim one at the GM's Mac, guarded only by an approval click.

- **`pnpm publish:public --mac`** (after `--promote`, or alone) builds `beta` in a clean clone on the GM's Mac, signs the update zips, checks the macOS feed, and uploads the dmgs, zips, signatures and `latest-mac.yml` to the draft `public-v<version>`, creating it when there is none. It stops before the build when that release is already published.
- **The private signing key leaves CI**: it lives in the GM's login Keychain; the repository secret `UPDATE_SIGNING_KEY` is no longer used.
- **The workflow builds no macOS installer and runs no macOS check.** Its `prebuilt` job (once `mac`) fetches the files from the draft and fails unless `latest-mac.yml` ends with `# built from <the pushed commit>` (a YAML comment, ignored by the updater), so files from an earlier push of the same version never ship. There is no fallback: a red `prebuilt` job means run `--mac` and re-run it.
- The macOS smoke test in CI goes too: the Mac is where the app is checked by hand.
- **Windows and Linux optionally too**: `--windows` and `--linux` cross-build those installers in the same clean clone (better-sqlite3 ships prebuilt binaries for every system, and the NSIS build needs no Wine), stamp their feeds the same way and upload them. The workflow's `prebuilt` job (which replaces `mac`) fetches every system stamped with the pushed commit, and `installers` skips the build of a system fetched that way; one missing or stale is built in CI as before. A locally built Windows or Linux installer has no CI smoke test: it is checked by hand, like the Mac. `pnpm check` still runs on Windows and Ubuntu on every push.

## Consequences

- MIT allows commercial reuse, including a paid version by someone else. Accepted.
- The app is never signed with a paid account. macOS users update by hand only when the bundle cannot be replaced; otherwise it updates on quit (amendment of 2026-12-09), at the cost of a signing key to keep safe.
- The application makes one outbound request per start, which the threat model records; it can be turned off.
- The performance budgets (0.10 ticket 10) and the Windows and Linux checks on every `dev` publish wait for the public repository's free runners; on shared runners the budgets report, they do not fail the run.
