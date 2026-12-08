# ADR-031: A private `master`, generated public branches (release 0.7.2)

**Status:** Accepted, amended by ADR-040 (three public branches `dev`, `beta`, `stable`; MIT)

## Context

The repository has one local history and no remote (ADR-027). The author wants it public, while keeping some files local only: the workflow rules and tooling, scratch notes, and the internal planning documents (backlog, specs). The ticket workflow makes a git worktree per ticket, and a worktree contains only tracked files, so the rules and guards the workflow depends on must stay tracked on the branch the work merges into.

Four shapes were considered: a private `master` with generated public branches (chosen); a second local repository for the private files laid over the same folder (worktrees would start without the rules and guards); two repositories with a synced public clone (the same script and leak risk as the chosen shape, plus a second checkout); and a public-safe `master` with only a few files private (the planning documents would become public, and worktrees would still lose the private files).

## Decision

- **`master` is the full private branch.** All work, worktrees and merges stay on it. It is never pushed.
- **`dev` and `stable` are generated, public branches.** `pnpm publish:public` builds a tree from `master` and adds **one commit** to `dev` per run, with a neutral author identity. `stable` only fast-forwards from `dev`, at a release; the public tags sit on `stable`. The private tags on `master` stay private. Nobody commits to either by hand.
- **An allowlist, not a blocklist.** The script reads a `PUBLIC_PATHS` manifest. Everything not on it is excluded, so a new file is private until someone decides otherwise. The product's code, the architecture, API, domain, design-system and localization documents, the ADRs, the glossary and the changelog are public. The workflow tooling, scratch and log folders, the backlog and the specs are not.
- **A leak check ends every run, and fails it** if the output tree contains: a path outside the allowlist, a link from a public document to a document that is not public, the author's name or email, an absolute home-folder path, or a term from a maintained blocklist (campaign and vault names).
- **Three guards on pushing:** the remote has an explicit refspec for `dev`, `stable` and tags and `push.default=nothing`; a git `pre-push` hook rejects any other ref, `master` first; the Bash hook (ADR-029) refuses `git push` and `git remote add` from the ticket workflow, so a push is the author's manual step.
- **The public history starts from a squashed import** with a neutral author (1.0 beta).
- **The licence is deferred** until the repository goes public, and with it the policy on outside contributions. Candidate: PolyForm Noncommercial 1.0.0; the case of a paid GM is to be decided then.

## Consequences

- One script is the single point where a private file could leak; that is why it is allowlist-driven, tested against a throwaway repository, and ends with the leak check.
- The public history is a series of sync commits, not the real commits; a pull request cannot be merged on `dev` (see the amendment of 2026-12-06 for how outside work arrives).
- Public documents may only link to public documents, so some references to the backlog are reworded in 0.7.2.
- A new top-level path needs an explicit decision (the manifest) before it can reach `dev`.

## Amendment (2026-12-06): how outside work arrives

Contributors run the application from source and send changes. This amends the points above; the rest stands.

- **Outside work arrives by patch, never by merge.** A contributor pushes a topic branch (`feature/…`) to the remote and opens a pull request against `dev`. A topic branch starts from a sync commit of `dev`, which shares no history with `master`, so git cannot merge it. The GM exports its commits with `git format-patch` and applies them to `master` with `git am` through the normal ticket workflow, which keeps the contributor as author. The pull request is closed as landed, never merged with the host's button; after the next `publish:public` the contributor rebases onto `dev`. Making `dev` the place where outside code is merged was rejected: the next publish would overwrite it, or `master` would stop being the only source of truth.
- **Contributors have write access, and `dev` and `stable` are protected** (pull request required, no force-push, no deletion) where the host allows it. Where it does not, the publish run compares the remote `dev` with its own before pushing and stops if they differ.
- **The public tree must stand alone.** The dry run clones the generated `dev` into an empty folder. Every `dev` publish runs the leak check, `pnpm install --frozen-lockfile` and a typecheck there; promoting to `stable` also runs the full `pnpm check`. Only this shows that a contributor's clone works.
- **Until 1.0 the application is built from source** (macOS); packaging and signing stay deferred.
- **The licence stays deferred** (settled by ADR-040).

## Amendment (2026-12-06): nothing of the workflow tooling is public

Decided in a review of the allowlist. The rest stands.

- **The workflow tooling stays private as a whole:** its settings, rules, guards and the test of the guard. None is on `PUBLIC_PATHS`; the clean-clone check therefore runs without that test.
- **Public documents describe the generic scripts only** (the quiet check, the end-to-end runs, the release script). Where a public document used to name private files or commands, it says "the workflow rules" or "the ticket workflow", with no path or link to a private file. The ADR of the workflow guards keeps the scripts and notes in one line that the tooling is private. This ADR is part of the same rewording.
- **The blocklist** also covers the names of the private tooling, case-insensitively. It checks file contents and the commit message of the generated `dev` commit, and a hit fails the run naming the file.
- **The generated commit message** is written by the script (version and date), with no trailer; the trailers of `master`'s commits never reach `dev`. The one exception (ADR-040): a `Co-authored-by` the script itself builds to credit an outside contributor.
- **The rewording lands on `master` before the first publish run**, so the leak check starts green.
