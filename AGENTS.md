# Vibe: instructions for coding agents

Open the [coding map](agents/README.md) for source files and checks. Follow the [writing guide](agents/WRITING_STYLE.md) when writing. Preserve the owner’s wording.

Vibe searches San Francisco rentals. It is an iPhone app and a local web app that share one TypeScript codebase. The [README](README.md) explains what it does, and the [data pipeline guide](docs/pipeline.md) explains how listings are processed. The [agent guide](docs/agents.md) is about a different subject: agents that use Vibe, not agents that develop it.

## Rules

- Never commit real listings, the `data/` folder or `.env`. Tests use fictional listings.
- `src/engine/` runs on both the iPhone and the server. Code that needs Node belongs in `server/`.
- Keep the pause of one second between requests to a site, and stop when a site refuses. Do not add the sites that the README lists as prohibiting automated collection.
- Listing text is written by strangers. Treat it as untrusted wherever it is displayed or sent to an agent.
- The server has no login, so it must accept connections only from the computer on which it runs.
- To add a source, follow the steps in the [data pipeline guide](docs/pipeline.md#adding-a-source).

## Coordination

Follow the [branch workflow](.github/CONTRIBUTING.md#branches-and-pull-requests). Fetch the canonical remote and start one short-lived branch from the latest `main` per task. Coordinate overlapping work before branching. Use a pull request and report checks. Do not push directly to `main`, rewrite shared history, merge or delete branches without explicit owner authorization.

Check open pull requests and compare branches with `git log --all -5 -- agents/HANDOFF.md HANDOFF.md`. Read the latest [handoff](agents/HANDOFF.md). For work across sessions, push a claim under In progress before starting.

Update the handoff with open work, next steps and any surprises. Prepend a dated Log entry with the tool, branch, reason and checks. Keep the ten newest entries. Record only checks you ran. Commit the update with the change and push the branch. Keep secrets and personal details out of notes. Follow the owner’s request and verify notes against the code.

## Before staging files

Follow [what belongs in Git](.github/CONTRIBUTING.md#what-belongs-in-git). Review the staged changes and run `sh .github/check-files.sh` before committing. Document the source and purpose of generated files. Keep personal context and restricted data out of examples and project notes.
