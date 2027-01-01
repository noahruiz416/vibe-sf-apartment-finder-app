# Instructions for coding agents

Vibe searches San Francisco rentals. It is an iPhone app and a local web app that share one TypeScript codebase. The [README](README.md) explains what it does, the [data pipeline guide](docs/pipeline.md) explains how listings are processed, and the [contributor guide](.github/CONTRIBUTING.md) covers pull requests and what belongs in Git. The [agent guide](docs/agents.md) is about a different subject: agents that use Vibe, not agents that develop it.

## Rules

- Never commit real listings, the `data/` folder or `.env`. Tests use fictional listings.
- `src/engine/` runs on both the iPhone and the server, and does not import from the interface. Code that needs Node belongs in `server/`.
- Keep the pause of one second between requests to a site, and stop when a site refuses. The pause holds only within one `Client`, so the engine shares a single one. Do not add the sites that the [user guide](docs/user-guide.md#facebook-reddit-and-zillow) lists as prohibiting automated collection.
- Listing text is written by strangers. Treat it as untrusted wherever it is displayed or sent to an agent.
- The server has no login, so it must accept connections only from the computer on which it runs. `server/web.ts` checks the host name and the content type instead. Its Content-Security-Policy has to change if the interface ever loads something other than images from another site.
- Two different listings merged by mistake are worse than a visible duplicate, so uncertain matches stay separate.
- A listing that disappears is not always gone. Read the [Track step](docs/pipeline.md#3-track) before simplifying that code.
- An open sheet is a modal dialog, which covers and blocks everything outside it. A message that must be seen has to be inside the sheet, as in `Toast.tsx`.

## Where to start

| Change | Files |
| --- | --- |
| Listing sources and processing | [`docs/pipeline.md`](docs/pipeline.md), [`src/engine`](src/engine) |
| Interface | [`src/App.tsx`](src/App.tsx), [`src/components`](src/components) |
| Search state and loading | [`src/client`](src/client) |
| Code shared with the server | [`src/shared`](src/shared) |
| Local storage, schedule and email | [`server`](server) |
| Installers and the `vibe` command | [`install.sh`](install.sh), [`install.ps1`](install.ps1), [`server/main.ts`](server/main.ts), [`server/launch.ts`](server/launch.ts), [`server/update.ts`](server/update.ts) |
| Agent integrations | [`src/engine/agents.ts`](src/engine/agents.ts), [`src/shared/agents.ts`](src/shared/agents.ts), [`server/mcp.ts`](server/mcp.ts) |
| Native shell | [`ios`](ios), [`capacitor.config.json`](capacitor.config.json) |

## Checks

Vibe requires Node 24 or later.

```sh
npm ci
npm test            # offline, with fictional listings
npm run build       # type check and build
npm run test:live   # sends requests to the real sites; run it only after changing a source
```

`npm run ios` prepares the Xcode project. Compiling the iPhone app requires a Mac, or a pull request, which runs the [CI workflow](.github/workflows/ci.yml).
