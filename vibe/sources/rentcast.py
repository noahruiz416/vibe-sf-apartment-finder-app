"""RentCast's official API. Needs a key; one refresh uses one request per 500 listings."""

from __future__ import annotations

from ..models import Listing, to_int
from .base import Result, collect

API = "https://api.rentcast.io/v1/listings/rental/long-term"
PAGE = 500
MAX_PAGES = 2  # the free plan allows 50 requests a month


def parse(raw: dict) -> Listing:
    address = raw["formattedAddress"]
    return Listing(
        source="rentcast",
        external_id=raw["id"],
        # RentCast has no public listing pages, so link to a search for the address.
        url="https://www.google.com/search?q=" + "+".join(f"{address} for rent".split()),
        title=raw.get("addressLine1") or address,
        price_min=to_int(raw.get("price")),
        beds_min=raw.get("bedrooms"),
        baths=raw.get("bathrooms"),
        sqft=raw.get("squareFootage"),
        address=address,
        lat=raw.get("latitude"),
        lng=raw.get("longitude"),
        posted_at=raw.get("listedDate"),
    )


async def fetch(client, settings) -> Result:
    result = Result()
    for page in range(MAX_PAGES):
        params = {
            "city": "San Francisco",
            "state": "CA",
            "status": "Active",
            "limit": PAGE,
            "offset": page * PAGE,
        }
        headers = {"X-Api-Key": settings.rentcast_api_key}
        raw = (await client.get(API, params=params, headers=headers)).json()
        collect(result, raw, parse)
        if len(raw) < PAGE:
            return result
    result.complete = False
    return result
