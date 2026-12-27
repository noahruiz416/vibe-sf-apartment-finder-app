# Handoff

The current state of this repository, for the next person or agent. [AGENTS.md](AGENTS.md) explains when to read and update it.

**Updated:** 2026-12-26

## State

The iPhone app and the web app are on `main`, and CI passed on commit `9d36656`.

## In progress

| Task | Branch | Who | Where it stands |
| --- | --- | --- | --- |
| Audit of the engine, the server and the interface | `claude/sharp-maxwell-ig09au` | Claude Code | Started 2026-12-27 |

## Next

1. The owner publishes the first release.
2. Ask the owner whether `tmp-simulator-check` can be deleted. It appears to be a temporary branch for running the app in a simulator, and it has one commit that is not in `main`.

## Good to know

- The iPhone app and the web app store their data separately and do not synchronize.
- A listing that disappears is not always gone. The rules in the [Track step](docs/pipeline.md#3-track) compensate for unreliable sites, so read them before simplifying that code.
- Two different listings merged by mistake are worse than a visible duplicate, so uncertain matches stay separate.
- Roomies works only in the iPhone app, because the site refuses requests from the web app.

## Log

**2026-12-26, Claude Code, `claude/youthful-allen-b9fidb`.** Added AGENTS.md, this file and a setting that makes Gemini CLI read AGENTS.md, so that different AI tools can share the work. No application code changed. `npm test` (51 tests) and `npm run build` passed. The live tests and the iPhone build were not run.
