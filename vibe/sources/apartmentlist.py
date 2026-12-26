"""Apartment List, via the cards on its search pages."""

from __future__ import annotations

import re

from selectolax.lexbor import LexborHTMLParser as HTMLParser

from ..models import Listing, to_int
from .base import Result, collect, paginate

SITE = "https://www.apartmentlist.com"
URL = f"{SITE}/ca/san-francisco"
MAX_PAGES = 15


def _card(address):
    node = address.parent
    while node is not None and node.tag != "section":
        node = node.parent
    return node


def parse(address, images: dict[str, str]) -> list[Listing] | None:
    where = address.text(strip=True)
    if "san francisco" not in where.lower():
        return None
    card = _card(address)
    link = card.css_first("h3 a")
    name = link.text(deep=False, strip=True)
    slug = link.attributes["href"].rsplit("/", 1)[-1]
    # Innermost elements only. A node's own css() results include the node itself.
    texts = [
        n.text(strip=True) for n in card.css("div, span") if len(n.css("div")) <= (n.tag == "div")
    ]
    price = next((to_int(t) for t in texts if re.match(r"\$[\d,]+", t)), None)
    sizes = next((t for t in texts if re.fullmatch(r"(Studio|\d+ beds?)( • \d+ beds?)*", t)), "")
    beds = [0 if s == "Studio" else to_int(s) for s in sizes.split(" • ")] if sizes else [None]
    extras = texts[texts.index("Amenities") + 1] if "Amenities" in texts[:-1] else ""
    amenities = [a.strip() for a in extras.split("+ more")[0].split(",") if a.strip()]
    beds = list(dict.fromkeys(beds))
    listings = []
    # The card gives one starting price, which belongs to the smallest unit.
    for size in beds:
        first = size == beds[0]
        listings.append(
            Listing(
                source="apartmentlist",
                external_id=slug if size is None else f"{slug}-{size}",
                url=f"{SITE}/ca/san-francisco/{slug}",
                title=name or where,
                price_min=price if first else None,
                beds_min=size,
                address=where,
                image=images.get(name),
                pets=True if "Pet friendly" in amenities else None,
                amenities=amenities,
                note=None if first or not price else f"Smaller units here start at ${price:,}",
            )
        )
    return listings


def _assemble(tree) -> None:
    """The page streams some card fragments late, in <div id="S:1f">, leaving a
    <template id="P:1f"> where each belongs. Put them back, as the browser would."""
    fragments = {
        node.attributes["id"][2:]: node for node in tree.css("div[hidden][id]") if node.child
    }
    for slot in tree.css("template[id]"):
        kind, _, key = slot.attributes["id"].partition(":")
        if kind == "P" and key in fragments:
            slot.replace_with(fragments[key])


def parse_page(html: str) -> Result:
    result = Result()
    tree = HTMLParser(html)
    _assemble(tree)
    images: dict[str, str] = {}
    for image in tree.css("[data-card-gallery] img[title]"):
        images.setdefault(image.attributes["title"], image.attributes.get("src") or "")
    if "Apartments for Rent in San Francisco" not in html:
        raise ValueError("page layout changed: not a search page")
    addresses = [a for a in tree.css("address") if _card(a) and _card(a).css_first("h3 a")]
    collect(result, addresses, lambda a: parse(a, images))
    return result


async def fetch(client, settings) -> Result:
    return await paginate(client, URL, MAX_PAGES, parse_page, page_url=f"{URL}/page-{{}}".format)
