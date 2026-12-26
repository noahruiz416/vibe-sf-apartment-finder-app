"""San Francisco geography and the open data used to describe a location."""

from __future__ import annotations

import json
import math
import time
from collections import defaultdict
from datetime import UTC, datetime, timedelta
from pathlib import Path

OPEN_DATA = "https://data.sfgov.org/resource"
CENSUS = "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress"
INCIDENT_DAYS = 90
MILE = 1609.344

BART = [
    ("Embarcadero", 37.7929, -122.3971),
    ("Montgomery St", 37.7894, -122.4013),
    ("Powell St", 37.7844, -122.4080),
    ("Civic Center", 37.7796, -122.4139),
    ("16th St Mission", 37.7650, -122.4197),
    ("24th St Mission", 37.7524, -122.4185),
    ("Glen Park", 37.7331, -122.4338),
    ("Balboa Park", 37.7217, -122.4475),
]


def meters(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Flat-earth distance: accurate to well under 1% across a single city."""
    x = math.radians(lng2 - lng1) * math.cos(math.radians((lat1 + lat2) / 2))
    return 6_371_000 * math.hypot(x, math.radians(lat2 - lat1))


def _in_ring(lat: float, lng: float, ring: list) -> bool:
    inside = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1], strict=True):
        if (y1 > lat) != (y2 > lat) and lng < (x2 - x1) * (lat - y1) / (y2 - y1) + x1:
            inside = not inside
    return inside


class Neighborhoods:
    """Point-in-polygon lookup over the city's 41 analysis neighborhoods."""

    def __init__(self, geojson: dict):
        self.shapes = []
        for feature in geojson["features"]:
            geometry = feature["geometry"]
            polygons = geometry["coordinates"]
            if geometry["type"] == "Polygon":
                polygons = [polygons]
            for polygon in polygons:
                xs, ys = zip(*(p[:2] for p in polygon[0]), strict=True)
                box = (min(ys), max(ys), min(xs), max(xs))
                self.shapes.append((feature["properties"]["nhood"], box, polygon))

    def find(self, lat: float, lng: float) -> str | None:
        for name, (south, north, west, east), polygon in self.shapes:
            if south <= lat <= north and west <= lng <= east and _in_ring(lat, lng, polygon[0]):
                if not any(_in_ring(lat, lng, hole) for hole in polygon[1:]):
                    return name
        return None


class PointGrid:
    """Buckets points into ~500 m cells for quick nearest and radius queries."""

    CELL = 0.005

    def __init__(self, points: list[tuple[float, float]]):
        self.cells = defaultdict(list)
        for lat, lng in points:
            self.cells[self._key(lat, lng)].append((lat, lng))

    def _key(self, lat: float, lng: float) -> tuple[int, int]:
        return math.floor(lat / self.CELL), math.floor(lng / self.CELL)

    def distances(self, lat: float, lng: float) -> list[float]:
        """Distances to all points in the surrounding 3x3 cells (everything within ~440 m)."""
        row, col = self._key(lat, lng)
        return [
            meters(lat, lng, *point)
            for r in (row - 1, row, row + 1)
            for c in (col - 1, col, col + 1)
            for point in self.cells.get((r, c), ())
        ]


class OpenData:
    """Downloads city datasets and caches them under the (gitignored) data directory."""

    def __init__(self, client, cache: Path):
        self.client = client
        self.cache = cache
        cache.mkdir(parents=True, exist_ok=True)

    async def _cached(self, name: str, url: str, params: dict, max_age_days: float):
        path = self.cache / name
        if path.exists() and time.time() - path.stat().st_mtime < max_age_days * 86400:
            return json.loads(path.read_text())
        try:
            data = (await self.client.get(url, params=params)).json()
        except Exception:
            if path.exists():  # stale beats missing
                return json.loads(path.read_text())
            raise
        path.write_text(json.dumps(data))
        return data

    async def neighborhoods(self) -> dict:
        return await self._cached(
            "neighborhoods.geojson", f"{OPEN_DATA}/j2bu-swwd.geojson", {"$limit": 200}, 90
        )

    async def muni_stops(self) -> list[tuple[float, float]]:
        rows = await self._cached(
            "muni_stops.json",
            f"{OPEN_DATA}/i28k-bkz6.json",
            {"$select": "latitude,longitude", "$limit": 10000},
            30,
        )
        return [(float(r["latitude"]), float(r["longitude"])) for r in rows if "latitude" in r]

    async def incidents(self) -> list[tuple[float, float]]:
        since = (datetime.now(UTC) - timedelta(days=INCIDENT_DAYS)).date().isoformat()
        rows = await self._cached(
            "incidents.json",
            f"{OPEN_DATA}/wg3w-h783.json",
            {
                "$select": "latitude,longitude",
                "$where": f"incident_date >= '{since}' AND latitude IS NOT NULL "
                "AND report_type_code = 'II'",
                "$limit": 50000,
            },
            3,
        )
        return [(float(r["latitude"]), float(r["longitude"])) for r in rows]


async def geocode(client, address: str) -> tuple[float, float] | None:
    """US Census geocoder: free, no key. Only published listing addresses are sent."""
    params = {"address": address, "benchmark": "Public_AR_Current", "format": "json"}
    matches = (await client.get(CENSUS, params=params)).json()["result"]["addressMatches"]
    if not matches:
        return None
    point = matches[0]["coordinates"]
    return point["y"], point["x"]
