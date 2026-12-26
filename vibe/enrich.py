"""Adds context no single source has: transit, incidents, price comparison, duplicates."""

from __future__ import annotations

import bisect
import re
from collections import defaultdict
from statistics import median

from .geo import BART, PointGrid, meters

INCIDENT_RADIUS = 400
# Sites that list a building with one starting price per bedroom count.
BUILDING_SOURCES = {"apartmentlist", "avalonbay", "rentdotcom"}
MIN_SAMPLE = 8  # fewest comparable listings for a median worth showing
SUFFIXES = {
    "street": "st", "avenue": "ave", "boulevard": "blvd", "drive": "dr", "place": "pl",
    "court": "ct", "terrace": "ter", "road": "rd", "lane": "ln", "alley": "aly", "av": "ave",
}  # fmt: skip


def location_facts(lat, lng, stops: PointGrid, incidents: PointGrid) -> dict:
    nearest = min(BART, key=lambda s: meters(lat, lng, s[1], s[2]))
    stop = min(stops.distances(lat, lng), default=None)
    return {
        "muni_m": round(stop) if stop is not None else None,
        "bart_name": nearest[0],
        "bart_m": round(meters(lat, lng, nearest[1], nearest[2])),
        "incidents": sum(d <= INCIDENT_RADIUS for d in incidents.distances(lat, lng)),
    }


def percentiles(values: list[int]) -> list[int]:
    ordered = sorted(values)
    return [round(100 * bisect.bisect_left(ordered, v) / len(ordered)) for v in values]


def street_key(address: str | None) -> str | None:
    """'1660 Sutter Street # 302, San Francisco' -> '1660 sutter st'."""
    match = re.match(r"\s*(\d+)[a-z]?(?:-\d*[a-z]?)?\s+([^,#]+)", address or "", re.I)
    if not match:
        return None
    words = []
    for word in re.findall(r"[a-z0-9]+", match[2].lower()):
        if word in {"apt", "unit", "suite", "ste"}:
            break
        words.append(SUFFIXES.get(word, word))
        if len(words) > 1 and words[-1] in SUFFIXES.values():
            break
    return " ".join([match[1], *words])


def _exact_beds(row) -> float | None:
    return row["beds_min"] if row["beds_min"] == row["beds_max"] else None


def price_comparison(rows: list[dict]) -> None:
    """Compare each asking price with the median for the same type and bedroom count.

    Uses the neighborhood when it has enough listings, and the whole city otherwise.
    Income-restricted homes are left out on both sides.
    """
    groups = defaultdict(list)

    def key(row):
        beds = _exact_beds(row)
        if row["kind"] == "affordable" or not row["price_min"]:
            return None
        if beds is None and row["kind"] != "room":
            return None
        return row["kind"], beds

    counted = set()
    for row in rows:
        k = key(row)
        # The same home on several sites should count once.
        if k and (row["group_id"], k) not in counted:
            counted.add((row["group_id"], k))
            groups[k].append(row["price_min"])
            groups[(*k, row["neighborhood"])].append(row["price_min"])

    for row in rows:
        row.update(median_price=None, median_scope=None, vs_median=None)
        k = key(row)
        if not k:
            continue
        local, city = groups[(*k, row["neighborhood"])], groups[k]
        if row["neighborhood"] and len(local) >= MIN_SAMPLE:
            prices, scope = local, row["neighborhood"]
        elif len(city) >= MIN_SAMPLE:
            prices, scope = city, "San Francisco"
        else:
            continue
        middle = round(median(prices))
        row.update(
            median_price=middle,
            median_scope=scope,
            vs_median=round(row["price_min"] / middle - 1, 3),
        )


def _words(title: str) -> list[str]:
    return re.findall(r"\w+", title.lower())


def _same_home(a: dict, b: dict) -> bool:
    if a["kind"] != b["kind"] or (a["beds_min"], a["beds_max"]) != (b["beds_min"], b["beds_max"]):
        return False
    key_a, key_b = street_key(a["address"]), street_key(b["address"])
    if a["source"] != b["source"] and {a["source"], b["source"]} <= BUILDING_SOURCES:
        # Starting prices differ between portals because some add fees, so ignore them.
        return key_a is not None and key_a == key_b
    if not a["price_min"] or not b["price_min"]:
        return False
    close_price = abs(a["price_min"] - b["price_min"]) <= 0.02 * a["price_min"]
    if a["source"] == b["source"]:
        # Reposts: same words, same price. Otherwise they are separate units.
        return a["price_min"] == b["price_min"] and _words(a["title"]) == _words(b["title"])
    if key_a and key_b:
        return close_price and key_a == key_b
    if a["lat"] is None or b["lat"] is None or a["price_min"] != b["price_min"]:
        return False
    # Craigslist pins are approximate, so also require the exact price.
    return meters(a["lat"], a["lng"], b["lat"], b["lng"]) <= 60


def group_duplicates(rows: list[dict]) -> None:
    """Give listings for the same home a shared group_id, taken from the group's first member."""
    buckets = defaultdict(list)
    for row in sorted(rows, key=lambda r: (r["first_seen"], r["id"])):
        groups = buckets[(row["kind"], row["beds_min"])]
        for group in groups:
            matches = [_same_home(member, row) for member in group]
            # Two distinct posts on one site are two units, even if both match a third post.
            conflict = any(
                member["source"] == row["source"] and not match
                for member, match in zip(group, matches, strict=True)
            )
            if any(matches) and not conflict:
                group.append(row)
                break
        else:
            group = [row]
            groups.append(group)
        row["group_id"] = group[0]["id"]
