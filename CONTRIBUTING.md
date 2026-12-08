# Contributing to InnBoard

Thank you for helping. [README.md](README.md) explains how to install, run and check the project.

## Proposing a change

1. Fork the repository, make a topic branch from `dev` (`git switch -c my-change dev`) and keep commits small.
2. Make sure `pnpm check` is green, and run `pnpm e2e:ticket <spec>` for any browser test your change touches.
3. Open a pull request **against `dev`**. `beta` and `stable` only move at releases.

## What happens to your pull request

The public branches are generated from the maintainers' own repository, so a pull request is **not merged with the button**. An accepted change is ported there as a patch, appears on `dev` with the next publish, and the pull request is then **closed as landed**. The public commit itself carries the project's neutral author, so your credit is in [Contributors](#contributors), and, unless you ask not to be named, that commit also names you as co-author by your GitHub username and noreply address (never the email in your patch).

## Licence

InnBoard is under the [MIT licence](LICENSE). There is no contributor agreement: what you contribute is licensed under the same MIT licence as the project.

## Contributors

Every accepted change adds its author here, in the same patch that lands it, with the GitHub username of the pull request. Tell us in the pull request if you prefer another name, or none.

_No outside contributions yet._

## Campaign content

The repository holds the engine only. Do not add real campaign names, places or plots; tests use the fictional demo campaign.
