"""Every listing source. To add one, write a module with `fetch` and register it here."""

from . import (
    apartmentlist,
    appfolio,
    avalonbay,
    craigslist,
    dahlia,
    rentcast,
    rentdotcom,
    roomies,
    spareroom,
)
from .base import Result, Source

SOURCES = [
    Source("craigslist", "Craigslist", craigslist.fetch),
    Source("dahlia", "DAHLIA (City of SF)", dahlia.fetch),
    Source("appfolio", "Local property managers", appfolio.fetch),
    Source("rentdotcom", "Rent.com", rentdotcom.fetch),
    Source("apartmentlist", "Apartment List", apartmentlist.fetch),
    Source("avalonbay", "AvalonBay and Equity", avalonbay.fetch),
    Source("spareroom", "SpareRoom", spareroom.fetch),
    Source("roomies", "Roomies", roomies.fetch),
    Source("rentcast", "RentCast", rentcast.fetch, lambda s: bool(s.rentcast_api_key)),
]

__all__ = ["SOURCES", "Result", "Source"]
