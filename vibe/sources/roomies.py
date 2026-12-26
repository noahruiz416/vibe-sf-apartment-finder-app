"""Roomies.com rooms, via the schema.org data on its listing pages."""

from __future__ import annotations

import json

from selectolax.lexbor import LexborHTMLParser as HTMLParser

from ..models import Listing, to_int
from .base import Result, collect, paginate

URL = "https://www.roomies.com/rooms/san-francisco-ca"
MAX_PAGES = 12


def items(html: str) -> list[dict]:
    for script in HTMLParser(html).css('script[type="application/ld+json"]'):
        data = json.loads(script.text())
        if data.get("@type") == "CollectionPage":
            return [e["item"] for e in data["mainEntity"]["itemListElement"]]
    return []


def parse(raw: dict) -> Listing:
    about, offers = raw["about"], raw["offers"]
    monthly = (offers.get("priceSpecification") or {}).get("unitCode", "MON") == "MON"
    return Listing(
        source="roomies",
        external_id=raw["url"].rsplit("/", 1)[-1],
        url=raw["url"],
        title=raw["name"].split("|")[0],
        kind="room",
        price_min=to_int(offers.get("price")) if monthly else None,
        lat=about.get("latitude"),
        lng=about.get("longitude"),
        image=raw.get("image"),
        posted_at=raw.get("datePosted"),
        available=(offers.get("availabilityStarts") or "")[:10] or None,
        pets=about.get("petsAllowed"),
        amenities=[a["name"] for a in about.get("amenityFeature", []) if a.get("value")],
        description=raw.get("description"),
    )


def parse_page(html: str) -> Result:
    result = Result()
    collect(result, items(html), parse)
    return result


async def fetch(client, settings) -> Result:
    return await paginate(client, URL, MAX_PAGES, parse_page)
