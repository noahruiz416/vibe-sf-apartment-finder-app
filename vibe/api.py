"""HTTP API and static hosting for the web app."""

from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager, closing
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal

from fastapi import FastAPI, HTTPException, Path, Query
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import agents, pipeline, search
from . import db as store
from .config import ROOT, Settings
from .models import KINDS
from .sources import SOURCES

log = logging.getLogger("vibe")
settings = Settings.load()
MIN_REFRESH_GAP = timedelta(minutes=5)  # keeps the button from hammering the sources


class Refresher:
    def __init__(self) -> None:
        self.task: asyncio.Task | None = None
        self.checked: list[str] = []
        self.new_homes: int | None = None

    @property
    def running(self) -> bool:
        return self.task is not None and not self.task.done()

    def start(self) -> None:
        if not self.running:
            self.checked = []
            self.new_homes = None
            self.task = asyncio.create_task(self._run())

    async def _run(self) -> None:
        try:
            started = store.now()
            await pipeline.refresh(settings, self.checked.append)
            with closing(store.connect(settings.db_path)) as db:
                self.new_homes = search.new_since(db, started)
        except Exception:
            log.exception("refresh failed")

    async def loop(self) -> None:
        interval = timedelta(hours=settings.refresh_hours)
        while True:
            last = last_refresh()
            if last is None or datetime.now(UTC) - last >= interval:
                self.start()
            await asyncio.sleep(600)

    async def stop(self) -> None:
        if self.running:
            self.task.cancel()
            await asyncio.gather(self.task, return_exceptions=True)


refresher = Refresher()


def last_refresh() -> datetime | None:
    with closing(store.connect(settings.db_path)) as db:
        value = db.execute("SELECT max(finished_at) FROM runs").fetchone()[0]
    return datetime.fromisoformat(value) if value else None


@asynccontextmanager
async def lifespan(app: FastAPI):
    store.init(settings.db_path)
    loop = asyncio.create_task(refresher.loop()) if settings.refresh_hours > 0 else None
    yield
    if loop:
        loop.cancel()
    await refresher.stop()


app = FastAPI(title="Vibe", lifespan=lifespan)
app.add_middleware(GZipMiddleware, minimum_size=2000)
# There is no login, so refuse requests that reach us under another hostname (DNS rebinding).
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "testserver"])


@app.get("/api/listings")
def listings(
    q: str = "",
    kind: Annotated[list[str], Query()] = [],  # noqa: B006
    source: Annotated[list[str], Query()] = [],  # noqa: B006
    neighborhood: Annotated[list[str], Query()] = [],  # noqa: B006
    price_min: int | None = None,
    price_max: int | None = None,
    beds: Annotated[list[int], Query()] = [],  # noqa: B006
    baths_min: float | None = None,
    pets: bool = False,
    bart_max_m: int | None = None,
    sqft_min: int | None = None,
    max_age_days: Annotated[int | None, Query(ge=1, le=365)] = None,
    feature: Annotated[
        list[Literal["laundry", "parking", "dishwasher", "outdoor", "furnished"]], Query()
    ] = [],  # noqa: B006
    hide_low: bool = False,
    view: Literal["all", "saved", "hidden"] = "all",
    sort: Literal["newest", "price", "price_desc", "value", "distance"] = "newest",
    lat: Annotated[float | None, Query(ge=-90, le=90)] = None,
    lng: Annotated[float | None, Query(ge=-180, le=180)] = None,
) -> dict:
    query = search.Query(
        q=q,
        kinds=kind,
        sources=source,
        neighborhoods=neighborhood,
        price_min=price_min,
        price_max=price_max,
        beds=beds,
        baths_min=baths_min,
        pets=pets,
        bart_max_m=bart_max_m,
        sqft_min=sqft_min,
        max_age_days=max_age_days,
        features=feature,
        hide_low=hide_low,
        view=view,
        sort=sort,
        near=(lat, lng) if lat is not None and lng is not None else None,
    )
    with closing(store.connect(settings.db_path)) as db:
        found = search.search(search.load_homes(db), query)
    return {"total": len(found), "listings": found}


