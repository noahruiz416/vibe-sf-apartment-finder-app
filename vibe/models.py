"""The one listing shape that every source is converted into."""

from __future__ import annotations

import re
from dataclasses import dataclass, field

KINDS = ("apartment", "room", "sublet", "affordable")


@dataclass
class Listing:
    source: str
    external_id: str
    url: str
    title: str
    kind: str = "apartment"
    price_min: int | None = None
    price_max: int | None = None
    beds_min: float | None = None  # 0 is a studio; None is unknown
    beds_max: float | None = None
    baths: float | None = None
    sqft: int | None = None
    address: str | None = None
    lat: float | None = None
    lng: float | None = None
    neighborhood: str | None = None
    image: str | None = None
    posted_at: str | None = None  # ISO 8601
    available: str | None = None
    pets: bool | None = None
    amenities: list[str] = field(default_factory=list)
    description: str | None = None
    note: str | None = None  # source-specific, e.g. income limits and deadlines

    def __post_init__(self) -> None:
        if self.kind not in KINDS:
            raise ValueError(f"unknown kind {self.kind!r}")
        # Links and images come from third parties and end up in href/src.
        if not is_http(self.url):
            raise ValueError(f"unsafe url {self.url!r}")
        if self.image and not is_http(self.image):
            self.image = None
        self.title = clean(self.title, 160) or "Untitled listing"
        self.description = clean(self.description, 600)
        if self.price_min is not None and self.price_min < 200:
            self.price_min = self.price_max = None  # "$1" placeholder prices
        if self.price_max is None:
            self.price_max = self.price_min
        if self.beds_max is None:
            self.beds_max = self.beds_min

    @property
    def id(self) -> str:
        return f"{self.source}:{self.external_id}"


def is_http(url: str | None) -> bool:
    return bool(url) and url.startswith(("https://", "http://"))


def clean(text: str | None, limit: int) -> str | None:
    if not text:
        return None
    text = re.sub(r"\s+", " ", text).strip()
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def to_int(value) -> int | None:
    """Parse 2500, 2500.0, "$2,500" or "$2,500 - $3,000" (first number)."""
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return int(value)
    match = re.search(r"\d[\d,]*", str(value))
    return int(match[0].replace(",", "")) if match else None
