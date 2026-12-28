# Vibe

[![Node.js 24+](https://img.shields.io/badge/node-24%2B-0f766e)](package.json)
[![TypeScript engine](https://img.shields.io/badge/engine-TypeScript-6d28d9)](src/engine)
[![Web and iPhone](https://img.shields.io/badge/platform-web%20%2B%20iPhone-59636e)](docs/user-guide.md)

**Find San Francisco apartments and track price changes across rental sites.**

Vibe groups posts for the same home into one listing. Compare nearby rents, check transit distances and save places to revisit. Your computer and iPhone each keep their own history.

![A refresh tracks rental posts and saves local history. Each search combines that history with filters and reviews to show one result per home.](docs/images/how-it-works.svg)

- [Quick start](#quick-start) · Run the web app or [install on iPhone](docs/user-guide.md#iphone-app).
- [How it works](#how-it-works) · Follow a listing through the [data pipeline](docs/pipeline.md).
- [Develop offline](#develop-offline) · Test a change with fictional homes or explore [agent integrations](docs/agents.md).

## Quick Start

Install **Node.js 24 or later**. If you already have a checkout, start at `npm ci` in the repository root.

```sh
git clone https://github.com/noahruiz416/vibe-sf-apartment-finder-app.git
cd vibe-sf-apartment-finder-app
npm ci
npm start
```

Open [localhost:8000](http://localhost:8000). The first refresh contacts rental sites and takes about a minute.
No API key is required. The server has no login, so keep it on loopback. To change the port, data folder,
mail server or optional RentCast key, copy [`.env.example`](.env.example) to `.env`.

### Try a local listing

Even if the rental sites are unavailable, select **+** (Add a listing) and paste this fictional example.

```text
Sunny sample apartment
$2600 1 bedroom
https://example.com/apt1
```

Check the rent and bedroom count, then select **Save**. Vibe clears the text search and opens **Saved**. Reload to confirm the listing stays on this computer. To remove the example, open it and delete the listing.

For iPhone, follow the [Xcode setup guide](docs/user-guide.md#iphone-app). Once installed, the app runs independently.

## How It Works

1. **Refresh the listings.** [Source adapters](src/engine/sources) convert posts into a shared format. The [refresh process](src/engine/refresh.ts) places them on the map and [tracks](src/engine/track.ts) prices across runs.
2. **Keep the history local.** [Storage](src/engine/storage.ts) saves JSON in the desktop data folder or the iPhone app’s private storage. The two copies do not sync.
3. **Display one home.** If two sites list the same apartment, the [engine](src/engine/index.ts) combines their details before applying [search filters](src/engine/search.ts). Changing the rent limit reruns that step without contacting rental sites.


## Develop offline

After `npm ci`, run the checks below without starting the app. Tests use fictional listings.

```sh
npm test
npm run build
```

To iterate on the interface, leave `npm start` running and run `npm run dev` in another terminal.
Open the local URL printed by Vite. Both processes use `VIBE_PORT` for the API. If port 8000 is busy,
set `VIBE_PORT=8001` in the root `.env` and restart both processes. If you use a shell variable, set it in both terminals.
Run `npm run test:live` only for source changes when requests to the real sites are permitted.

## Where to make a change

| Goal | Start here |
| --- | --- |
| Understand how posts become homes | [Pipeline diagram](docs/pipeline.md) and [refresh steps](src/engine/refresh.ts) |
| Change a filter or ranking | [Search engine](src/engine/search.ts), [filter defaults](src/engine/model.ts) and [fictional test cases](src/engine/engine.test.ts) |
| Add a permitted source | [Collector guide](docs/pipeline.md#adding-a-source) and [source adapters](src/engine/sources) |
| Edit the map or listing cards | [Components](src/components) and [client state](src/client) |
| Change scheduling, email or MCP | [Node server](server) and [agent guide](docs/agents.md) |

The [client API](src/client/api.ts) calls the engine directly on iPhone and via HTTP on desktop.
Keep Node dependencies in `server/` so the [engine](src/engine) stays portable.

## Scam detection

Treat the score as a warning. The model has no independent probability calibration and cannot verify ownership.
[How reviews affect the score](docs/user-guide.md#scam-detection)

## Terms of use

Check [source restrictions](docs/user-guide.md#terms-of-use) before collecting data. Keep Facebook, Reddit,
Zillow and [other restricted sites](docs/user-guide.md#facebook-reddit-and-zillow) on manual import.
Never commit real listings, `data/` or `.env`.

Licensing is pending a rights review. This repository does not yet grant an open-source license.
Existing third-party terms still apply. See the [contributor guide](.github/CONTRIBUTING.md) and
[security policy](.github/SECURITY.md).
