"""Settings, read from the environment (and a local .env file)."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent


def _csv(name: str) -> list[str]:
    return [p.strip().lower() for p in os.getenv(name, "").split(",") if p.strip()]


@dataclass
class Settings:
    data_dir: Path = ROOT / "data"
    rentcast_api_key: str = field(default="", repr=False)
    disabled_sources: list[str] = field(default_factory=list)
    appfolio_extra: list[str] = field(default_factory=list)
    refresh_hours: float = 6

    @property
    def db_path(self) -> Path:
        return self.data_dir / "vibe.db"

    @classmethod
    def load(cls) -> Settings:
        load_dotenv(ROOT / ".env")
        return cls(
            data_dir=Path(os.getenv("VIBE_DATA_DIR") or ROOT / "data"),
            rentcast_api_key=os.getenv("RENTCAST_API_KEY", "").strip(),
            disabled_sources=_csv("VIBE_DISABLED_SOURCES"),
            appfolio_extra=_csv("VIBE_APPFOLIO_EXTRA"),
            refresh_hours=float(os.getenv("VIBE_REFRESH_HOURS") or 6),
        )
