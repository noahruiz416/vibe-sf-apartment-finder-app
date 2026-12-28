# Handoff

The current state of this repository, for the next person or agent. [AGENTS.md](../AGENTS.md) explains when to read and update it.

**Updated:** 2026-12-28

## State

The iPhone and web apps are on `main`, including the audit fixes merged in pull request 2.

## In progress

| Task | Branch | Who | Where it stands |
| --- | --- | --- | --- |
| None | | | |

## Next

1. Review the source terms and rights to the code before publication. Confirm a private reporting channel.
2. The owner publishes the first release.
3. Ask the owner whether `tmp-simulator-check` can be deleted. It appears to be a temporary branch for running the app in a simulator, and it has one commit that is not in `main`.
## Good to know

- The iPhone app and the web app store their data separately and do not synchronize.
- A listing that disappears is not always gone. The rules in the [Track step](../docs/pipeline.md#3-track) compensate for unreliable sites, so read them before simplifying that code.
- Two different listings merged by mistake are worse than a visible duplicate, so uncertain matches stay separate.
- The pause between requests to a site holds only within one `Client`, so the engine shares a single one. Do not create another for the same sites.
- An open sheet is a modal dialog, which covers and blocks everything outside it. A message that must be seen has to be inside the sheet, as in `Toast.tsx`.
- `server/web.ts` replaces a login with checks on the host name and the content type, and `web.test.ts` covers them. Its Content-Security-Policy has to change if the interface ever loads something other than images from another site.
- Roomies works only in the iPhone app, because the site refuses requests from the web app.

## Log

**2026-12-28, Codex, `codex/refactor`.** Moved filter links and listing requests out of the main component. All 69 offline tests and the client and server builds passed. Live sources and native iOS were not tested.

**2026-12-28, Codex, `codex/organize-docs`.** Moved the contributor guide and security policy into `.github/` to keep the root clear. Checked links and staged files.

**2026-12-28, Codex, `codex/agent-map`.** Grouped the handoff, writing guide and coding map in `agents/` so each task can start with the relevant files. Checked local links and staged files.

**2026-12-28, Codex, `codex/open-source-readiness`.** Added an optional commit hook, automated checks for ignored files and credentials and guidance on generated files. The temporary index tests and workflow lint passed. This change did not run live data collection.

**2026-12-28, Codex, `codex/open-source-readiness`.** Added contributor checks, reporting instructions and a pull request form. CI no longer saves checkout credentials. All 68 offline tests and the build passed. The production dependency audit reported no known vulnerabilities. Live requests and the iPhone build were not tested.

**2026-12-27, Claude Code, `claude/sharp-maxwell-ig09au`.** Closed three gaps that the review left open. After a site refuses any request with HTTP 401, 403 or 429, it now gets no more requests in that search, since Vibe previously went on to open its listings. The results found before the refusal are kept and a message above the list names the site. Additionally, "Open house Jan 3 - 4" no longer counts as a short stay, and "parking not included" no longer matches the parking filter. The same applies to laundry and "furnished: no". However, "not included, but available for $200" still matches, because the feature is offered. `npm test` (68 tests) and `npm run build` passed. The live tests and the iPhone build were not run.

**2026-12-27, Claude Code, `claude/sharp-maxwell-ig09au`.** Added WRITING_STYLE.md and a line in AGENTS.md that asks agents to follow it, since the owner wants all text in the repository to read in their own voice. After this, a few sentences in the README, the docs and this file were reworded without changing any facts. Most of the text already fit the guide and was left as it is. `npm test` (67 tests) and `npm run build` passed.

**2026-12-27, Claude Code, `claude/sharp-maxwell-ig09au`.** Reviewed the audit below and corrected what it left. The README says that Vibe stops when a site refuses, but HTTP 429 was tried three times and the web app started a refresh every 10 minutes if more than half of the sites refused. Both are fixed, while lost connections are still tried again soon. The short-stay check read "Jan 1 - 6 mo lease" and "May 1 - 2nd floor" as short stays and had stopped recognizing "Dec 20 - Jan 2 room", and the parking filter dropped "with or without parking". A regular expression that iOS before 16.4 cannot parse was also replaced. `npm test` (67 tests) and `npm run build` passed. In Chromium, photos, map tiles, saves and the agent chat worked in the production build and the dev server, pages of other origins and a rebound host name could not change data, and 630 random steps through the sheets and the browser history found no fault. The live tests were not run, because no request or parsing code of a source changed, and the iPhone build was not run.

**2026-12-27, Claude Code, `claude/sharp-maxwell-ig09au`.** Audited the engine, the server and the interface, then fixed what could be reproduced. In the engine, titles such as "Available May 1 - 2 bedroom" were read as short stays, weekly prices and short stays lowered the typical rent, "not furnished" and "no parking" matched their filters, homes opened during a refresh skipped the one-second pause, and listing text could close the block that marks it as untrusted for agents. In the web app, photo hosts received the search in the referrer, errors were hidden behind an open listing, and a note was lost if the page closed right after typing. `npm test` (63 tests), `npm run build` and a Playwright check on phone and desktop sizes with fictional listings passed. The live tests were not run, because no source changed, and the iPhone build was not run.

**2026-12-26, Claude Code, `claude/youthful-allen-b9fidb`.** Added AGENTS.md, this file and a setting that makes Gemini CLI read AGENTS.md, so that different AI tools can share the work. No application code changed. `npm test` (51 tests) and `npm run build` passed. The live tests and the iPhone build were not run.
