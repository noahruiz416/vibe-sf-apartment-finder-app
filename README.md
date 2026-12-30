# Vibe

[![Node 24+](https://img.shields.io/badge/node-24%2B-0f766e)](package.json)
[![TypeScript 7](https://img.shields.io/badge/typescript-7-6d28d9)](package.json)
[![iOS 16+](https://img.shields.io/badge/iOS-16%2B-59636e)](docs/user-guide.md#iphone-app)

Vibe is a simple web app for finding rentals in San Francisco. Vibe aggregates data from multiple sources and allows you to view relevant, save and analyze listings.

The [web app](#quick-start) runs on your computer. The [iPhone app](docs/user-guide.md#iphone-app) can refresh listings on its own. Each device keeps its own history, saved homes and notes.

## Quick start

One command installs everything and opens Vibe in your browser. You don't need Git, Node.js or a password. The first run contacts rental sites, so check the [source terms](docs/user-guide.md#terms-of-use) before starting.

**Mac or Linux:** open **Terminal**, paste this line and press Return.

```sh
curl -fsSL https://raw.githubusercontent.com/noahruiz416/vibe-sf-apartment-finder-app/main/install.sh | sh
```

**Windows 10 or 11:** open **PowerShell**, paste this line and press Enter.

```powershell
irm https://raw.githubusercontent.com/noahruiz416/vibe-sf-apartment-finder-app/main/install.ps1 | iex
```

Setup takes a few minutes. After that, open a new terminal window at any time and type:

```sh
vibe
```

You can close the terminal while you use Vibe. To stop it, choose **Settings > Stop Vibe** or type `vibe stop`. To get the newest version, type `vibe update`. If your copy does not know that command yet, run the install line again. Your saved homes and notes stay. See [where your data is](docs/user-guide.md#save-stop-update-or-remove-vibe).

### Run from a clone

To work on the code, install Node.js 24 or later and run these commands.

```sh
git clone https://github.com/noahruiz416/vibe-sf-apartment-finder-app.git
cd vibe-sf-apartment-finder-app
npm ci
npm start
```

Open [localhost:8000](http://localhost:8000). The first refresh usually takes about a minute. You don't need an API key. Press Ctrl+C to stop the server.

The server has no login. Keep it on loopback. If port 8000 is busy, copy [`.env.example`](.env.example) to `.env`, set `VIBE_PORT=8001` and restart. Open [localhost:8001](http://localhost:8001).

### Try a local listing

You can save a place even if a rental site is down. Select **+** and paste this fictional post.

```text
Sunny sample apartment
$2600 1 bedroom
https://example.com/apt1
```

Check that Vibe found $2,600 and one bedroom. Select **Save**. The new listing appears in **Saved** and stays there after a reload. Open it and choose **Delete** to remove the example.

### Narrow a search

Try a one-bedroom near BART with a rent ceiling. If that leaves too few homes, remove just the distance limit below the sort menu. **Reset** clears all filters and keeps your search words, sort order and current view.

[Price history](docs/user-guide.md#price-history) · [Email alerts](docs/user-guide.md#email-alerts) · [Import from a link](docs/user-guide.md#facebook-reddit-and-zillow)

## How it works

![The desktop server and iPhone app each run the same search engine against local listing history.](docs/images/how-it-works.svg)

A [refresh](src/engine/refresh.ts) reads new posts and compares them with the last run. Vibe keeps the [price history](src/engine/track.ts) even when a post disappears. Changing a filter searches the saved listings locally. The [pipeline guide](docs/pipeline.md) explains how Vibe decides whether two posts describe the same home.

## Develop offline

After `npm ci`, run the tests and build without starting the server. The tests use fictional listings.

```sh
npm test
npm run build
```

For live interface changes, run `npm start` in one terminal and `npm run dev` in another. Open the URL Vite prints. Both processes read `VIBE_PORT` from the root `.env`. If you set it in the shell, set it in both terminals. The API server contacts rental sites.

Run `npm run test:live` only when you've changed a source and have permission to query it.

## Where to make a change

| Task | Files |
| --- | --- |
| Change filtering or ranking | [Search](src/engine/search.ts), [defaults](src/engine/model.ts), [filter labels](src/client/filterOptions.ts), [tests](src/engine/engine.test.ts) |
| Change a listing card or map | [Components](src/components), [client state](src/client) |
| Add a permitted source | [Collector guide](docs/pipeline.md#adding-a-source), [source adapters](src/engine/sources) |
| Work on email, scheduling or MCP | [Node server](server), [agent guide](docs/agents.md) |

The [client](src/client/api.ts) calls the engine directly on iPhone and over HTTP on desktop. Keep Node dependencies in `server/` so the same engine runs on both.

## Scam detection

A low score can't verify ownership. Inspect the home and confirm who can rent it to you before paying. The [scoring guide](docs/user-guide.md#scam-detection) explains the signals and how your reviews affect them.

## License and terms of use

Use [manual import](docs/user-guide.md#facebook-reddit-and-zillow) for Facebook, Reddit, Zillow and other restricted sites. Never commit real listings, `data/` or `.env`.

Vibe is available under the [MIT License](LICENSE). The license covers the code, not the [map and timetable data](src/engine/bundled/NOTICE.md), the listings or the rental sites, whose [terms](docs/user-guide.md#terms-of-use) still apply. See [Contributing](.github/CONTRIBUTING.md) and [Security](.github/SECURITY.md).
