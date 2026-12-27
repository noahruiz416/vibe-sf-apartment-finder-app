# Handoff

The current state of this repository, for the next person or agent. [AGENTS.md](AGENTS.md) explains when to read and update it.

**Updated:** 2026-12-27

## State

The iPhone app and the web app are on `main`, and CI passed on commit `dbcc938`. The branch `claude/sharp-maxwell-ig09au` holds the fixes of an audit and waits for review. The iPhone build and the live tests have not run on it.

## In progress

| Task | Branch | Who | Where it stands |
| --- | --- | --- | --- |
| None | | | |

## Next

1. Review `claude/sharp-maxwell-ig09au` and open a pull request, which also compiles the iPhone app.
2. The owner publishes the first release.
3. Ask the owner whether `tmp-simulator-check` can be deleted. It appears to be a temporary branch for running the app in a simulator, and it has one commit that is not in `main`.
4. Decide what "stops if the site refuses" in the README means for HTTP 429. The client in `http.ts` waits 4 and then 16 seconds and tries twice more, while 401 and 403 end the search at once.
5. Decide whether a refresh may start again every 10 minutes when more than half of the sites failed. The web app does this so that a lost connection recovers quickly, but it also applies when the sites refuse.

## Good to know

- The iPhone app and the web app store their data separately and do not synchronize.
- A listing that disappears is not always gone. The rules in the [Track step](docs/pipeline.md#3-track) compensate for unreliable sites, so read them before simplifying that code.
- Two different listings merged by mistake are worse than a visible duplicate, so uncertain matches stay separate.
- The pause between requests to a site holds only within one `Client`, so the engine shares a single one. Do not create another for the same sites.
- An open sheet is a modal dialog, which covers and blocks everything outside it. A message that must be seen has to be inside the sheet, as in `Toast.tsx`.
- `server/web.ts` replaces a login with checks on the host name and the content type, and `web.test.ts` covers them. Its Content-Security-Policy has to change if the interface ever loads something other than images from another site.
- Roomies works only in the iPhone app, because the site refuses requests from the web app.

## Log

**2026-12-27, Claude Code, `claude/sharp-maxwell-ig09au`.** Audited the engine, the server and the interface, and fixed what could be reproduced. Engine: titles such as "Available May 1 - 2 bedroom" were read as short stays, weekly prices and short stays lowered the typical rent, "not furnished" and "no parking" matched their filters, homes opened during a refresh skipped the one-second pause, and listing text could close the block that marks it as untrusted for agents. Web app: photo hosts received the search in the referrer, errors were hidden behind an open listing, and a note was lost if the page closed right after typing. `npm test` (63 tests), `npm run build` and a Playwright check on phone and desktop sizes with fictional listings passed. The live tests were not run, because no source changed, and the iPhone build was not run.

**2026-12-26, Claude Code, `claude/youthful-allen-b9fidb`.** Added AGENTS.md, this file and a setting that makes Gemini CLI read AGENTS.md, so that different AI tools can share the work. No application code changed. `npm test` (51 tests) and `npm run build` passed. The live tests and the iPhone build were not run.
