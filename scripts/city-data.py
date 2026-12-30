"""Makes the two files in src/engine/bundled: weekday timetables and places such as cafes and parks.

Vibe ships them so that commutes and amenities need no request, and nobody learns where you work.
Run it again when a timetable changes. It needs Python 3.10 or later and one package:

    pip install osmium
    python scripts/city-data.py [folder for the downloads]
"""
import csv
import datetime as dt
import io
import json
import sys
import tempfile
import urllib.request
import zipfile
from collections import Counter, defaultdict
from math import cos, hypot, radians
from pathlib import Path

import osmium

FEEDS = {
    "Muni": "https://muni-gtfs.apps.sfmta.com/data/muni_gtfs-current.zip",
    "BART": "https://www.bart.gov/dev/schedules/google_transit.zip",
    "Caltrain": "https://data.trilliumtransit.com/gtfs/caltrain-ca-us/caltrain-ca-us.zip",
}
MAP = "https://download.bbbike.org/osm/bbbike/SanFrancisco/SanFrancisco.osm.pbf"
OUT = Path(__file__).resolve().parent.parent / "src/engine/bundled"
FROM, TO = 7 * 60, 10 * 60  # a weekday morning, in minutes after midnight

SOUTH, NORTH, WEST, EAST = 37.695, 37.835, -122.525, -122.353
KINDS = {
    "park": {("leisure", "park")},
    "playground": {("leisure", "playground")},
    "grocery": {("shop", "supermarket"), ("shop", "greengrocer")},
    "corner": {("shop", "convenience")},
    "cafe": {("amenity", "cafe")},
    "restaurant": {("amenity", "restaurant"), ("amenity", "fast_food")},
    "bar": {("amenity", "bar"), ("amenity", "pub")},
    "pharmacy": {("amenity", "pharmacy")},
    "gym": {("leisure", "fitness_centre"), ("leisure", "sports_centre")},
    "laundry": {("shop", "laundry")},
    "library": {("amenity", "library")},
}


def fetch(url, folder):
    path = folder / url.rsplit("/", 1)[1]
    if not path.exists():
        request = urllib.request.Request(url, headers={"User-Agent": "VibeApartmentFinder/0.1"})
        with urllib.request.urlopen(request, timeout=120) as reply:
            path.write_bytes(reply.read())
    return path


def table(feed, name):
    if f"{name}.txt" not in feed.namelist():
        return
    with feed.open(f"{name}.txt") as raw:
        yield from csv.DictReader(io.TextIOWrapper(raw, "utf-8-sig"), skipinitialspace=True)


def services(feed, day):
    """The timetables that apply on a day."""
    date, weekday = day.strftime("%Y%m%d"), day.strftime("%A").lower()
    active = {r["service_id"] for r in table(feed, "calendar") if r[weekday] == "1" and r["start_date"] <= date <= r["end_date"]}
    changes = [r for r in table(feed, "calendar_dates") if r["date"] == date]
    added = {r["service_id"] for r in changes if r["exception_type"] == "1"}
    removed = {r["service_id"] for r in changes if r["exception_type"] == "2"}
    return (active | added) - removed, bool(changes)


def ordinary_day(feeds):
    """The first Tuesday, Wednesday or Thursday that every agency covers with its normal timetable."""
    for ahead in range(60):
        day = dt.date.today() + dt.timedelta(ahead)
        if day.weekday() in (1, 2, 3) and all(found and not changed for found, changed in (services(f, day) for f in feeds.values())):
            return day
    raise SystemExit("The timetables have no weekday in common. Try again after the agencies update them.")


def minutes(text):
    h, m, s = map(int, text.split(":"))
    return h * 60 + m + s / 60


