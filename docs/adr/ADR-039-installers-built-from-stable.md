# ADR-039: Installers are built by CI from the `stable` branch

**Status:** Accepted, amended by ADR-040 (installers and updater files are built from `beta`)

Builds on ADR-031 (the public branches `dev` and `stable`) and ADR-027 (versioning). Answers open question 6 of the backlog (the minimum supported systems).

## Context

Release 0.10 makes InnBoard installable on macOS, Windows and Linux. The app uses a native module (`better-sqlite3`) with a binary for each system, and one machine cannot test all three installers. Only the public branches ever reach the remote (ADR-031).

Decided with the GM on 2026-12-06 and 2026-12-07. The alternatives were building every installer on the GM's Mac (cross-compiling native modules), running the cross-system checks on every `dev` push, and moving to another forge (GitLab Free has fewer minutes; Codeberg has no macOS or Windows runners).

## Decision

- **Released installers are built only by CI, only from `stable`** (`pnpm package` builds one locally, for trying), when a release is promoted to it, or by hand from the CI page. Never from `dev`, and never from the private branch, which does not leave the GM's computer.
- **Targets:** macOS `.dmg` for arm64 and x64, macOS 13 or later; Windows NSIS installer, x64, Windows 10 22H2 or 11; Linux `.AppImage`, x64, built on Ubuntu 22.04 so it runs on that glibc or newer. Built with electron-builder, **unsigned**, with no auto-update. macOS builds are signed ad hoc (no developer identity): with no signature at all, Apple silicon reports a downloaded app as damaged. `better-sqlite3` ships a Node-API binary for each target, so packaging uses those and compiles nothing.
- **Each system is tested before it is packaged**: the full check runs on Windows and Linux (macOS is checked locally before every release), then the desktop smoke test on all three. Any failing job stops every installer. The installers go to a draft release on the remote.
- **The checks on other systems run only at `stable`** while the repository is private. When it goes public (1.0-beta), hosted runners are free and the checks also run on every `dev` publish.
- The workflow files are on the public allowlist, since CI runs on the public branches.

## Consequences

- A Windows- or Linux-only bug is found at release time, not when it is written, until the public flip. The portable-name rule (ADR-038) and the path checks keep the most likely class of such bugs out.
- Users see an "unidentified developer" (macOS) or SmartScreen (Windows) warning on first start; the README says how to open the app. Signing is revisited when there are users who ask for it.
- Real-browser end-to-end tests stay on macOS: the table devices are Apple, and Safari is the reference browser.
- One release costs about 180 CI minutes while private; the operator guide tracks the actual figure.
