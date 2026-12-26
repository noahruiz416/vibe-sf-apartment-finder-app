"""Craigslist, via the JSON its own search page loads.

One response holds at most 360 posts, so apartments are fetched in price bands.
Items are arrays with positional and tagged fields; see `parse`.
"""

from __future__ import annotations

from datetime import UTC, datetime

from ..models import Listing
from .base import Result, collect

API = "https://sapi.craigslist.org/web/v8/postings/search/full"
PAGE = 360
SEARCHES = [
    ("apa", "apartment", {"max_price": 2199}),
    ("apa", "apartment", {"min_price": 2200, "max_price": 2799}),
    ("apa", "apartment", {"min_price": 2800, "max_price": 3499}),
    ("apa", "apartment", {"min_price": 3500, "max_price": 4499}),
    ("apa", "apartment", {"min_price": 4500}),
    ("sub", "sublet", {}),
    ("roo", "room", {}),
]


def parse(item: list, decode: dict, kind: str) -> Listing:
    tags = {f[0]: f[1:] for f in item if isinstance(f, list) and f}
    title = [f for f in item if isinstance(f, str)][-1]
    place, lat, lng = (item[4].split("~") + [None, None])[:3]
    hood = None
    parts = place.split(":")
    if len(parts) == 3:  # location : description : neighborhood
        hood = decode["neighborhoods"][int(parts[2])] or None
    images = [i.split(":", 1)[1] for i in tags.get(4, []) if ":" in i]
    details = tags.get(5, [])
    beds = details[0] if details and kind != "room" else None
    sqft = details[1] if len(details) > 1 else None
    posted = datetime.fromtimestamp(decode["minPostedDate"] + item[1], UTC)
    return Listing(
        source="craigslist",
        external_id=str(decode["minPostingId"] + item[0]),
        url=f"https://www.craigslist.org/view/d/{tags[6][0]}/{tags[13][0]}",
        title=title,
        kind=kind,
        price_min=item[3] if item[3] > 0 else None,
        beds_min=beds,
        sqft=sqft or None,
        lat=float(lat) if lat else None,
        lng=float(lng) if lng else None,
        neighborhood=hood,
        image=f"https://images.craigslist.org/{images[0]}_600x450.jpg" if images else None,
        posted_at=posted.isoformat(),
    )


async def fetch(client, settings) -> Result:
    result = Result()
    for category, kind, extra in SEARCHES:
        params = {
            "batch": f"1-0-{PAGE}-0-0",
            "cc": "US",
            "lang": "en",
            "searchPath": f"sfc/{category}",
            **extra,
        }
        data = (await client.get(API, params=params)).json()["data"]
        items = data["items"]
        if data.get("totalResultCount", 0) > len(items):
            result.complete = False
        decode = data["decode"]
        collect(result, items, lambda i, d=decode, k=kind: parse(i, d, k))
    return result
