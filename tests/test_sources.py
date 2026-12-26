"""Parser tests. All fixtures are invented; no real listings are stored in this repo."""

import asyncio
import json
from datetime import UTC, datetime

import httpx
import pytest

from vibe.config import Settings
from vibe.http import Blocked, Client
from vibe.sources import (
    apartmentlist,
    appfolio,
    avalonbay,
    craigslist,
    dahlia,
    rentcast,
    rentdotcom,
    roomies,
    spareroom,
)

DECODE = {
    "minPostingId": 8_000_000_000,
    "minPostedDate": 1_700_000_000,
    "neighborhoods": [0, "nob hill"],
}
POST = [
    123, 60, 1, 2500, "1:4:1~37.79~-122.41", "thumb", [13, "abcUUID"], [4, "3:00x0x_img_1"],
    [6, "sunny-flat"], [10, "$2,500"], "Sunny flat", [5, 1, 650],
]  # fmt: skip


def run(fetch, handler, settings=None):
    async def go():
        async with Client(delay=0, transport=httpx.MockTransport(handler)) as client:
            return await fetch(client, settings or Settings())

    return asyncio.run(go())


def test_craigslist():
    item = craigslist.parse(POST, DECODE, "apartment")
    assert item.id == "craigslist:8000000123"
    assert item.url == "https://www.craigslist.org/view/d/sunny-flat/abcUUID"
    assert (item.title, item.price_min, item.beds_min, item.sqft) == ("Sunny flat", 2500, 1, 650)
    assert (item.lat, item.lng, item.neighborhood) == (37.79, -122.41, "nob hill")
    assert item.image == "https://images.craigslist.org/00x0x_img_1_600x450.jpg"
    assert item.posted_at == datetime.fromtimestamp(1_700_000_060, UTC).isoformat()


def test_craigslist_sparse_post():
    post = [5, 1, 18, -1, "1:1~37.7~-122.4", "t", [13, "u"], [6, "room"], "Room"]
    item = craigslist.parse(post, DECODE, "room")
    assert item.price_min is None and item.image is None and item.neighborhood is None


def test_craigslist_reports_truncated_results():
    page = {"data": {"items": [POST], "decode": DECODE, "totalResultCount": 900}}
    assert run(craigslist.fetch, lambda r: httpx.Response(200, json=page)).complete is False


def test_dahlia_keeps_only_open_rentals():
    raw = {
        "Id": "a1", "Name": "Example House", "Tenure": "New rental", "Status": "Active",
        "Listing_Type": "Standard Lottery", "Building_Street_Address": "1 Example St",
        "Building_Zip_Code": "94103", "Application_Due_Date": "2030-01-01T01:00:00.000+0000",
        "unitSummaries": {
            "reserved": None,
            "general": [
                {"unitType": "Studio", "minMonthlyRent": 1500.0, "absoluteMaxIncome": 5000},
                {"unitType": "2 BR", "minPercentIncome": 30},
            ],
        },
    }  # fmt: skip
    now = datetime(2029, 1, 1, tzinfo=UTC)
    studio, two = dahlia.parse(raw, now)
    assert (studio.beds_min, studio.price_min, two.beds_min) == (0, 1500, 2)
    assert "up to $5,000/mo" in studio.note and "30% of income" in two.note
    assert dahlia.parse({**raw, "Tenure": "Resale"}, now) is None
    assert dahlia.parse(raw, datetime(2031, 1, 1, tzinfo=UTC)) is None


APPFOLIO = """
<script>var m = [{"latitude":37.78,"longitude":-122.42,"detail_page_url":"/listings/detail/u-1"}]
</script>
<div class="listing-item js-listing-item">
  <img class="js-listing-image" data-original="https://img.example/1.jpg">
  <div class="js-listing-blurb-rent">$3,100</div>
  <span class="js-listing-blurb-bed-bath">2 bd / 1.5 ba</span>
  <h2 class="js-listing-title"><a href="/listings/detail/u-1">Bright flat</a></h2>
  <span class="js-listing-address">%s</span>
  <span class="js-listing-pet-policy">Pet Policy: Cats allowed, Dogs not allowed</span>
</div>"""


