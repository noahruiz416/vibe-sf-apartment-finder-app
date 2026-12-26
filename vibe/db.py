"""SQLite storage. Your saves and notes live in their own table and survive refreshes."""

from __future__ import annotations

import json
import sqlite3
from contextlib import closing
from datetime import UTC, datetime, timedelta
from pathlib import Path

from .models import Listing

STALE_DAYS = 5
FIELDS = [
    "source", "external_id", "url", "title", "kind", "price_min", "price_max", "beds_min",
    "beds_max", "baths", "sqft", "address", "lat", "lng", "neighborhood", "image", "posted_at",
    "available", "pets", "amenities", "description", "note",
]  # fmt: skip
SCHEMA = """
CREATE TABLE IF NOT EXISTS listings (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL, external_id TEXT NOT NULL, url TEXT NOT NULL, title TEXT NOT NULL,
  kind TEXT NOT NULL, price_min INTEGER, price_max INTEGER, beds_min REAL, beds_max REAL,
  baths REAL, sqft INTEGER, address TEXT, lat REAL, lng REAL, neighborhood TEXT, image TEXT,
  posted_at TEXT, available TEXT, pets INTEGER, amenities TEXT NOT NULL DEFAULT '[]',
  description TEXT, note TEXT,
  first_seen TEXT NOT NULL, last_seen TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
  previous_price INTEGER, price_changed_at TEXT,
  -- filled in by enrich.py
  group_id TEXT, muni_m INTEGER, bart_m INTEGER, bart_name TEXT, incidents INTEGER,
  incidents_pct INTEGER, median_price INTEGER, median_scope TEXT, vs_median REAL
);
CREATE INDEX IF NOT EXISTS listings_active ON listings (active, source);
CREATE TABLE IF NOT EXISTS marks (
  listing_id TEXT PRIMARY KEY, status TEXT, note TEXT NOT NULL DEFAULT '', updated_at TEXT
);
CREATE TABLE IF NOT EXISTS runs (
  source TEXT PRIMARY KEY, finished_at TEXT, ok INTEGER, found INTEGER, message TEXT
);
CREATE TABLE IF NOT EXISTS geocodes (address TEXT PRIMARY KEY, lat REAL, lng REAL);
"""


def now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def connect(path: Path) -> sqlite3.Connection:
    path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path, timeout=30)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA journal_mode = WAL")
    return db


def init(path: Path) -> None:
    with closing(connect(path)) as db, db:
        db.executescript(SCHEMA)


def upsert(db: sqlite3.Connection, listings: list[Listing], seen: str) -> None:
    columns = ["id", *FIELDS, "first_seen", "last_seen"]
    # Refresh everything the source told us, but leave first_seen alone.
    updates = ", ".join(f"{c} = excluded.{c}" for c in [*FIELDS, "last_seen"])
    changed = (
        "listings.price_min IS NOT NULL AND excluded.price_min IS NOT NULL "
        "AND listings.price_min <> excluded.price_min"
    )
    db.executemany(
        f"""INSERT INTO listings ({", ".join(columns)})
        VALUES ({", ".join("?" * len(columns))})
        ON CONFLICT (id) DO UPDATE SET {updates}, active = 1,
          previous_price = CASE WHEN {changed} THEN listings.price_min
                                ELSE listings.previous_price END,
          price_changed_at = CASE WHEN {changed} THEN excluded.last_seen
                                  ELSE listings.price_changed_at END""",
        [
            (
                item.id,
                *(
                    json.dumps(item.amenities) if f == "amenities" else getattr(item, f)
                    for f in FIELDS
                ),
                seen,
                seen,
            )
            for item in listings
        ],
    )


def retire(db: sqlite3.Connection, source: str, seen: str, complete: bool) -> None:
    """Deactivate listings that are gone.

    A complete fetch that skipped a listing means it was taken down. If the result shrank
    by more than half, distrust it: a broken parser looks just like a wave of removals.
    """
    before, current = db.execute(
        "SELECT count(*), coalesce(sum(last_seen >= ?), 0) FROM listings "
        "WHERE source = ? AND active",
        (seen, source),
    ).fetchone()
    cutoff = seen
    if not complete or current < before / 2:
        cutoff = (datetime.fromisoformat(seen) - timedelta(days=STALE_DAYS)).isoformat()
    db.execute(
        "UPDATE listings SET active = 0 WHERE source = ? AND active AND last_seen < ?",
        (source, cutoff),
    )


def record_run(db, source: str, ok: bool, found: int, message: str) -> None:
    db.execute(
        "INSERT OR REPLACE INTO runs VALUES (?, ?, ?, ?, ?)", (source, now(), ok, found, message)
    )


def set_mark(db, listing_id: str, status: str | None, note: str) -> None:
    if status is None and not note:
        db.execute("DELETE FROM marks WHERE listing_id = ?", (listing_id,))
        return
    db.execute(
        "INSERT OR REPLACE INTO marks VALUES (?, ?, ?, ?)", (listing_id, status, note, now())
    )
