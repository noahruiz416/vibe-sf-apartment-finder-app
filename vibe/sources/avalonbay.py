"""AvalonBay's San Francisco page, which also lists Equity Residential buildings."""

from __future__ import annotations

from urllib.parse import urljoin

from ..models import Listing, to_int
from .base import Result, collect, embedded_json

URL = "https://www.avaloncommunities.com/california/san-francisco-apartments/"


def parse(raw: dict) -> list[Listing]:
    address = raw["address"]
    if address["city"] != "San Francisco" or not raw.get("apartmentsAvailable"):
        return []
    # Prefer the total that includes required monthly fees.
    prices = (raw.get("totalPrices") or raw["prices"])["perBedroom"]
    return [
        Listing(
            source="avalonbay",
            external_id=f"{raw['communityId']}-{beds}",
            url=urljoin(URL, raw["url"]).split("?")[0],
            title=raw["name"],
            price_min=to_int(price),
            beds_min=int(beds),
            address=f"{address['addressLine1']}, San Francisco, CA {address['zip']}",
            lat=raw["coordinates"]["latitude"],
            lng=raw["coordinates"]["longitude"],
        )
        for beds, price in prices.items()
        if price
    ]


async def fetch(client, settings) -> Result:
    result = Result()
    html = (await client.get(URL)).text
    data = embedded_json(html, "Fusion.globalContent=")
    collect(result, data["communityResults"]["communities"]["items"], parse)
    return result