def patterns(agency, feed, day):
    """Every sequence of stops, with the number of departures in the morning and the average minutes to each stop."""
    active, _ = services(feed, day)
    trips = {r["trip_id"]: r["route_id"] for r in table(feed, "trips") if r["service_id"] in active}
    routes = {r["route_id"]: r["route_short_name"].strip() if agency == "Muni" else agency for r in table(feed, "routes")}
    stops, parent = {}, {}
    for r in table(feed, "stops"):
        if r["stop_lat"]:
            stops[r["stop_id"]] = (round(float(r["stop_lat"]), 5), round(float(r["stop_lon"]), 5))
        parent[r["stop_id"]] = r.get("parent_station") or r["stop_id"]
    calls = defaultdict(list)
    for r in table(feed, "stop_times"):
        if r["trip_id"] in trips and r["departure_time"]:
            calls[r["trip_id"]].append((int(r["stop_sequence"]), parent[r["stop_id"]], minutes(r["arrival_time"]), minutes(r["departure_time"])))
    found = defaultdict(list)
    for trip, rows in calls.items():
        rows.sort()
        middle = rows[len(rows) // 2][3]
        if len(rows) > 1 and FROM <= middle < TO:
            start = rows[0][3]
            found[routes[trips[trip]], tuple(r[1] for r in rows)].append([0] + [r[2] - start for r in rows[1:]])
    lines = [({name}, seq, len(times), [sum(t) / len(times) for t in zip(*times)]) for (name, seq), times in found.items()]
    return lines, stops


def shared(lines):
    """Lines that run together are one line that comes more often, so add the parts of the city where they do."""
    at = defaultdict(lambda: defaultdict(list))
    for i, (_, seq, _, _) in enumerate(lines):
        for j, stop in enumerate(seq):
            at[stop][i].append(j)
    runs = set()
    for i, (_, a, _, _) in enumerate(lines):
        others = {k for stop in a for k in at[stop]}
        for k in others:
            b = lines[k][1]
            where = {stop: j for j, stop in enumerate(b)}
            j = 0
            while j < len(a):
                n = 0
                if a[j] in where:
                    while j + n < len(a) and where[a[j]] + n < len(b) and a[j + n] == b[where[a[j]] + n]:
                        n += 1
                if n > 1:
                    runs.add(a[j:j + n])
                j += max(n, 1)
    result = []
    for run in runs | {seq for _, seq, _, _ in lines}:
        members = []
        for k in set.intersection(*(set(at[s]) for s in run)):
            names, seq, trips, times = lines[k]
            for j in at[run[0]][k]:
                if seq[j:j + len(run)] == run:
                    members.append((names, trips, [t - times[j] for t in times[j:j + len(run)]]))
                    break
        trips = sum(m[1] for m in members)
        names = Counter()
        for m in members:
            for name in m[0]:
                names[name] += m[1]
        result.append(([n for n, _ in names.most_common(3)], run, trips, [sum(m[1] * m[2][i] for m in members) / trips for i in range(len(run))]))
    # A part is only worth keeping if it comes clearly more often than every line that contains it.
    whole = {seq for _, seq, _, _ in lines}
    best = {}
    for _, seq, trips, _ in result:
        for i in range(len(seq) - 1):
            pair = seq[i], seq[i + 1]
            if seq in whole:
                best[pair] = max(best.get(pair, 0), trips)
    return [r for r in result if r[1] in whole or r[2] >= 1.2 * max(best.get((r[1][i], r[1][i + 1]), 0) for i in range(len(r[1]) - 1))]


def transit(folder):
    feeds = {name: zipfile.ZipFile(fetch(url, folder)) for name, url in FEEDS.items()}
    day = ordinary_day(feeds)
    stops, number, lines = [], {}, []
    for agency, feed in feeds.items():
        found, places = patterns(agency, feed, day)
        for names, seq, trips, times in shared(found):
            for s in seq:
                if (agency, s) not in number:
                    number[agency, s] = len(stops)
                    stops.append(places[s])
            clock = [round(t * 2) for t in times]  # half minutes
            lines.append([" or ".join(sorted(names)), round((TO - FROM) / trips, 1), [number[agency, s] for s in seq], [b - a for a, b in zip(clock, clock[1:])]])
    lines.sort(key=lambda line: (line[0], line[2]))
    return {"day": day.isoformat(), "stops": [round(v * 1e5) for s in stops for v in s], "lines": lines}


def meters(a, b):
    return 111_195 * hypot((b[1] - a[1]) * cos(radians(a[0])), b[0] - a[0])


def outline(points):
    """A point about every 60 m along the edge, because the middle of Golden Gate Park is far from its entrances."""
    kept = [points[0]]
    for a, b in zip(points, points[1:]):
        steps = max(1, round(meters(a, b) / 60))
        for i in range(1, steps + 1):
            p = (a[0] + (b[0] - a[0]) * i / steps, a[1] + (b[1] - a[1]) * i / steps)
            if meters(kept[-1], p) >= 50:
                kept.append(p)
    return kept


def places(folder):
    found = {kind: {} for kind in KINDS}

    def add(tags, points):
        name = tags.get("name", "").strip()
        points = [p for p in points if SOUTH <= p[0] <= NORTH and WEST <= p[1] <= EAST]
        if not name or not points or tags.get("access") in ("private", "no"):
            return
        for kind, wanted in KINDS.items():
            if any(tags.get(k) == v for k, v in wanted):
                if kind != "park":
                    points = [(sum(p[0] for p in points) / len(points), sum(p[1] for p in points) / len(points))]
                spot = name.lower(), round(points[0][0], 3), round(points[0][1], 3)  # one place can be drawn twice
                found[kind].setdefault(spot, [name[:60], *(round(v * 1e5) for p in points for v in p)])

    keys = osmium.filter.KeyFilter("amenity", "shop", "leisure")
    for o in osmium.FileProcessor(str(fetch(MAP, folder))).with_locations().with_areas().with_filter(keys):
        if o.is_node():
            add(o.tags, [(o.location.lat, o.location.lon)])
        elif o.is_area():
            for ring in o.outer_rings():
                points = [(n.lat, n.lon) for n in ring if n.location.valid()]
                if points:
                    add(o.tags, outline(points) if o.tags.get("leisure") == "park" else points[1:] or points)
    return {"day": dt.date.today().isoformat(), "kinds": {kind: sorted(rows.values()) for kind, rows in found.items()}}


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as temporary:
        folder = Path(sys.argv[1] if len(sys.argv) > 1 else temporary)
        for name, data in (("transit", transit(folder)), ("places", places(folder))):
            path = OUT / f"{name}.json"
            path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
            print(path.name, f"{path.stat().st_size / 1000:.0f} KB,", data["day"])
