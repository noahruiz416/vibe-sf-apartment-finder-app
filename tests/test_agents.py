import asyncio
import json
import plistlib
import stat
from pathlib import Path

import httpx
import pytest

from vibe import agents, schedule
from vibe.config import Settings

AGENT = dict(name="Skeptic", url="http://localhost:1/v1/", model="m", instructions="", key="k")


@pytest.fixture
def settings(tmp_path):
    return Settings(data_dir=tmp_path)


def test_keys_are_private_and_stay_with_their_address(settings):
    agents.put(settings, "a", AGENT)
    assert "key" not in agents.public(settings)[0] and agents.public(settings)[0]["has_key"]
    assert stat.S_IMODE((settings.data_dir / "agents.json").stat().st_mode) == 0o600
    agents.put(settings, "a", {**AGENT, "name": "Renamed", "key": None})
    assert agents.load(settings)["a"]["key"] == "k"
    agents.put(settings, "a", {**AGENT, "url": "http://elsewhere/v1", "key": None})
    assert agents.load(settings)["a"]["key"] == ""
    with pytest.raises(ValueError):
        agents.put(settings, "a", {**AGENT, "url": "file:///etc/passwd"})
    agents.delete(settings, "a")
    assert agents.public(settings) == []


def test_chat(settings):
    agents.put(settings, "a", AGENT)
    replies = [
        httpx.Response(200, json={"choices": [{"message": {"content": " Skip it. "}}]}),
        httpx.Response(200, json={"choices": []}),
        httpx.Response(500),
    ]
    seen = []

    def handler(request):
        seen.append(request)
        return replies[len(seen) - 1]

    def ask():
        messages = [{"role": "user", "content": "Well?"}]
        return agents.chat(settings, "a", messages, httpx.MockTransport(handler))

    assert ask() == "Skip it."
    assert str(seen[0].url) == "http://localhost:1/v1/chat/completions"
    assert seen[0].headers["authorization"] == "Bearer k"
    assert json.loads(seen[0].content)["model"] == "m"
    for problem in ("could not read", "HTTP 500"):
        with pytest.raises(RuntimeError, match=problem):
            ask()


def test_schedule_formats():
    assert schedule.parse_time("7:05") == (7, 5)
    with pytest.raises(ValueError):
        schedule.parse_time("25:00")
    line = schedule.cron_line(7, 5, Path("/tmp/100% mine/log"))
    assert line.startswith("5 7 * * * cd ") and "100\\% mine" in line
    plist = plistlib.loads(schedule.launchd_plist(7, 5, Path("/tmp/log")))
    assert plist["StartCalendarInterval"] == {"Hour": 7, "Minute": 5}


def test_mcp_search(settings, monkeypatch):
    pytest.importorskip("mcp")
    from vibe import mcp_server

    monkeypatch.setattr(Settings, "load", classmethod(lambda cls: settings))
    tools = asyncio.run(mcp_server.server.list_tools())
    assert [t.name for t in tools] == ["search_listings"]
    assert mcp_server.search_listings(text="flat", beds=[1]) == {"total": 0, "listings": []}
