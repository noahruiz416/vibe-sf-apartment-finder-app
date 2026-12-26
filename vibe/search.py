"""Reads listings back out: merges duplicates into one home, then filters and sorts."""

from __future__ import annotations

import json
import re
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta

from .geo import MILE, meters

# Which copy of a duplicated home to show: closest to the landlord first.
PREFERENCE = [
    "dahlia", "appfolio", "avalonbay", "rentdotcom", "apartmentlist", "rentcast", "roomies",
    "spareroom", "craigslist",
]  # fmt: skip
FILL = ["address", "sqft", "baths", "pets", "image", "description", "available", "posted_at"]
FEATURES = {
    "laundry": r"in[- ]?unit (laundry|washer|w/?d)"
    r"|(laundry|washer.{0,12}dryer|w/d) in[- ]?(the )?unit"
    r"|in[- ]home (laundry|washer)",
    "parking": r"\b(parking|garage|carport)\b",
    "dishwasher": r"\bdish ?washer\b",
    "outdoor": r"\b(balcony|patio|private deck|backyard|terrace)\b",
    "furnished": r"(?<!un)(?<!not )\bfurnished\b",
}
LOW_PRICE = -0.5  # asking under half the typical rent deserves a warning


@dataclass
class Query:
    q: str = ""
    kinds: list[str] = field(default_factory=list)
    sources: list[str] = field(default_factory=list)
    neighborhoods: list[str] = field(default_factory=list)
    price_min: int | None = None
    price_max: int | None = None
    beds: list[int] = field(default_factory=list)  # 4 means "4 or more"
    baths_min: float | None = None
    pets: bool = False
    bart_max_m: int | None = None
    sqft_min: int | None = None
    max_age_days: int | None = None
    features: list[str] = field(default_factory=list)
    hide_low: bool = False
    view: str = "all"  # all | saved | hidden
    sort: str = "newest"
    near: tuple[float, float] | None = None


def _merge(members: list[dict], baseline: dict[str, str]) -> dict:
    members.sort(
        key=lambda r: (
            not r["active"],
            r["price_min"] is None,
            PREFERENCE.index(r["source"]),
            r["id"],
        )
    )
    home = dict(members[0])
    for other in members[1:]:
        for key in FILL:
            if home[key] is None:
                home[key] = other[key]
    home["amenities"] = json.loads(home["amenities"])
    home["active"] = any(r["active"] for r in members)
    home["pets"] = None if home["pets"] is None else bool(home["pets"])
    home["offers"] = [
        {"id": r["id"], "source": r["source"], "url": r["url"], "price": r["price_min"]}
        for r in members
    ]
    mark = next((r for r in members if r["status"] or r["mark_note"]), None)
    home["status"] = mark["status"] if mark else None
    home["mark_note"] = mark["mark_note"] if mark else ""
    # A source's first import says nothing about age, so only later arrivals get a date.
    first = min(r["first_seen"] for r in members)
    if not home["posted_at"] and first > baseline[home["source"]]:
        home["posted_at"] = first
    home["low_price"] = home["vs_median"] is not None and home["vs_median"] <= LOW_PRICE
    return home


def load_homes(db) -> list[dict]:
    baseline = dict(db.execute("SELECT source, min(first_seen) FROM listings GROUP BY source"))
    groups = defaultdict(list)
    rows = db.execute(
        """SELECT l.*, m.status, coalesce(m.note, '') AS mark_note
        FROM listings l LEFT JOIN marks m ON m.listing_id = l.id
        WHERE l.active OR m.status = 'saved'"""
    )
    for row in rows:
        groups[row["group_id"] or row["id"]].append(dict(row))
    return [_merge(members, baseline) for members in groups.values()]


def _date(value: str) -> datetime:
    parsed = datetime.fromisoformat(value)
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=UTC)


def new_since(db, moment: str) -> int:
    """Homes first seen since `moment`, not counting sources imported for the first time."""
    return db.execute(
        """SELECT count(DISTINCT group_id) FROM listings l WHERE active AND first_seen >= ?
        AND (SELECT min(first_seen) FROM listings WHERE source = l.source) < ?""",
        (moment, moment),
    ).fetchone()[0]


def _matches(home: dict, query: Query) -> bool:
    if query.view == "all":
        if home["status"] == "hidden" or not home["active"]:
            return False
    elif home["status"] != query.view:
        return False
    if query.kinds and home["kind"] not in query.kinds:
        return False
    if query.sources and not {o["source"] for o in home["offers"]} & set(query.sources):
        return False
    if query.neighborhoods and home["neighborhood"] not in query.neighborhoods:
        return False
    price = home["price_min"]
    if query.price_min is not None and (price is None or home["price_max"] < query.price_min):
        return False
    if query.price_max is not None and (price is None or price > query.price_max):
        return False
    if query.beds:
        low, high = home["beds_min"], home["beds_max"]
        if low is None:
            return False
        if not any(low <= b <= high or (b == 4 and high >= 4) for b in query.beds):
            return False
    if query.baths_min and (home["baths"] or 0) < query.baths_min:
        return False
    if query.pets and home["pets"] is not True:
        return False
    if query.bart_max_m and (home["bart_m"] is None or home["bart_m"] > query.bart_max_m):
        return False
    if query.sqft_min and (home["sqft"] or 0) < query.sqft_min:
        return False
    if query.hide_low and home["low_price"]:
        return False
    if query.max_age_days:
        oldest = datetime.now(UTC) - timedelta(days=query.max_age_days)
        if not home["posted_at"] or _date(home["posted_at"]) < oldest:
            return False
    if query.q or query.features:
        parts = [home["title"], home["address"], home["neighborhood"], home["description"]]
        text = ", ".join([p for p in parts if p] + home["amenities"]).lower()
        if not all(re.search(FEATURES[f], text) for f in query.features):
            return False
        if not all(word in text for word in query.q.lower().split()):
            return False
    return True


def search(homes: list[dict], query: Query) -> list[dict]:
    found = [h for h in homes if _matches(h, query)]
    for home in found:
        home["miles"] = None
        if query.near and home["lat"] is not None:
            home["miles"] = round(meters(*query.near, home["lat"], home["lng"]) / MILE, 1)
    key = {
        "newest": "posted_at",
        "price": "price_min",
        "price_desc": "price_min",
        "value": "vs_median",
        "distance": "miles",
    }[query.sort]
    known = [h for h in found if h[key] is not None]
    unknown = [h for h in found if h[key] is None]
    if query.sort == "value":  # suspiciously cheap listings are not good value
        unknown += [h for h in known if h["low_price"]]
        known = [h for h in known if not h["low_price"]]
    known.sort(key=lambda h: h[key], reverse=query.sort in {"newest", "price_desc"})
    return known + unknown
