# Vibe · San Francisco apartment finder

[User guide](docs/user-guide.md) · [Data pipeline](docs/pipeline.md) · [Agent integrations](docs/agents.md) · [Contributing](.github/CONTRIBUTING.md)

Vibe combines rental posts for the same home into one map listing. Compare asking rents with nearby homes,
check distances to transit, and follow price changes on saved apartments.

The React interface and TypeScript search engine run on your computer or directly on an iPhone through
Capacitor. Each installation keeps its own listings, notes and reviews. They do not sync.

## Run locally

With **Node.js 24 or later**, run these commands from the repository root.

```sh
npm ci
npm start
```

Open [localhost:8000](http://localhost:8000). The first refresh contacts rental sites and takes about a minute.
No API key is required. The server has no login, so keep it on loopback. To change the port, data folder,
mail server or optional RentCast key, copy [`.env.example`](.env.example) to `.env`.

For iPhone, follow the [Xcode setup guide](docs/user-guide.md#iphone-app). Once installed, the app runs independently.

## Develop offline

After `npm ci`, run the checks below without starting the app. Tests use fictional listings.

```sh
npm test
npm run build
```

To iterate on the interface, leave `npm start` running and run `npm run dev` in another terminal.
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
