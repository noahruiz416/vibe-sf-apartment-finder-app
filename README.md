# Vibe

A San Francisco apartment search that runs on your own computer. It collects rentals from
several sites, merges the duplicates, and puts them on one map with context the listings leave out.

- **One card per home.** The same flat on Craigslist and a manager's site appears once, with both links.
- **Is the price fair?** Each rent is compared with the median for its type and size in that
  neighborhood. Prices under half the median get a warning.
- **What's around it.** Distance to the nearest Muni stop and BART station, distance to a place you
  choose, and recent police incident reports nearby.
- **Filters that matter.** Rent, bedrooms, size, date posted, type, neighborhood, in-unit laundry,
  parking, pets, BART distance and more. Filters live in the URL, so you can bookmark a search.
- **Your shortlist.** Save, hide and write notes. They stay in a local database.

## Run it

Needs Python 3.11+ and Node 22+.

```sh
python3 -m venv .venv
.venv/bin/pip install -e .
(cd web && npm ci && npm run build)
.venv/bin/vibe serve
```

Open http://localhost:8000. The first run collects listings in under a minute.

**Refreshing:** press **Refresh listings** at any time. It shows progress, then how many homes are
new. The app also refreshes itself every 6 hours while it is running, and `vibe refresh` does the
same from the command line.

No keys are needed. To change settings or add a RentCast key, copy `.env.example` to `.env`.

## Sources

| Source | What it adds | How it is read |
| --- | --- | --- |
| Craigslist | Apartments, sublets, rooms | JSON behind its search page |
| Local property managers | Smaller landlords | Public AppFolio vacancy pages |
| Rent.com | Larger buildings | Data embedded in search pages |
| Apartment List | Larger buildings, amenities | Cards on search pages |
| AvalonBay and Equity | Prices from two big landlords | Data embedded in AvalonBay's city page |
| Roomies | Rooms | schema.org data in search pages |
| SpareRoom | Rooms (no exact locations) | Search pages |
| DAHLIA | Income-restricted city rentals | City of San Francisco API |
| RentCast (optional) | MLS and other listings | Official API, needs a free key |

Neighborhoods, Muni stops and incident reports come from [DataSF](https://datasf.org). Addresses
without coordinates are looked up with the US Census geocoder.

**Not included:** Zillow, Apartments.com, HotPads, Trulia, Redfin, Realtor.com, Homes.com,
RentCafe and Zumper block automated access, and Vibe does not try to get around that. Many of their
buildings also appear on the sites above.

**Before you share or host this:** only DAHLIA and RentCast are offered as APIs. The others are read
from public pages, and some sites, Craigslist included, restrict automated collection in their terms.
Vibe identifies itself, waits between requests and stops when refused. It is meant for one person's
own search. Check each site's terms, and turn off any source with `VIBE_DISABLED_SOURCES`.

## Good to know

- Rents are asking prices. A building's price is usually its cheapest unit of that size.
- Craigslist pins are approximate, so distances are too.
- Incident counts follow foot traffic, so downtown always looks high. They are not a safety score.
- The server only accepts connections from your own computer, because it has no login.

## Development

```sh
.venv/bin/pip install -e ".[dev]"
.venv/bin/pytest
.venv/bin/ruff check .
(cd web && npm run dev)   # hot reload; needs `vibe serve` running too
```

To add a source, write `vibe/sources/<name>.py` with an async `fetch(client, settings)` that returns
a `Result` of `Listing`s, register it in `vibe/sources/__init__.py`, and add it to `PREFERENCE` in
`vibe/search.py`. Test fixtures are invented: please keep real listings out of the repository.
