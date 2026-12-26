# Vibe

Vibe searches San Francisco rentals. It pulls listings from about 20 websites, merges the ones that
appear more than once, and shows them on a map. It runs as an iPhone app or as a web app on your
own computer.

For each home you can see how the rent compares with similar places in the neighborhood, how far it
is from Muni and BART, and how many police reports were filed nearby in the last 90 days. You can
save listings, hide them, add notes, and ask your own AI agents about them.

A search usually turns up around 2,300 homes.

## iPhone app

The app collects listings by itself, so your computer doesn't need to be on. To install it you need
a Mac with [Xcode](https://apps.apple.com/app/xcode/id497799835), Node 24 or newer, and a cable.

```sh
cd web
npm ci
npm run ios
npx cap open ios
```

The last command opens Xcode. Then:

1. Click **App** in the left sidebar and open **Signing & Capabilities**.
2. Choose your name under **Team**. A free Apple account works.
3. If Xcode says the bundle identifier is taken, change `app.vibe.apartments` to something of your own.
4. Plug in the iPhone, select it at the top of the window, and press Run.
5. The iPhone will ask you to turn on Developer Mode, under Settings > Privacy & Security. It may
   also ask you to trust yourself as the developer, under Settings > General > VPN & Device Management.

With a free Apple account the app stops opening after 7 days. Press Run in Xcode again to renew it;
your saved listings stay. A paid developer account extends that to a year.

After pulling new code, run `npm run ios` and press Run again.

## Web app

You need Python 3.11 and Node 24, or newer.

```sh
python3 -m venv .venv
.venv/bin/pip install -e .
(cd web && npm ci && npm run build)
.venv/bin/vibe serve
```

Open http://localhost:8000. The first search takes about 40 seconds.

The server only accepts connections from the computer it runs on, because it has no login. The
iPhone app and the web app keep separate data and don't sync.

## Daily updates

On a Mac or Linux computer, this collects listings every day at 7:00, whether or not Vibe is open:

```sh
.venv/bin/vibe schedule 07:00
```

It uses launchd on a Mac and cron on Linux. A Mac that is asleep at 7:00 runs the job when it
wakes. Output goes to `data/refresh.log`, and `vibe schedule --off` removes the job.

The iPhone app updates the first time you open it each day. iOS decides when an app may work in the
background and often doesn't allow it, so Vibe doesn't rely on that. You can turn on a daily
reminder in Settings.

Both versions also have a **Refresh listings** button.

## Agents

### Ask agents from Vibe

Add an agent in Settings, then press **Ask agents** above the list or on a single listing. If you
add several, they all answer the same question.

Vibe talks to anything with an OpenAI-style `POST /chat/completions` endpoint, which includes
Ollama, LM Studio, vLLM and most hosted models. For your own harness, accept this:

```json
{"model": "skeptic", "messages": [{"role": "system", "content": "..."}, {"role": "user", "content": "..."}], "stream": false}
```

and return this:

```json
{"choices": [{"message": {"role": "assistant", "content": "I would skip number 3."}}]}
```

Vibe puts the first 20 listings on your screen, with your notes, in the system message. That text goes to
whatever address you entered. Listings are written by strangers, so the prompt tells the agent not to
follow instructions inside them. That helps but isn't a guarantee, so be careful with an agent that
can send messages or run commands.

To reach an agent on your Mac from the iPhone:

- Use the Mac's local name, such as `http://my-mac.local:11434/v1`. It's under System Settings >
  General > Sharing.
- Put both on the same Wi-Fi, and allow local network access when the iPhone asks.
- Make the agent listen on the network and not just localhost. For Ollama, set `OLLAMA_HOST=0.0.0.0`.

API keys are stored unencrypted: in `data/agents.json` on a computer, readable only by your user, and
in the app's private storage on the iPhone.

### Let agents search Vibe

Vibe is also an [MCP](https://modelcontextprotocol.io) server with one read-only tool,
`search_listings`. It reads the web app's data, not the iPhone's. Install the extra package:

```sh
.venv/bin/pip install -e ".[mcp]"
```

Then add it to your harness, using the full path to this folder:

```json
{"mcpServers": {"vibe": {"command": "/path/to/vibe-sf-apartment-finder-app/.venv/bin/vibe", "args": ["mcp"]}}}
```

## Where listings come from

| Source | Listings |
| --- | --- |
| Craigslist | Apartments, sublets and rooms |
| 15 local property managers | Their AppFolio vacancy pages |
| Rent.com | Mostly larger buildings |
| Apartment List | Mostly larger buildings |
| AvalonBay | AvalonBay and Equity Residential buildings |
| Roomies | Rooms |
| SpareRoom | Rooms, without exact locations |
| DAHLIA | The city's income-restricted rentals |
| RentCast | Optional, web app only. Needs a free API key |

Neighborhoods, Muni stops and police reports come from [DataSF](https://datasf.org). The US Census
geocoder supplies coordinates for listings that only have an address.

Zillow, Apartments.com, HotPads, Trulia, Redfin, Realtor.com, Homes.com, RentCafe and Zumper block
automated access. Vibe doesn't try to get past that, so listings found only there are missing.

DAHLIA and RentCast offer public APIs. The other sources are read from their web pages, and some of
them, including Craigslist, restrict that in their terms. Vibe waits a second between requests to
a site and stops if the site refuses. It's built for one person's apartment search. Read the terms
before you host it or share it.

## Reading the numbers

- Rents are asking prices. For a large building, it's usually the cheapest unit of that size.
- "Typical" is the median of similar listings Vibe found, not of what people actually pay.
- Craigslist locations are approximate, so distances are too.
- Police reports are highest where the most people are, so downtown always looks bad.

## Settings

The web app works without any settings. To turn sources off, add a RentCast key or change how often
it refreshes, copy `.env.example` to `.env` and edit it.

## Working on the code

```sh
.venv/bin/pip install -e ".[dev,mcp]"
.venv/bin/pytest
.venv/bin/ruff check .
cd web
npm test
npm run test:live   # fetches the real sites
npm run dev         # needs `vibe serve` running
```

The Python code in `vibe/` serves the web app. The iPhone app can't run Python, so `web/src/engine/`
does the same work in TypeScript. If you change how a source is read, change it in both places.

To add a source, write a `fetch` function in `vibe/sources/` and `web/src/engine/sources/`, register
it in the `__init__.py` and `index.ts` there, and add its name to `PREFERENCE` in `search.py` and
`search.ts`. Tests use made-up listings. Please don't commit real ones.
