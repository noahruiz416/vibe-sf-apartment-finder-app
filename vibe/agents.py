"""Your own agents: anything that speaks the OpenAI-style chat completions protocol.

That covers Ollama, LM Studio, vLLM, most hosted models, and any harness with a small
`POST /v1/chat/completions` endpoint. Keys stay in the data directory and are never sent
to the browser.
"""

from __future__ import annotations

import json
import os
from pathlib import Path

import httpx

from .config import Settings
from .models import is_http

TIMEOUT = 300  # local models can be slow


def _path(settings: Settings) -> Path:
    return settings.data_dir / "agents.json"


def load(settings: Settings) -> dict[str, dict]:
    try:
        return json.loads(_path(settings).read_text())
    except FileNotFoundError:
        return {}


def _save(settings: Settings, agents: dict[str, dict]) -> None:
    path = _path(settings)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    # Holds API keys, so only this user may read it.
    with os.fdopen(os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as file:
        json.dump(agents, file, indent=2)
    temporary.replace(path)


def public(settings: Settings) -> list[dict]:
    """Agents without their keys."""
    return [
        {"id": id_, **{k: v for k, v in agent.items() if k != "key"}, "has_key": bool(agent["key"])}
        for id_, agent in load(settings).items()
    ]


def put(settings: Settings, id_: str, agent: dict) -> None:
    """Create or change an agent. A key of None keeps the saved one, unless the address moved."""
    if not is_http(agent["url"]):
        raise ValueError("The address must start with http:// or https://")
    agents = load(settings)
    old = agents.get(id_)
    if agent["key"] is None:
        same_place = old and old["url"] == agent["url"]
        agent = {**agent, "key": old["key"] if same_place else ""}
    agents[id_] = agent
    _save(settings, agents)


def delete(settings: Settings, id_: str) -> None:
    agents = load(settings)
    if agents.pop(id_, None):
        _save(settings, agents)


def endpoint(url: str) -> str:
    url = url.rstrip("/")
    return url if url.endswith("/chat/completions") else f"{url}/chat/completions"


def chat(
    settings: Settings,
    id_: str,
    messages: list[dict],
    transport: httpx.BaseTransport | None = None,
) -> str:
    """Send a conversation and return the reply. Raises LookupError or RuntimeError."""
    agent = load(settings).get(id_)
    if agent is None:
        raise LookupError("No such agent")
    headers = {"Authorization": f"Bearer {agent['key']}"} if agent["key"] else {}
    body = {"model": agent["model"], "messages": messages, "stream": False}
    try:
        with httpx.Client(timeout=TIMEOUT, transport=transport) as client:
            response = client.post(endpoint(agent["url"]), json=body, headers=headers)
    except httpx.TimeoutException as error:
        raise RuntimeError(f"{agent['name']} took longer than 5 minutes") from error
    except httpx.TransportError as error:
        raise RuntimeError(f"Could not reach {agent['name']}. Is it running?") from error
    if response.status_code >= 400:
        raise RuntimeError(f"{agent['name']} answered HTTP {response.status_code}")
    try:
        reply = response.json()["choices"][0]["message"]["content"]
    except (ValueError, LookupError, TypeError):
        reply = None
    if not isinstance(reply, str) or not reply.strip():
        raise RuntimeError(f"{agent['name']} sent a reply Vibe could not read")
    return reply.strip()
