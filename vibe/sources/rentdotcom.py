"""Rent.com (same inventory as ApartmentGuide), via its server-rendered page data."""

from __future__ import annotations

from ..models import Listing, to_int
from .base import Result, collect, embedded_json, paginate

URL = "https://www.rent.com/california/san-francisco-apartments"
MAX_PAGES = 25


def parse(raw: dict) -> list[Listing]:
    """One listing per bedroom count, so price and bedroom filters line up."""
    location = raw["location"]
    if (location.get("city") or "").lower() != "san francisco":
        return []
    photos = raw.get("photos") or []
    plans = raw.get("floorPlans") or []
    amenities = raw.get("amenitiesHighlighted") or []
    listings = []
    for option in raw.get("bedCountData") or []:
        beds = option["beds"]
        matching = [p for p in plans if p.get("bedCount") == beds]
        sizes = [s for p in matching if (s := (p.get("sqFtRange") or {}).get("min"))]
        baths = [p["bathCount"] for p in matching if p.get("bathCount")]
        prices = option.get("prices") or {}
        listings.append(
            Listing(
                source="rentdotcom",
                external_id=f"{raw['id']}-{beds}",
                url="https://www.rent.com" + raw["urlPathname"],
                title=raw.get("name") or raw["address"],
                price_min=to_int(prices.get("low")),
                price_max=to_int(prices.get("high")),
                beds_min=beds,
                baths=min(baths, default=None),
                sqft=min(sizes, default=None),
                address=raw.get("addressFull"),
                lat=location.get("lat"),
                lng=location.get("lng"),
                image=f"https://i.rent.com/t_3x2_fixed_webp_md/{photos[0]['id']}"
                if photos
                else None,
                pets=True if "Pet Friendly" in amenities else None,
                amenities=amenities,
                note=raw.get("dealsText"),
            )
        )
    return listings


def parse_page(html: str) -> Result:
    result = Result()
    data = embedded_json(html, 'id="__NEXT_DATA__"')
    search = data["props"]["pageProps"]["pageData"]["location"]["listingSearch"]
    collect(result, search["listings"], parse)
    return result


async def fetch(client, settings) -> Result:
    return await paginate(client, URL, MAX_PAGES, parse_page)