def test_appfolio():
    def handler(request):
        if request.url.host == "wcpm.appfolio.com":
            return httpx.Response(200, text=APPFOLIO % "9 Example St, San Francisco, CA 94109")
        return httpx.Response(200, text=APPFOLIO % "9 Example St, Oakland, CA 94601")

    result = run(appfolio.fetch, handler)
    [item] = result.listings
    assert item.url == "https://wcpm.appfolio.com/listings/detail/u-1"
    assert (item.price_min, item.beds_min, item.baths, item.pets) == (3100, 2, 1.5, True)
    assert (item.lat, item.lng) == (37.78, -122.42)
    assert result.complete


def test_appfolio_survives_one_manager_failing_and_rejects_bad_subdomains():
    def handler(request):
        if request.url.host == "gordon.appfolio.com":
            return httpx.Response(404)
        assert request.url.host.endswith(".appfolio.com")
        return httpx.Response(200, text=APPFOLIO % "9 Example St, San Francisco, CA")

    result = run(appfolio.fetch, handler, Settings(appfolio_extra=["evil.example/x"]))
    assert len(result.listings) == len(appfolio.MANAGERS) - 1
    assert not result.complete and len(result.warnings) == 2


def rent_page(ids, total=2):
    listings = [
        {
            "id": i, "name": "Tower", "urlPathname": f"/apartment/{i}", "address": "2 Example St",
            "addressFull": "2 Example St, San Francisco, CA 94105",
            "location": {"lat": 37.78, "lng": -122.4, "city": "San Francisco"},
            "photos": [{"id": "ph"}], "amenitiesHighlighted": ["Pet Friendly"],
            "bedCountData": [{"beds": 0, "prices": {"low": 2000}}, {"beds": 1, "prices": None}],
            "floorPlans": [{"bedCount": 0, "bathCount": 1, "sqFtRange": {"min": 400}}],
        }
        for i in ids
    ]  # fmt: skip
    location = {"listingSearch": {"listings": listings, "total": total}}
    data = {"props": {"pageProps": {"pageData": {"location": location}}}}
    return f'<script id="__NEXT_DATA__" type="application/json">{json.dumps(data)}</script>'


def test_rentdotcom_splits_by_bedrooms_and_stops_when_nothing_is_new():
    def handler(request):
        page = int(request.url.params.get("page", 1))
        return httpx.Response(200, text=rent_page(["a"] if page == 1 else ["b"]))

    result = run(rentdotcom.fetch, handler)
    assert [i.external_id for i in result.listings] == ["a-0", "a-1", "b-0", "b-1"]
    studio, one = result.listings[:2]
    assert (studio.price_min, studio.sqft, studio.pets) == (2000, 400, True)
    assert one.price_min is None and result.complete


def test_a_later_page_failing_keeps_earlier_pages():
    def handler(request):
        return (
            httpx.Response(403)
            if "page" in request.url.params
            else httpx.Response(200, text=rent_page(["a"]))
        )

    result = run(rentdotcom.fetch, handler)
    assert len(result.listings) == 2 and not result.complete and "page 2" in result.warnings[0]


def test_first_page_failures_are_errors():
    with pytest.raises(Blocked):
        run(rentdotcom.fetch, lambda r: httpx.Response(403))
    with pytest.raises(ValueError, match="layout changed"):
        run(rentdotcom.fetch, lambda r: httpx.Response(200, text="<html></html>"))


def test_roomies():
    room = {
        "url": "https://www.roomies.com/rooms/7", "name": "Furnished room | SF | ...",
        "offers": {"price": 1300, "priceSpecification": {"unitCode": "MON"}},
        "about": {"latitude": 37.7, "longitude": -122.4, "petsAllowed": False},
    }  # fmt: skip
    data = {"@type": "CollectionPage", "mainEntity": {"itemListElement": [{"item": room}]}}
    page = f'<script type="application/ld+json">{json.dumps(data)}</script>'
    [item] = run(roomies.fetch, lambda r: httpx.Response(200, text=page)).listings
    assert (item.title, item.kind, item.price_min) == ("Furnished room", "room", 1300)
    weekly = {**room, "offers": {"price": 300, "priceSpecification": {"unitCode": "WEE"}}}
    assert roomies.parse(weekly).price_min is None


