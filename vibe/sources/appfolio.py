"""Local property managers whose vacancies are hosted on AppFolio.

These are often smaller landlords that never post to the big portals.
"""

from __future__ import annotations

import asyncio
import json
import re

import httpx
from selectolax.lexbor import LexborHTMLParser as HTMLParser

from ..http import Blocked
from ..models import Listing, to_int
from .base import Result, collect

MANAGERS = [
    "amore", "anchorrlty", "apg", "chandlerproperties", "gaetanirealestate", "ggproperties",
    "gordon", "hrhre", "jacksongroup", "luminor", "skylinepmg", "structureproperties",
    "thehousingguild", "vestaassetmgmt", "wcpm",
]  # fmt: skip
SUBDOMAIN = re.compile(r"[a-z0-9-]+")


def _coordinates(html: str) -> dict[str, tuple[float, float]]:
    """The page embeds its map markers as JSON; index them by listing id."""
    found = {}
    for blob in re.findall(r'\{"latitude":[^{}]*\}', html):
        try:
            marker = json.loads(blob)
        except ValueError:
            continue
        uid = re.search(r"/listings/detail/([\w-]+)", blob)
        if uid and marker.get("latitude") and marker.get("longitude"):
            found[uid[1]] = (float(marker["latitude"]), float(marker["longitude"]))
    return found


def _text(node, selector: str) -> str | None:
    match = node.css_first(selector)
    return match.text(strip=True) if match else None


def parse(node, manager: str, coords: dict) -> Listing | None:
    address = _text(node, ".js-listing-address") or ""
    if "san francisco" not in address.lower():
        return None
    link = node.css_first(".js-listing-title a").attributes["href"]
    uid = link.rsplit("/", 1)[-1]
    facts = _text(node, ".js-listing-blurb-bed-bath") or ""
    beds = re.search(r"([\d.]+)\s*bd", facts, re.I)
    baths = re.search(r"([\d.]+)\s*ba", facts, re.I)
    price = _text(node, ".js-listing-blurb-rent") or ""
    prices = [to_int(p) for p in re.findall(r"\$[\d,]+", price)]
    title = _text(node, ".js-listing-title") or address
    if title.lower().startswith("not vacant"):  # placeholders for roommate swaps
        return None
    if re.search(r"\b(commercial|retail|office|parking|garage space|storage)\b", title, re.I) and (
        not beds or float(beds[1]) == 0
    ):
        return None
    pets = (_text(node, ".js-listing-pet-policy") or "").lower()
    allowed = None
    if pets:
        # Drop the negatives first, since "not allowed" contains "allowed".
        allowed = "allowed" in pets.replace("not allowed", "")
    image = node.css_first(".js-listing-image")
    lat, lng = coords.get(uid, (None, None))
    studio = "studio" in facts.lower()
    return Listing(
        source="appfolio",
        external_id=f"{manager}-{uid}",
        url=f"https://{manager}.appfolio.com{link}",
        title=title,
        price_min=prices[0] if prices else None,
        price_max=prices[-1] if prices else None,
        beds_min=0 if studio else float(beds[1]) if beds else None,
        baths=float(baths[1]) if baths else None,
        address=address,
        lat=lat,
        lng=lng,
        image=image.attributes.get("data-original") if image else None,
        available=_text(node, "dd.js-listing-available"),
        pets=allowed,
        description=_text(node, ".js-listing-description"),
    )


async def _manager(client, manager: str) -> Result:
    result = Result()
    if not SUBDOMAIN.fullmatch(manager):
        return Result(complete=False, warnings=[f"{manager!r} is not a valid subdomain"])
    try:
        response = await client.get(f"https://{manager}.appfolio.com/listings")
    except (httpx.HTTPError, Blocked) as error:
        return Result(complete=False, warnings=[f"{manager}: {error or type(error).__name__}"])
    if response.url.host != f"{manager}.appfolio.com":
        return Result(warnings=[f"{manager}: no longer on AppFolio"])
    coords = _coordinates(response.text)
    nodes = HTMLParser(response.text).css(".js-listing-item")
    collect(result, nodes, lambda n: parse(n, manager, coords))
    return result


async def fetch(client, settings) -> Result:
    managers = dict.fromkeys(MANAGERS + settings.appfolio_extra)
    results = await asyncio.gather(*(_manager(client, m) for m in managers))
    return Result(
        listings=[item for r in results for item in r.listings],
        complete=all(r.complete for r in results),
        warnings=[w for r in results for w in r.warnings],
    )
