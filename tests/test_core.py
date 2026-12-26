import asyncio
from contextlib import closing
from datetime import UTC, datetime, timedelta

import httpx
import pytest

from vibe import api, enrich, geo, pipeline, search
from vibe import db as store
from vibe.config import Settings
from vibe.http import Client
from vibe.models import Listing, to_int
from vibe.sources import Result, Source

SQUARE = {
    "features": [
        {
            "properties": {"nhood": "Testville"},
            "geometry": {
                "type": "MultiPolygon",
                "coordinates": [
                    [
                        [[-122.5, 37.7], [-122.3, 37.7], [-122.3, 37.9], [-122.5, 37.9],
                         [-122.5, 37.7]],
                        [[-122.41, 37.79], [-122.39, 37.79], [-122.39, 37.81], [-122.41, 37.81],
                         [-122.41, 37.79]],
                    ]
                ],
            },
        }
    ]
}  # fmt: skip


def make(source="craigslist", external_id="1", **kw) -> Listing:
    base = dict(
        url="https://example.com/1",
        title="Flat",
        price_min=3000,
        beds_min=1,
        lat=37.75,
        lng=-122.45,
    )
    return Listing(source=source, external_id=external_id, **{**base, **kw})


@pytest.fixture
def path(tmp_path):
    path = tmp_path / "vibe.db"
    store.init(path)
    return path


def save(path, listings, seen="2030-01-01T00:00:00+00:00"):
    with closing(store.connect(path)) as db, db:
        store.upsert(db, listings, seen)
        pipeline.enrich(db, geo.PointGrid([]), geo.PointGrid([]))


def homes(path, **kw):
    with closing(store.connect(path)) as db:
        return search.search(search.load_homes(db), search.Query(**kw))


def test_model_rejects_unsafe_links_and_placeholder_prices():
    with pytest.raises(ValueError):
        make(url="javascript:alert(1)")
    assert make(image="javascript:alert(1)").image is None
    assert make(price_min=1).price_min is None
    assert to_int("$2,500 - $3,000") == 2500 and to_int("call") is None


def test_neighborhood_lookup_handles_holes():
    hoods = geo.Neighborhoods(SQUARE)
    assert hoods.find(37.75, -122.45) == "Testville"
    assert hoods.find(37.80, -122.40) is None  # inside the hole
    assert hoods.find(37.30, -121.90) is None


def test_distance():
    # Embarcadero to Montgomery St is roughly 540 m
    assert geo.meters(37.7929, -122.3971, 37.7894, -122.4013) == pytest.approx(537, abs=10)


@pytest.mark.parametrize(
    ("a", "b"),
    [
        ("1660 Sutter Street # 302, San Francisco, CA", "1660 Sutter St, San Francisco"),
        ("4424 Fulton Street - 8, San Francisco", "4424 Fulton St Apt 2"),
        ("2165A Filbert Street", "2165 Filbert St."),
    ],
)
def test_street_key(a, b):
    assert enrich.street_key(a) == enrich.street_key(b) is not None


def test_duplicates_merge_across_sources_but_units_stay_separate(path):
    save(
        path,
        [
            make("craigslist", "1", title="Great flat"),
            make("appfolio", "2", address="9 Example Street #1, San Francisco", sqft=700),
            make("rentdotcom", "3", address="9 Example St, San Francisco", price_min=3040),
            make("craigslist", "4", title="Another unit, same building"),
            make("craigslist", "5", title="Big flat", price_min=4000),
            make("craigslist", "6", title="**BIG flat!", price_min=4000),
        ],
    )
    found = homes(path)
    groups = sorted(sorted(o["source"] for o in h["offers"]) for h in found)
    assert groups == [["appfolio", "craigslist", "rentdotcom"], ["craigslist"], ["craigslist"] * 2]
    merged = next(h for h in found if len(h["offers"]) > 1)
    assert merged["source"] == "appfolio" and merged["sqft"] == 700