def test_rentcast_sends_key_in_header_only():
    def handler(request):
        assert request.headers["X-Api-Key"] == "test-key" and "test-key" not in str(request.url)
        return httpx.Response(
            200,
            json=[{"id": "x", "formattedAddress": "3 Example St, San Francisco", "price": 3000}],
        )

    [item] = run(rentcast.fetch, handler, Settings(rentcast_api_key="test-key")).listings
    assert item.price_min == 3000
    assert "test-key" not in repr(Settings(rentcast_api_key="test-key"))


CARD = """<title>9 Apartments for Rent in San Francisco</title>
<section data-card-gallery="true"><img title="Fog House" src="https://img.example/f.jpg">
</section><section><div><section><h3><a href="/ca/san-francisco/fog-house">Fog House<span> (opens
in new tab)</span></a></h3></section><template id="P:1f"></template>
<div><span>$2,900+<!-- -->/mo</span><span>12<!-- -->-mo lease</span></div></div>
<div><div>3 units available</div><div>Studio • 2 bed</div></div>
<div><div>Amenities</div>
<div>In unit laundry, Dishwasher, Pet friendly + more</div></div></section>
<div hidden id="S:1f"><address>5 Example Street, San Francisco, CA 94109</address></div>"""


def test_apartmentlist_reads_cards_and_treats_404_as_the_end():
    def handler(request):
        if request.url.path.endswith("/page-2"):
            return httpx.Response(404)
        return httpx.Response(200, text=CARD + CARD.replace("1f", "2f"))  # shown twice

    result = run(apartmentlist.fetch, handler)
    studio, two = result.listings
    assert result.complete and not result.warnings
    assert (studio.title, studio.beds_min, studio.price_min) == ("Fog House", 0, 2900)
    assert (two.beds_min, two.price_min) == (2, None) and "$2,900" in two.note
    assert studio.amenities == ["In unit laundry", "Dishwasher", "Pet friendly"] and studio.pets
    assert studio.image == "https://img.example/f.jpg"


def test_avalonbay_skips_other_cities_and_sold_out_sizes():
    def item(city, **kw):
        return {
            "communityId": "X", "name": "Tower", "url": "https://x.example/a?utm_source=y",
            "address": {"addressLine1": "6 Example St", "city": city, "zip": "94105"},
            "coordinates": {"latitude": 37.7, "longitude": -122.4}, "apartmentsAvailable": 2,
            "prices": {"perBedroom": {"0": 0, "1": 4000}},
        }  # fmt: skip

    data = {"communityResults": {"communities": {"items": [item("San Francisco"), item("Daly")]}}}
    page = f"<script>Fusion.globalContent={json.dumps(data)};</script>"
    [one] = run(avalonbay.fetch, lambda r: httpx.Response(200, text=page)).listings
    assert (one.beds_min, one.price_min, one.url) == (1, 4000, "https://x.example/a")


def test_spareroom():
    page = """<ul><li class="listing-result" data-listing-id="9" data-listing-type="offered"
      data-listing-url="/rooms-for-rent/san_francisco/mission/9" data-listing-title="Sunny room"
      data-listing-days-old="3" data-listing-neighbourhood="Mission" data-listing-postcode="94110"
      data-listing-ad-rate-normalised="&#36;1,500" data-listing-ad-rate-normalised-period="pcm">
      <div class="listing-card__image-wrapper"><img src="//img.example/r.jpg"></div></li></ul>"""
    [room] = run(spareroom.fetch, lambda r: httpx.Response(200, text=page)).listings
    assert (room.kind, room.price_min, room.neighborhood) == ("room", 1500, "Mission")
    assert room.image == "https://img.example/r.jpg" and room.posted_at
