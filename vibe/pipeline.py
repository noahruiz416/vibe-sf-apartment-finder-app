"""One refresh: fetch every source at once, store, then enrich."""

from __future__ import annotations

import asyncio
import logging
import re
from collections import defaultdict
from collections.abc import Callable
from contextlib import closing

from . import db as store
from .config import Settings
from .enrich import group_duplicates, location_facts, percentiles, price_comparison
from .geo import Neighborhoods, OpenData, PointGrid, geocode
from .http import Client
from .models import Listing
from .sources import SOURCES, Result, Source

log = logging.getLogger("vibe")
ENRICHED = [
    "group_id", "muni_m", "bart_m", "bart_name", "incidents", "incidents_pct",
    "median_price", "median_scope", "vs_median",
]  # fmt: skip


def active_sources(settings: Settings) -> list[Source]:
    return [s for s in SOURCES if s.name not in settings.disabled_sources and s.enabled(settings)]


async def _fetch(source: Source, client, settings, on_done) -> Result | Exception:
    try:
        return await source.fetch(client, settings)
    except Exception as error:  # one broken source must not stop the others
        log.warning("%s failed: %r", source.name, error)
        return error
    finally:
        on_done(source.name)


async def _locate(db, client, listings: list[Listing]) -> None:
    """Fill in coordinates for listings that only have a street address."""
    waiting = defaultdict(list)
    for item in listings:
        if item.lat is None and (item.address or "")[:1].isdigit():
            # "165 Turk St. and 249 Eddy St., San Francisco": use the first address
            street, _, rest = item.address.partition(",")
            waiting[f"{re.split(r' and |#', street)[0].strip()},{rest}"].append(item)
    known = {r["address"]: (r["lat"], r["lng"]) for r in db.execute("SELECT * FROM geocodes")}
    missing = [address for address in waiting if address not in known]
    if missing:
        try:
            found = await geocode(client, missing)
        except Exception as error:
            log.warning("geocoding failed, will retry next time: %r", error)
            found = {}
        found = {address: point or (None, None) for address, point in found.items()}
        with db:
            db.executemany(
                "INSERT OR REPLACE INTO geocodes VALUES (?, ?, ?)",
                [(address, *point) for address, point in found.items()],
            )
        known |= found
    for address, items in waiting.items():
        for item in items:
            item.lat, item.lng = known.get(address, (None, None))


def in_city(listings: list[Listing], hoods: Neighborhoods) -> list[Listing]:
    """Keep San Francisco listings and give them all the city's neighborhood names."""
    kept = []
    for item in listings:
        if item.lat is None or item.lng is None:
            item.lat = item.lng = None
            item.neighborhood = hoods.names.get((item.neighborhood or "").lower())
            if "san francisco" in (item.address or "").lower():
                kept.append(item)
            continue
        hood = hoods.find(item.lat, item.lng)
        if hood:
            item.neighborhood = hood
            kept.append(item)
    return kept


def enrich(db, stops: PointGrid, incidents: PointGrid) -> None:
    rows = [dict(r) for r in db.execute("SELECT * FROM listings WHERE active")]
    located = [r for r in rows if r["lat"] is not None]
    for row in located:
        row.update(location_facts(row["lat"], row["lng"], stops, incidents))
    ranks = percentiles([r["incidents"] for r in located])
    for row, rank in zip(located, ranks, strict=True):
        row["incidents_pct"] = rank
    if not incidents.cells:  # dataset unavailable: unknown, not zero
        for row in located:
            row["incidents"] = row["incidents_pct"] = None
    group_duplicates(rows)
    price_comparison(rows)
    db.executemany(
        f"UPDATE listings SET {', '.join(f'{c} = :{c}' for c in ENRICHED)} WHERE id = :id", rows
    )


async def _points(loader, name: str) -> PointGrid:
    try:
        return PointGrid(await loader())
    except Exception as error:
        log.warning("%s unavailable: %r", name, error)
        return PointGrid([])


async def refresh(
    settings: Settings, on_done: Callable[[str], None] = lambda name: None
) -> dict[str, str]:
    """Run a full refresh and return a one-line outcome per source.

    `on_done` is called with each source's name as soon as it has been fetched.
    """
    store.init(settings.db_path)
    sources = active_sources(settings)
    outcome = {}
    async with Client() as client:
        data = OpenData(client, settings.data_dir / "cache")
        hoods, stops, incidents, *results = await asyncio.gather(
            data.neighborhoods(),
            _points(data.muni_stops, "Muni stops"),
            _points(data.incidents, "police incidents"),
            *(_fetch(s, client, settings, on_done) for s in sources),
        )
        hoods = Neighborhoods(hoods)
        with closing(store.connect(settings.db_path)) as db:
            fetched = [r for r in results if isinstance(r, Result)]
            await _locate(db, client, [item for r in fetched for item in r.listings])
            for source, result in zip(sources, results, strict=True):
                if isinstance(result, Exception):
                    message = str(result) or type(result).__name__
                    with db:
                        store.record_run(db, source.name, False, 0, message)
                    outcome[source.name] = f"failed: {message}"
                    continue
                kept = in_city(result.listings, hoods)
                seen = store.now()
                message = "; ".join(result.warnings)
                with db:
                    store.upsert(db, kept, seen)
                    store.retire(db, source.name, seen, result.complete)
                    store.record_run(db, source.name, bool(kept), len(kept), message)
                dropped = len(result.listings) - len(kept)
                outcome[source.name] = f"{len(kept)} listings ({dropped} outside SF)" + (
                    f"; {message}" if message else ""
                )
            with db:
                enrich(db, stops, incidents)
    return outcome