def test_price_comparison_ignores_affordable_and_needs_a_sample(path):
    normal = [make("rentdotcom", str(i), title=str(i), price_min=3000 + i) for i in range(9)]
    cheap = make("rentdotcom", "cheap", title="cheap", price_min=1000)
    affordable = make("dahlia", "a", kind="affordable", price_min=1100)
    save(path, [*normal, cheap, affordable, make("rentdotcom", "3bd", beds_min=3)])
    by_id = {h["id"]: h for h in homes(path)}
    assert by_id["rentdotcom:cheap"]["low_price"] is True
    assert by_id["rentdotcom:4"]["low_price"] is False
    assert by_id["dahlia:a"]["vs_median"] is None
    assert by_id["rentdotcom:3bd"]["vs_median"] is None
    # Suspiciously cheap listings never lead the value sort.
    assert homes(path, sort="value")[0]["id"] != "rentdotcom:cheap"


def test_filters(path):
    save(
        path,
        [
            make(external_id="studio", beds_min=0, price_min=2000, title="Studio by the park"),
            make(external_id="two", beds_min=2, price_min=4000, title="Two bed", pets=True),
            make(external_id="five", beds_min=5, price_min=9000, title="Mansion"),
            make(external_id="unknown", beds_min=None, price_min=None, title="Call for price"),
        ],
    )
    ids = lambda **kw: {h["external_id"] for h in homes(path, **kw)}  # noqa: E731
    assert ids(beds=[0]) == {"studio"} and ids(beds=[4]) == {"five"}
    assert ids(beds=[0, 2]) == {"studio", "two"}
    assert ids(price_max=4000) == {"studio", "two"} and ids(price_min=4000) == {"two", "five"}
    assert ids(pets=True) == {"two"} and ids(q="park studio") == {"studio"}
    assert [h["external_id"] for h in homes(path, sort="price")][-1] == "unknown"


def test_upsert_keeps_first_seen_and_tracks_price_drops(path):
    save(path, [make(price_min=3000)], "2030-01-01T00:00:00+00:00")
    save(path, [make(price_min=2800)], "2030-01-02T00:00:00+00:00")
    [home] = homes(path)
    assert home["first_seen"].startswith("2030-01-01")
    assert (home["price_min"], home["previous_price"]) == (2800, 3000)


def test_retire(path):
    old, new = "2030-01-01T00:00:00+00:00", "2030-01-02T00:00:00+00:00"
    listings = [make(external_id=str(i), title=str(i)) for i in range(4)]

    def active_after(seen_again, complete, now=new):
        with closing(store.connect(path)) as db, db:
            db.execute("DELETE FROM listings")
            store.upsert(db, listings, old)
            store.upsert(db, seen_again, now)
            store.retire(db, "craigslist", now, complete)
            return db.execute("SELECT sum(active) FROM listings").fetchone()[0]

    assert active_after(listings[:3], complete=True) == 3
    assert active_after(listings[:3], complete=False) == 4
    assert active_after(listings[:1], complete=True) == 4  # looks like a broken parser
    later = (datetime.fromisoformat(old) + timedelta(days=6)).isoformat()
    assert active_after(listings[:3], complete=False, now=later) == 3


def test_refresh_isolates_failures_and_drops_other_cities(tmp_path, monkeypatch):
    async def good(client, settings):
        return Result([make(), make(external_id="sj", lat=37.3, lng=-121.9)])

    async def bad(client, settings):
        raise RuntimeError("layout changed")

    async def hoods(self):
        return SQUARE

    async def points(self):
        return [(37.7501, -122.45)]

    monkeypatch.setattr(
        pipeline, "SOURCES", [Source("craigslist", "C", good), Source("dahlia", "D", bad)]
    )
    monkeypatch.setattr(geo.OpenData, "neighborhoods", hoods)
    monkeypatch.setattr(geo.OpenData, "muni_stops", points)
    monkeypatch.setattr(geo.OpenData, "incidents", points)
    outcome = asyncio.run(pipeline.refresh(Settings(data_dir=tmp_path)))
    assert outcome["craigslist"].startswith("1 listings") and "failed" in outcome["dahlia"]
    [home] = homes(tmp_path / "vibe.db")
    assert home["neighborhood"] == "Testville" and home["muni_m"] == 11 and home["incidents"] == 1


