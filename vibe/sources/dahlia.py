"""DAHLIA, the City of San Francisco's affordable housing portal (rentals only)."""

from __future__ import annotations

from datetime import UTC, datetime

from ..models import Listing, to_int
from .base import Result, collect

API = "https://housing.sfgov.org/api/v1/listings.json"
BEDS = {"studio": 0, "sro": 0}


def _money(value) -> str:
    return f"${int(value):,}"


def _note(raw: dict, unit: dict) -> str:
    parts = [raw.get("Listing_Type")]
    low, high = unit.get("absoluteMinIncome"), unit.get("absoluteMaxIncome")
    if low and high:
        parts.append(f"Household income {_money(low)}–{_money(high)}/mo")
    elif high:
        parts.append(f"Household income up to {_money(high)}/mo")
    if unit.get("maxQualifyingAMI"):
        parts.append(f"Up to {unit['maxQualifyingAMI']:g}% AMI")
    if not unit.get("minMonthlyRent") and unit.get("minPercentIncome"):
        parts.append(f"Rent is {unit['minPercentIncome']:g}% of income")
    if raw.get("Reserved_community_type"):
        parts.append(f"Reserved: {raw['Reserved_community_type']}")
    if raw.get("Application_Due_Date"):
        parts.append(f"Apply by {raw['Application_Due_Date'][:10]}")
    return " · ".join(p for p in parts if p)


def parse(raw: dict, now: datetime) -> list[Listing] | None:
    if "rent" not in (raw.get("Tenure") or "").lower() or raw.get("Status") != "Active":
        return None
    due = raw.get("Application_Due_Date")
    if due and datetime.fromisoformat(due) < now:
        return None
    units = raw.get("unitSummaries") or {}
    listings = []
    seen = set()
    for unit in (units.get("general") or []) + (units.get("reserved") or []):
        kind = unit["unitType"]
        if kind in seen:
            continue
        seen.add(kind)
        beds = BEDS.get(kind.lower(), to_int(kind))
        listings.append(
            Listing(
                source="dahlia",
                external_id=f"{raw['Id']}-{kind.replace(' ', '').lower()}",
                url=f"https://housing.sfgov.org/listings/{raw['Id']}",
                title=f"{raw['Name']} ({kind})",
                kind="affordable",
                price_min=to_int(unit.get("minMonthlyRent")),
                price_max=to_int(unit.get("maxMonthlyRent")),
                beds_min=beds,
                sqft=to_int(unit.get("minSquareFt")),
                address=f"{raw['Building_Street_Address']}, San Francisco, CA "
                f"{raw.get('Building_Zip_Code') or ''}".strip(),
                image=raw.get("imageURL"),
                note=_note(raw, unit),
            )
        )
    return listings


async def fetch(client, settings) -> Result:
    result = Result()
    raw = (await client.get(API)).json()["listings"]
    now = datetime.now(UTC)
    collect(result, raw, lambda r: parse(r, now))
    return result
