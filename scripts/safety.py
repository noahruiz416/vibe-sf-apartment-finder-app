#!/usr/bin/env python3
"""Makes src/engine/bundled/safety.json: a safety score for the neighborhoods of San Francisco and their smaller areas.

Run `python scripts/safety.py`, for example twice a year. It takes under a minute. It asks the city for totals only, so
it never downloads a single report, call or survey answer. docs/pipeline.md explains the score and cites the sources.
"""
import datetime
import json
import math
import pathlib
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

DATA = "https://data.sf.gov/resource/"
OUT = pathlib.Path(__file__).resolve().parent.parent / "src/engine/bundled/safety.json"
# The weights are a judgment. Violence counts more than theft, and no single source decides, because each misses something.
WEIGHTS = {"feeling": 0.35, "violence": 0.25, "calls": 0.15, "theft": 0.15, "traffic": 0.1}
VIOLENCE = ["Assault", "Robbery", "Homicide", "Rape", "Sex Offense", "Weapons Offense", "Weapons Carrying Etc"]
THEFT = ["Arson", "Burglary", "Larceny Theft", "Motor Vehicle Theft", "Motor Vehicle Theft?", "Malicious Mischief", "Vandalism"]
# Calls from the public. Domestic violence is left out: it is sensitive, and it says little about the street.
CALLS = ["ASSAULT / BATTERY", "AGG ASSAULT / ADW", "FIGHT NO WEAPON", "FIGHT W/WEAPONS", "PERSON W/KNIFE", "PERSON W/GUN",
         "SHOTS FIRED", "SHOOTING", "STABBING", "ROBBERY", "STRONGARM ROBBERY", "THREATS / HARASSMENT"]
FEWEST_RESIDENTS = 1000  # parks have almost none, so they get no score
FEWEST_ANSWERS = 10  # with fewer, the score does without the survey and is marked as limited
FEDERAL = {"Presidio"}  # federal police keep the reports, so the city's count is far too low
PULL = 15  # a neighborhood starts with this many average answers, so that a few extreme ones cannot place it
SPREAD = 15  # points for one standard deviation. 50 is the average of the city.
STEPS = (35, 46, 55, 66)  # the lowest scores of levels 2 to 5

# A grid of squares of about 100 meters. Most incidents are placed at a crossing, which is often the border of two areas,
# so each one is spread over its surroundings.
SOUTH, WEST, LAT, LNG, ROWS, COLS = 37.7, -122.52, 0.0009, 0.00114, 152, 144
SQUARE = 0.0100  # square kilometers
BLUR = 1.5  # squares


def ask(dataset, **query):
    url = f"{DATA}{dataset}?{urllib.parse.urlencode({'$' + key: value for key, value in query.items()})}"
    with urllib.request.urlopen(url, timeout=90) as reply:
        return json.load(reply)


def quoted(names):
    return ",".join(f"'{name}'" for name in names)