@pytest.fixture
def client(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient

    monkeypatch.setattr(api, "settings", Settings(data_dir=tmp_path, refresh_hours=0))
    with TestClient(api.app) as client:
        yield client


def test_api_marks_apply_to_every_copy_of_a_home(client):
    path = api.settings.db_path
    save(path, [make("craigslist", "1"), make("appfolio", "2")])
    listing = client.get("/api/listings").json()["listings"][0]
    assert len(listing["offers"]) == 2
    assert client.put(f"/api/marks/{listing['id']}", json={"status": "hidden"}).is_success
    assert client.get("/api/listings").json()["total"] == 0
    assert client.get("/api/listings?view=hidden").json()["total"] == 1
    # Marking through the other copy replaces the first mark.
    body = {"status": "saved", "note": "tour"}
    assert client.put("/api/marks/craigslist:1", json=body).is_success
    [home] = client.get("/api/listings?view=saved").json()["listings"]
    assert (home["status"], home["mark_note"]) == ("saved", "tour")
    assert client.put("/api/marks/nope", json=body).status_code == 404


def test_api_guards(client):
    assert client.get("/api/meta", headers={"Host": "evil.example"}).status_code == 400
    assert client.get("/api/listings?sort=nope").status_code == 422
    with closing(store.connect(api.settings.db_path)) as db, db:
        store.record_run(db, "craigslist", True, 1, "")
    assert client.post("/api/refresh").status_code == 429
    meta = client.get("/api/meta").json()
    assert meta["last_refresh"] <= datetime.now(UTC).isoformat()
    assert {s["name"]: s["enabled"] for s in meta["sources"]}["rentcast"] is False


def test_building_portals_merge_even_when_starting_prices_differ(path):
    where = {"address": "5 Example Street, San Francisco"}
    save(
        path,
        [
            make("rentdotcom", "a", price_min=4000, **where),
            make("apartmentlist", "b", price_min=None, lat=None, lng=None, **where),
            make("avalonbay", "c", price_min=4300, **where),
            make("apartmentlist", "d", price_min=None, beds_min=2, **where),
        ],
    )
    found = homes(path, sort="price")
    assert [len(h["offers"]) for h in found] == [3, 1]
    assert found[0]["price_min"] == 4300  # AvalonBay is the landlord, so its price leads


def test_feature_age_and_size_filters(path):
    recent = (datetime.now(UTC) - timedelta(hours=5)).isoformat()
    save(
        path,
        [
            make(external_id="a", title="In-unit laundry!", sqft=900, posted_at=recent),
            make(external_id="b", title="Unfurnished, garage", posted_at="2020-01-01T00:00:00Z"),
            make(external_id="c", title="Furnished", amenities=["Washer/Dryer in unit", "Patio"]),
        ],
    )
    ids = lambda **kw: {h["external_id"] for h in homes(path, **kw)}  # noqa: E731
    assert ids(features=["laundry"]) == {"a", "c"}
    assert ids(features=["furnished"]) == {"c"} and ids(features=["parking"]) == {"b"}
    assert ids(features=["laundry", "outdoor"]) == {"c"}
    assert ids(max_age_days=1) == {"a"} and ids(sqft_min=800) == {"a"}


def test_new_since_ignores_a_sources_first_import(path):
    save(path, [make(external_id="old")], "2030-01-01T00:00:00+00:00")
    new = [make(external_id="new", price_min=5000), make("roomies", "first", kind="room")]
    save(path, new, "2030-01-02T00:00:00+00:00")
    with closing(store.connect(path)) as db:
        assert search.new_since(db, "2030-01-02T00:00:00+00:00") == 1


def test_batch_geocoding_is_one_request_and_remembers_misses(path):
    calls = []

    def handler(request):
        calls.append(request.content.decode())
        return httpx.Response(
            200, text='"0","x","Match","Exact","X","-122.45,37.75","1","L"\n"1","y","No_Match"\n'
        )

    def items():
        return [
            make(external_id="1", address="1 A St # 4, San Francisco, CA 94110", lat=None),
            make(external_id="2", address="2 Nowhere, San Francisco, CA 94110", lat=None),
            make(external_id="3", address="Mission, San Francisco", lat=None),
        ]

    async def go():
        async with Client(delay=0, transport=httpx.MockTransport(handler)) as client:
            with closing(store.connect(path)) as db:
                for _ in range(2):
                    batch = items()
                    await pipeline._locate(db, client, batch)
        return [i.lat for i in batch]

    assert asyncio.run(go()) == [37.75, None, None]
    assert len(calls) == 1 and "0,1 A St,San Francisco,CA,94110" in calls[0]
