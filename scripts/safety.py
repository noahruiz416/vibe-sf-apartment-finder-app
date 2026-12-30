#!/usr/bin/env python3
"""Makes src/engine/bundled/safety.json: a safety score for each neighborhood of San Francisco.

Run `python scripts/safety.py`, for example twice a year. It asks the city for totals only, so it never downloads a
single report or survey answer. The score has four parts, each compared with the rest of the city:

  40%  how safe residents feel walking in their neighborhood by day and at night (City Survey)
  30%  police reports of violence in 12 months
  20%  police reports of theft and damage in 12 months
  10%  traffic crashes with injuries in 36 months

The weights are a judgment. Violence counts more than theft, and what residents say counts most, because many crimes
are never reported.
"""
import datetime
import json
import math
import pathlib
import urllib.parse
import urllib.request

DATA = "https://data.sf.gov/resource/"
OUT = pathlib.Path(__file__).resolve().parent.parent / "src/engine/bundled/safety.json"
WEIGHTS = {"feeling": 0.4, "violence": 0.3, "theft": 0.2, "traffic": 0.1}
VIOLENCE = ["Assault", "Robbery", "Homicide", "Rape", "Sex Offense", "Weapons Offense", "Weapons Carrying Etc"]
THEFT = ["Arson", "Burglary", "Larceny Theft", "Motor Vehicle Theft", "Motor Vehicle Theft?", "Malicious Mischief", "Vandalism"]
FEWEST_RESIDENTS = 1000  # parks have almost none, so they get no score
FEWEST_ANSWERS = 10  # in the survey. This also leaves out the Presidio, where federal police keep the reports.
PULL = 15  # a neighborhood starts with this many average answers, so that a few extreme ones cannot place it
SPREAD = 15  # points for one standard deviation. 50 is the average of the city.
STEPS = (35, 46, 55, 66)  # the lowest scores of levels 2 to 5


def ask(dataset, **query):
    url = f"{DATA}{dataset}?{urllib.parse.urlencode({'$' + key: value for key, value in query.items()})}"
    with urllib.request.urlopen(url, timeout=90) as reply:
        return json.load(reply)


def months_ago(day, months):
    total = day.year * 12 + day.month - 1 - months
    return datetime.date(total // 12, total % 12 + 1, 1)


def counts(dataset, date, start, end, extra=""):
    rows = ask(dataset, select="analysis_neighborhood as name,count(distinct {}) as n".format("incident_number" if dataset.startswith("wg3w") else "unique_id"),
               where=f"{date} >= '{start}' AND {date} < '{end}'{extra}", group="analysis_neighborhood", limit=100)
    return {r["name"]: int(r["n"]) for r in rows if r.get("name")}


def square_km(geometry):
    def ring(points):
        scale = math.cos(math.radians(37.76)) * 111.32 * 110.99
        return abs(sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(points, points[1:]))) / 2 * scale
    polygons = [geometry["coordinates"]] if geometry["type"] == "Polygon" else geometry["coordinates"]
    return sum(ring(p[0]) - sum(map(ring, p[1:])) for p in polygons)


def main():
    now = datetime.date.today().replace(day=1)
    areas = {f["properties"]["nhood"]: square_km(f["geometry"]) for f in ask("j2bu-swwd.geojson", limit=200)["features"]}
    year = int(ask("4qbq-hvtt.json", select="max(end_year) as year", where="geography='neighborhood'")[0]["year"])
    people = {r["geography_name"]: float(r["estimate"]) for r in ask(
        "4qbq-hvtt.json", select="geography_name,estimate", where=f"geography='neighborhood' AND demographic_category='all' AND end_year='{year}'", limit=100)
        if r.get("geography_name")}
    survey = int(ask("nufj-bfbw.json", select="max(year) as year", where="nhood IS NOT NULL")[0]["year"])
    said = {r["nhood"]: (int(r["n"]), (float(r["day"]) + float(r["night"])) / 2 / float(r["w"]), float(r["w"])) for r in ask(
        "nufj-bfbw.json", select="nhood,count(*) as n,sum(weight) as w,sum(weight*safe_day) as day,sum(weight*safe_night) as night",
        where=f"year='{survey}' AND safe_day IS NOT NULL AND safe_night IS NOT NULL", group="nhood", limit=100) if r.get("nhood")}
    reports = lambda kinds: counts("wg3w-h783.json", "incident_date", months_ago(now, 12), now,
                                   " AND report_type_code='II' AND incident_category in({})".format(",".join(f"'{k}'" for k in kinds)))
    found = {"violence": reports(VIOLENCE), "theft": reports(THEFT),
             "traffic": counts("ubvf-ztfx.json", "collision_date", months_ago(now, 37), months_ago(now, 1))}

    names = sorted(n for n in areas if people.get(n, 0) >= FEWEST_RESIDENTS and said.get(n, (0,))[0] >= FEWEST_ANSWERS)
    assert len(names) > 30, "the names of the neighborhoods no longer match"
    everyone = sum(people[n] for n in names)
    average = sum(r * w for _, r, w in said.values()) / sum(w for *_, w in said.values())

    def standard(values):
        """How far each value is from the city's average, where each resident counts the same."""
        mean = sum(values[n] * people[n] for n in names) / everyone
        deviation = math.sqrt(sum(people[n] * (values[n] - mean) ** 2 for n in names) / everyone)
        return {n: (values[n] - mean) / deviation for n in names}

    parts = {"feeling": standard({n: (said[n][1] - average) * said[n][0] / (said[n][0] + PULL) for n in names})}
    for part, number in found.items():
        # Per resident, a downtown full of visitors looks too bad. Per square kilometer, dense housing does. So take the middle.
        rate = standard({n: math.log((number.get(n, 0) + 1) / math.sqrt(people[n] * areas[n])) for n in names})
        parts[part] = {n: -value for n, value in rate.items()}
    points = lambda values: {n: max(1, min(99, round(50 + SPREAD * v))) for n, v in values.items()}
    total = points(standard({n: sum(WEIGHTS[p] * parts[p][n] for p in WEIGHTS) for n in names}))
    each = {p: points(v) for p, v in parts.items()}
    scores = {n: {"score": total[n], "level": 1 + sum(total[n] >= s for s in STEPS), **{p: each[p][n] for p in WEIGHTS}} for n in names}
    OUT.write_text(json.dumps({"survey": survey, "until": months_ago(now, 1).strftime("%Y-%m"), "neighborhoods": scores}, indent=1) + "\n")
    print(f"{len(scores)} neighborhoods, survey {survey}, population {year}")
    for name in sorted(scores, key=lambda n: scores[n]["score"]):
        print(f"{name:32}", scores[name], round(people[name]), f"{areas[name]:.1f} km2", *(f"{k} {v.get(name, 0)}" for k, v in found.items()), f"answers {said[name][0]}")


main()