def month(day, ago):
    total = day.year * 12 + day.month - 1 - ago
    return datetime.date(total // 12, total % 12 + 1, 1)


def places(dataset, where, *columns):
    """How many incidents each point of the map has."""
    rows = ask(dataset, select=",".join(columns) + ",count(*) as n", where=where, group=",".join(columns), limit=50000)
    assert 100 < len(rows) < 50000, dataset
    for row in rows:
        if len(columns) == 1:
            if columns[0] in row:
                lng, lat = row[columns[0]]["coordinates"]
                yield lat, lng, int(row["n"])
        elif columns[0] in row:
            yield float(row[columns[0]]), float(row[columns[1]]), int(row["n"])


def blur(grid):
    reach = math.ceil(3 * BLUR)
    weights = [math.exp(-(d * d) / (2 * BLUR * BLUR)) for d in range(-reach, reach + 1)]
    weights = [w / sum(weights) for w in weights]
    for step, count, others in ((1, COLS, ROWS), (COLS, ROWS, COLS)):
        new = [0.0] * len(grid)
        for other in range(others):
            start = other * (COLS if step == 1 else 1)
            for i in range(count):
                value = grid[start + i * step]
                if value:
                    for d, w in enumerate(weights, i - reach):
                        if 0 <= d < count:
                            new[start + d * step] += value * w
        grid = new
    return grid


def shapes(features, key):
    for feature in features:
        name, geometry = feature["properties"].get(key), feature["geometry"]
        if name and geometry:
            for rings in [geometry["coordinates"]] if geometry["type"] == "Polygon" else geometry["coordinates"]:
                xs, ys = zip(*(p[:2] for p in rings[0]))
                yield name, rings, (min(xs), max(xs), min(ys), max(ys))


def squares(features, key):
    """The name of the place at the middle of each square."""
    names = [None] * (ROWS * COLS)
    for name, rings, (west, east, south, north) in shapes(features, key):
        for r in range(max(0, int((south - SOUTH) / LAT)), min(ROWS, int((north - SOUTH) / LAT) + 1)):
            y = SOUTH + (r + 0.5) * LAT
            crossings = sorted(x1 + (y - y1) * (x2 - x1) / (y2 - y1) for ring in rings
                               for (x1, y1), (x2, y2) in zip(ring, ring[1:]) if (y1 > y) != (y2 > y))
            for left, right in zip(crossings[::2], crossings[1::2]):
                for c in range(max(0, math.ceil((left - WEST) / LNG - 0.5)), min(COLS, math.ceil((right - WEST) / LNG - 0.5))):
                    names[r * COLS + c] = name
    return names


def main():
    now = datetime.date.today().replace(day=1)
    year, end = month(now, 12), f"< '{now}'"
    survey = int(ask("nufj-bfbw.json", select="max(year) as year", where="nhood IS NOT NULL")[0]["year"])
    census = int(ask("4qbq-hvtt.json", select="max(end_year) as year", where="geography='neighborhood'")[0]["year"])
    reports = f"incident_date >= '{year}' AND incident_date {end} AND report_type_code='II' AND incident_category in"
    with ThreadPoolExecutor(4) as pool:
        run = lambda *args, **query: pool.submit(ask, *args, **query)
        hoods, areas = run("j2bu-swwd.geojson", limit=200), run("gfpk-269f.geojson", limit=500)
        people = run("4qbq-hvtt.json", select="geography_name,estimate", where=f"geography='neighborhood' AND demographic_category='all' AND end_year='{census}'", limit=100)
        said = run("nufj-bfbw.json", select="nhood,count(*) as n,sum(weight) as w,sum(weight*safe_day) as day,sum(weight*safe_night) as night",
                   where=f"year='{survey}' AND safe_day IS NOT NULL AND safe_night IS NOT NULL", group="nhood", limit=100)
        found = {part: pool.submit(lambda *args: list(places(*args)), *args) for part, args in {
            "violence": ("wg3w-h783.json", f"{reports}({quoted(VIOLENCE)})", "latitude", "longitude"),
            "theft": ("wg3w-h783.json", f"{reports}({quoted(THEFT)})", "latitude", "longitude"),
            "calls": ("2zdj-bwza.json", f"received_datetime >= '{year}' AND received_datetime {end} AND onview_flag='N' AND call_type_final_desc in({quoted(CALLS)})", "intersection_point"),
            "traffic": ("ubvf-ztfx.json", f"collision_date >= '{month(now, 37)}' AND collision_date < '{month(now, 1)}'", "tb_latitude", "tb_longitude"),
        }.items()}
    hoods, areas = (squares(f.result()["features"], key) for f, key in ((hoods, "nhood"), (areas, "name")))
    people = {r["geography_name"]: float(r["estimate"]) for r in people.result() if r.get("geography_name")}
    said = {r["nhood"]: (int(r["n"]), (float(r["day"]) + float(r["night"])) / 2, float(r["w"])) for r in said.result() if r.get("nhood")}
    average = sum(total for _, total, _ in said.values()) / sum(w for *_, w in said.values())

    names = sorted(n for n in set(hoods) - {None} if people.get(n, 0) >= FEWEST_RESIDENTS and n not in FEDERAL)
    assert len(names) > 30, "the names of the neighborhoods no longer match"
    size = {n: hoods.count(n) * SQUARE for n in names}
    crowd = {n: people[n] / size[n] for n in names}

    # Water has no incidents, so divide by the share of land around each square.
    land = blur([float(name is not None) for name in hoods])
    density = {}
    for part, points in found.items():
        grid = [0.0] * (ROWS * COLS)
        for lat, lng, n in points.result():
            r, c = int((lat - SOUTH) / LAT), int((lng - WEST) / LNG)
            if 0 <= r < ROWS and 0 <= c < COLS:
                grid[r * COLS + c] += n
        density[part] = [value / max(share, 0.3) / SQUARE for value, share in zip(blur(grid), land)]

    # A smaller area belongs to the neighborhood that covers most of it, and shares its residents and survey answers.
    inside, parent = {}, {}
    for i, (area, hood) in enumerate(zip(areas, hoods)):
        if area and hood:
            inside.setdefault(area, {}).setdefault(hood, []).append(i)
    for area, by in inside.items():
        parent[area] = max(by, key=lambda h: len(by[h]))
    cells = {("neighborhoods", n): [i for i, h in enumerate(hoods) if h == n] for n in names}
    cells |= {("areas", a): [i for by in inside[a].values() for i in by] for a in sorted(parent) if parent[a] in names}
    # Per resident, a downtown full of visitors looks too bad. Per square kilometer, dense housing does. So take the middle.
    rate = {part: {place: math.log((sum(grid[i] for i in where) / len(where) + 1) / math.sqrt(crowd[place[1] if place[0] == "neighborhoods" else parent[place[1]]]))
                   for place, where in cells.items()} for part, grid in density.items()}
    rate["feeling"] = {}
    for kind, name in cells:
        answers, total, weight = said.get(name if kind == "neighborhoods" else parent[name], (0, 0, 1))
        rate["feeling"][kind, name] = (average - total / weight) * answers / (answers + PULL) if answers >= FEWEST_ANSWERS else None

    def scale(values):
        """Turns values into distances from the city's average, where each resident counts the same and more is safer."""
        known = [n for n in names if values["neighborhoods", n] is not None]
        everyone = sum(people[n] for n in known)
        mean = sum(people[n] * values["neighborhoods", n] for n in known) / everyone
        deviation = math.sqrt(sum(people[n] * (values["neighborhoods", n] - mean) ** 2 for n in known) / everyone)
        return {place: None if v is None else (mean - v) / deviation for place, v in values.items()}

    parts = {part: scale(rate[part]) for part in WEIGHTS}
    mixed = {}
    for place in cells:
        known = [p for p in WEIGHTS if parts[p][place] is not None]
        mixed[place] = -sum(WEIGHTS[p] * parts[p][place] for p in known) / sum(WEIGHTS[p] for p in known)
    points = lambda v: None if v is None else max(1, min(99, round(50 + SPREAD * v)))
    result = {"survey": survey, "from": year.strftime("%Y-%m"), "until": month(now, 1).strftime("%Y-%m"), "neighborhoods": {}, "areas": {}}
    for place, value in scale(mixed).items():
        score = points(value)
        result[place[0]][place[1]] = {"score": score, "level": 1 + sum(score >= s for s in STEPS), **{p: points(parts[p][place]) for p in WEIGHTS}}
    for area, by in result["areas"].items():
        # Too little is known about these to tell their areas apart
        if by["feeling"] is None:
            result["areas"][area] = result["neighborhoods"][parent[area]]
    OUT.write_text(json.dumps(result, separators=(",", ":")).replace("},", "},\n") + "\n")

    print(f"survey {survey}, population {census}, {len(names)} neighborhoods, {len(result['areas'])} smaller areas")
    for part, points_ in found.items():
        print(part, sum(n for *_, n in points_.result()))
    for name in sorted(names, key=lambda n: result["neighborhoods"][n]["score"]):
        smaller = sorted((s["score"], a) for a, s in result["areas"].items() if parent[a] == name)
        print(f"{name:31}", *result["neighborhoods"][name].values(), "|", ", ".join(f"{a} {s}" for s, a in smaller))


main()
