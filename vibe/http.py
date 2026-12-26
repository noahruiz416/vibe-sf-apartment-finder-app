"""A polite HTTP client: identifies itself, spaces out requests, and gives up when refused."""

from __future__ import annotations

import asyncio
import time
from urllib.parse import urlsplit

import httpx

USER_AGENT = "Mozilla/5.0 (compatible; VibeApartmentFinder/0.1)"
RETRY_STATUS = {429, 500, 502, 503, 504}


class Blocked(Exception):
    """The site refused automated access. We respect that and do not work around it."""


class Client:
    def __init__(self, delay: float = 1.0, transport: httpx.AsyncBaseTransport | None = None):
        self.delay = delay
        self._http = httpx.AsyncClient(
            timeout=30,
            follow_redirects=True,
            headers={"User-Agent": USER_AGENT},
            transport=transport,
        )
        self._locks: dict[str, asyncio.Lock] = {}
        self._last: dict[str, float] = {}

    async def __aenter__(self) -> Client:
        return self

    async def __aexit__(self, *exc) -> None:
        await self._http.aclose()

    async def get(self, url: str, **kwargs) -> httpx.Response:
        return await self.request("GET", url, **kwargs)

    async def request(self, method: str, url: str, **kwargs) -> httpx.Response:
        host = urlsplit(url).netloc
        async with self._locks.setdefault(host, asyncio.Lock()):
            for attempt in range(3):
                wait = self._last.get(host, 0) + self.delay * (4**attempt) - time.monotonic()
                if host in self._last and wait > 0:
                    await asyncio.sleep(wait)
                try:
                    response = await self._http.request(method, url, **kwargs)
                except httpx.TransportError:
                    if attempt == 2:
                        raise
                    continue
                finally:
                    self._last[host] = time.monotonic()
                if response.status_code not in RETRY_STATUS:
                    break
        if response.status_code in (401, 403, 429):
            raise Blocked(f"{host} refused the request (HTTP {response.status_code})")
        response.raise_for_status()
        return response
