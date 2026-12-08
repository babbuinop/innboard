# ADR-035: Test cost: cached check, e2e three-in-a-row only at release, one heavy run at a time (release 0.7.1)

**Status:** Accepted

Replaces the "no cache" check and the e2e policy of ADR-029. The rest of ADR-029 (quiet scripts, the guard hook, the release script) stands.

## Context

Measured on 2026-12-02: `pnpm check` took about 43 s, because `--force` rebuilt all 44 turbo tasks every time; `pnpm e2e:release` took about 7 min (a build, then 76 tests × 3 runs). One ticket could run the check two or three times and `e2e:release` up to three times. Two ticket sessions overlapping froze the Mac, and the tests of one gave false 5 s timeouts to the other.

The `--force` and the three runs per ticket bought little: turbo's cache keys on the inputs, so a cached replay of an unchanged package proves the same thing; and the three-in-a-row hunts races, which the release ticket still runs on the final commit.

## Decision

- **Cached check for tickets.** `pnpm check` runs `turbo run build typecheck lint test` with the cache, then the script tests. `pnpm check:full` keeps the `--force` run. `pnpm release` runs `check:full` and refuses to tag unless it is green. The guard hook still blocks a raw `turbo run … --force`, and names both scripts.
- **One full e2e run per ticket.** `pnpm e2e:ticket --all` builds and runs the whole suite **once**, on all three projects, stopping at the first failure. A realtime or snapshot ticket runs `e2e:ticket` on its specs plus one `e2e:ticket --all`. Other browser tickets run `e2e:ticket` on the specs they touch. `pnpm e2e:release` (three runs in a row, the only writer of `.logs/e2e-release.json`) runs **only for the release ticket**.
- **One heavy run at a time on the machine.** `check`, `check:full`, `e2e:ticket`, `e2e:release` and `release` take one lock shared by every worktree: `.logs/heavy-run.lock` in the main checkout (found with `git rev-parse --git-common-dir`), holding the holder's PID, the script, the worktree and the start time. A second run waits and prints `waiting for <script> in <worktree> (since <time>)` every 30 s. A lock whose PID is no longer alive, or that is still unreadable after 10 s (its creator died while writing it), is taken over; the takeover renames the file aside first, so two runs taking over at once never delete a fresh lock. The lock is released on success, on failure and on Ctrl-C (which reaches the whole terminal group and stops the running step); a signal sent to the script's Node process alone takes effect only when the run ends. Single-file vitest and `pnpm --filter … test` never take it.
- **CPU caps.** turbo runs with `--concurrency=4` in both checks and in the e2e builds, and every `vitest.config.ts` sets `maxWorkers` to half of `os.availableParallelism()` (at least 1). Both values live in `packages/config/test-cpu.mjs`.
- **The ticket workflow** runs the code review **before** the single final `pnpm check`, and after a rebase re-runs the check (and the e2e step) only if the incoming commits touch the same packages, saying what it re-ran and what it skipped.

## Consequences

- A ticket costs one cached check (seconds when little changed) and at most one full e2e run; the release still costs a forced check and three e2e runs on the commit it tags, so the release is as strict as before.
- A race that shows up one run in three can now slip through a ticket and be caught only at the release. That is the trade: the release ticket owns finding it.
- Parallel tickets no longer overload the machine: their heavy runs queue. A narrow vitest run is not queued, so iterating stays fast; it can still slow a heavy run in another worktree.
- The lock is a guardrail, not a mutex proof: PID reuse after a crash could make a stale lock look alive until that process ends. The waiting line names the holder, so it can be removed by hand.
- The lock and the gate rules are plain functions with tests in `scripts/*.test.mjs`. The stale-lock test was mutation-checked: with the PID check disabled, it fails with "lock: gave up after 1500 ms; … is held by PID … (check in gone)".
