# ADR-029: Workflow guards (release 0.5)

**Status:** Accepted; the "no cache" check and the e2e policy are replaced by [ADR-035](ADR-035-test-cost.md)

## Context

Running the checks cost more than writing the code. The full check printed hundreds of lines into the conversation, `--force` threw away turbo's cache, and every ticket asked for `pnpm e2e` three times in a row across three WebKit projects, whatever the ticket touched. Two worktrees running in parallel (release 0.5) doubled it.

Written rules could ask for less, but they are only text and can be ignored. The rules that a machine can check should be checked by a machine.

## Decision

Three layers, from the strongest guarantee to the weakest. Only rules a machine can check are enforced; judgment stays in the workflow rules (private) with its reason.

- **Scripts hold the policy** (`scripts/`, zero dependencies, ADR-022). Each writes its whole output to `.logs/<name>.log` in its own worktree (git-ignored) and prints one verdict line, or the failing lines and the log path.
  - `pnpm check`: `turbo run build typecheck lint test --force`, then the script tests.
  - `pnpm e2e:ticket <spec | --grep text> [--project name]`: builds, then runs the given specs on one project (default iPhone WebKit). It **refuses to run without a spec**.
  - `pnpm e2e:release`: builds, then runs the whole suite **three times in a row**, stopping at the first red run. On success it writes `.logs/e2e-release.json` (commit, clean tree, runs, time). A failed run deletes any older proof.
  - `pnpm release <version>`: the only way to tag. It needs a clean tree, a proof for `HEAD` from a clean tree, a green `pnpm check`, and the root, `apps/server` and `apps/desktop` versions all equal to `<version>`. It makes an annotated local tag and never pushes.
- **A command hook binds the ticket workflow** (private tooling, tracked on the working branch so every worktree has it). It denies, with a message naming the right script: `turbo run … --force`, bare `pnpm e2e` and `playwright test`, and `git tag` that is not a listing. It blanks quoted text first, so a commit message that mentions a command is not blocked. Deny rules in `permissions.deny` were rejected: they give only a generic message.
- **The workflow rules keep the judgment rules**: run the narrowest test while iterating, the full check once at the end.

**e2e policy** (superseded by ADR-035: `e2e:release` now runs only for the release ticket). The full three-in-a-row (`e2e:release`) applies to tickets that change realtime or snapshot code, and to the release ticket. Other tickets need a green `e2e:ticket` on the specs they touch. The release still runs the whole suite three times.

## Consequences

- **The guard is a guardrail, not a sandbox.** The underlying tool can still be run another way; the hook stops the habit, not a determined workaround. It has no override. The GM's own terminal is not bound.
- **Git has no pre-tag hook,** so the tag is guarded by the release script plus the hook that blocks a raw `git tag`, not by a git hook.
- The guard and the release rules are plain functions with table tests (`scripts/*.test.mjs`, run by `pnpm test:scripts` and by `pnpm check`). The guard test was mutation-checked: with the `git tag` rule disabled, four tests fail with "the guard should deny: …".
- A new rule is added by writing its failing row in the table first.
