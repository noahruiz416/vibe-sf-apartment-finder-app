from __future__ import annotations

import json
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field

import httpx

from ..config import Settings
from ..http import Blocked, Client
from ..models import Listing


@dataclass
class Result:
    listings: list[Listing] = field(default_factory=list)
    # True when this is everything the source has, so anything missing has been taken down.
    complete: bool = True
    warnings: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class Source:
    name: str
    label: str
    fetch: Callable[[Client, Settings], Awaitable[Result]]
    enabled: Callable[[Settings], bool] = lambda settings: True


def collect(result: Result, items, parse: Callable) -> None:
    """Parse items one by one so a single odd listing cannot sink the whole source.

    `parse` returns a Listing, a list of them, or None to skip.
    """
    failed = 0
    for item in items:
        try:
            parsed = parse(item)
        except (KeyError, IndexError, TypeError, ValueError, AttributeError):
            failed += 1
            continue
        if parsed:
            result.listings.extend(parsed if isinstance(parsed, list) else [parsed])
    if failed:
        result.complete = False
        result.warnings.append(f"{failed} listings could not be parsed")


async def paginate(
    client: Client,
    url: str,
    max_pages: int,
    parse_page: Callable,
    page_url: Callable[[int], str] | None = None,
) -> Result:
    """Walk pages until one brings nothing new. Pages are ?page=N unless `page_url` is given.

    `parse_page` turns a page's HTML into a Result. If a later page fails we keep what
    we already have and mark the result incomplete; a failure on page 1 is an error.
    """
    result = Result()
    seen: set[str] = set()
    for page in range(1, max_pages + 1):
        try:
            if page > 1 and page_url:
                response = await client.get(page_url(page))
            else:
                response = await client.get(url, params={"page": page} if page > 1 else None)
            batch = parse_page(response.text)
        except (httpx.HTTPError, Blocked, ValueError, KeyError, TypeError) as error:
            if page == 1:
                raise
            if isinstance(error, httpx.HTTPStatusError) and error.response.status_code == 404:
                return result  # walked past the last page
            result.complete = False
            result.warnings.append(f"stopped at page {page}: {error or type(error).__name__}")
            return result
        # A page can repeat a listing, for example as a featured card.
        fresh = list({i.id: i for i in batch.listings if i.id not in seen}.values())
        seen.update(item.id for item in fresh)
        result.listings += fresh
        result.warnings += batch.warnings
        result.complete = result.complete and batch.complete
        if not fresh:
            return result
    result.complete = False
    return result


def embedded_json(html: str, marker: str) -> dict:
    """Read the JSON object that follows `marker` in a page."""
    start = html.find(marker)
    if start < 0:
        raise ValueError(f"page layout changed: {marker!r} not found")
    start = html.index("{", start + len(marker))
    return json.JSONDecoder().raw_decode(html[start:])[0]