@app.get("/api/meta")
def meta() -> dict:
    with closing(store.connect(settings.db_path)) as db:
        runs = {r["source"]: dict(r) for r in db.execute("SELECT * FROM runs")}
        counts = dict(
            db.execute("SELECT source, count(*) FROM listings WHERE active GROUP BY source")
        )
        hoods = [
            r[0]
            for r in db.execute(
                "SELECT DISTINCT neighborhood FROM listings "
                "WHERE active AND neighborhood IS NOT NULL ORDER BY 1"
            )
        ]
    enabled = {s.name for s in pipeline.active_sources(settings)}
    last = last_refresh()
    return {
        "refreshing": refresher.running,
        "checked": len(refresher.checked),
        "new_homes": refresher.new_homes,
        "last_refresh": last.isoformat() if last else None,
        "kinds": KINDS,
        "neighborhoods": hoods,
        "sources": [
            {
                "name": s.name,
                "label": s.label,
                "enabled": s.name in enabled,
                "count": counts.get(s.name, 0),
                "ok": bool(runs[s.name]["ok"]) if s.name in runs else None,
                "message": runs[s.name]["message"] if s.name in runs else "",
            }
            for s in SOURCES
        ],
    }


class Mark(BaseModel):
    status: Literal["saved", "hidden"] | None = None
    note: str = Field(default="", max_length=2000)


@app.put("/api/marks/{listing_id:path}")
def mark(listing_id: str, body: Mark) -> dict:
    with closing(store.connect(settings.db_path)) as db, db:
        row = db.execute("SELECT group_id FROM listings WHERE id = ?", (listing_id,)).fetchone()
        if row is None:
            raise HTTPException(404, "No such listing")
        # A mark belongs to the home, so clear it from every copy before setting it on one.
        db.execute(
            "DELETE FROM marks WHERE listing_id IN (SELECT id FROM listings WHERE group_id = ?)",
            (row["group_id"],),
        )
        store.set_mark(db, listing_id, body.status, body.note.strip())
    return {"ok": True}


class Agent(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    url: str = Field(max_length=500)
    model: str = Field(default="", max_length=200)
    instructions: str = Field(default="", max_length=4000)
    key: str | None = Field(default=None, max_length=500)


class Message(BaseModel):
    role: Literal["system", "user", "assistant"]
    content: str = Field(max_length=100_000)


class Conversation(BaseModel):
    messages: list[Message] = Field(min_length=1, max_length=100)


AgentId = Annotated[str, Path(pattern=r"^[a-z0-9-]{1,40}$")]


@app.get("/api/agents")
def list_agents() -> list[dict]:
    return agents.public(settings)


@app.put("/api/agents/{agent_id}")
def put_agent(agent_id: AgentId, body: Agent) -> dict:
    try:
        agents.put(settings, agent_id, body.model_dump())
    except ValueError as error:
        raise HTTPException(400, str(error)) from error
    return {"ok": True}


@app.delete("/api/agents/{agent_id}")
def delete_agent(agent_id: AgentId) -> dict:
    agents.delete(settings, agent_id)
    return {"ok": True}


@app.post("/api/agents/{agent_id}/chat")
def chat(agent_id: AgentId, body: Conversation) -> dict:
    try:
        return {"reply": agents.chat(settings, agent_id, [m.model_dump() for m in body.messages])}
    except LookupError as error:
        raise HTTPException(404, str(error)) from error
    except RuntimeError as error:
        raise HTTPException(502, str(error)) from error


@app.post("/api/refresh", status_code=202)
async def refresh() -> dict:
    last = last_refresh()
    if last and datetime.now(UTC) - last < MIN_REFRESH_GAP:
        raise HTTPException(
            429, "Listings were refreshed less than 5 minutes ago, so they are up to date"
        )
    refresher.start()
    return {"refreshing": True}


dist = ROOT / "web" / "dist"
if dist.is_dir():
    app.mount("/", StaticFiles(directory=dist, html=True), name="web")
