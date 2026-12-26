"""SpareRoom rooms, via the data attributes on its result list. It gives no exact locations."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from selectolax.lexbor import LexborHTMLParser as HTMLParser

from ..models import Listing, to_int
from .base import Result, collect, paginate

SITE = "https://www.spareroom.com"
URL = f"{SITE}/rooms-for-rent/san_francisco"
MAX_PAGES = 12


def parse(node) -> Listing | None:
    data = {k.removeprefix("data-listing-"): v or "" for k, v in node.attributes.items()}
    if data["type"] != "offered" or not data["url"].startswith("/rooms-for-rent/san_francisco/"):
        return None
    monthly = data["ad-rate-normalised-period"] == "pcm"
    image = node.css_first(".listing-card__image-wrapper img")
    source = (image.attributes.get("src") or "") if image else ""
    text = node.css_first(".listing-card__short_description")
    bills = node.css_first(".listing-card__bills-included")
    days = to_int(data.get("days-old"))
    posted = datetime.now(UTC) - timedelta(days=days) if days is not None else None
    return Listing(
        source="spareroom",
        external_id=data["id"],
        url=SITE + data["url"],
        title=data["title"],
        kind="room",
        price_min=to_int(data["ad-rate-normalised"]) if monthly else None,
        address=f"{data['neighbourhood']}, San Francisco, CA {data['postcode']}".strip(),
        neighborhood=data["neighbourhood"],
        image=f"https:{source}" if source.startswith("//") else source,
        posted_at=posted.replace(hour=0, minute=0, second=0, microsecond=0).isoformat()
        if posted
        else None,
        description=text.text(strip=True) if text else None,
        note="Bills included" if bills and "inc" in bills.text() else None,
    )


def parse_page(html: str) -> Result:
    result = Result()
    collect(result, HTMLParser(html).css("li.listing-result"), parse)
    return result


async def fetch(client, settings) -> Result:
    return await paginate(client, URL, MAX_PAGES, parse_page, page_url=f"{URL}/page{{}}".format)
