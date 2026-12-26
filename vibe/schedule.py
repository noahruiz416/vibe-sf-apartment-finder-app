"""Runs `vibe refresh` once a day through the system scheduler, even when the app is closed."""

from __future__ import annotations

import os
import plistlib
import re
import shlex
import subprocess
import sys
from pathlib import Path

from .config import ROOT, Settings

LABEL = "app.vibe.refresh"
MARKER = f"# {LABEL}"


def parse_time(text: str) -> tuple[int, int]:
    match = re.fullmatch(r"([01]?\d|2[0-3]):([0-5]\d)", text)
    if not match:
        raise ValueError("use a 24-hour time such as 07:00")
    return int(match[1]), int(match[2])


def _command() -> list[str]:
    return [sys.executable, "-m", "vibe.cli", "refresh"]


def launchd_plist(hour: int, minute: int, log: Path) -> bytes:
    return plistlib.dumps(
        {
            "Label": LABEL,
            "ProgramArguments": _command(),
            "WorkingDirectory": str(ROOT),
            # If the Mac is asleep at this time, launchd runs the job when it wakes.
            "StartCalendarInterval": {"Hour": hour, "Minute": minute},
            "StandardOutPath": str(log),
            "StandardErrorPath": str(log),
        }
    )


def cron_line(hour: int, minute: int, log: Path) -> str:
    # cron treats % as a newline, so escape it
    command = f"cd {shlex.quote(str(ROOT))} && {shlex.join(_command())} >> {shlex.quote(str(log))}"
    return f"{minute} {hour} * * * {command.replace('%', chr(92) + '%')} 2>&1 {MARKER}"


def _launchd(when: tuple[int, int] | None, log: Path) -> None:
    path = Path.home() / "Library/LaunchAgents" / f"{LABEL}.plist"
    domain = f"gui/{os.getuid()}"
    subprocess.run(["launchctl", "bootout", f"{domain}/{LABEL}"], capture_output=True)
    path.unlink(missing_ok=True)
    if when:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(launchd_plist(*when, log))
        subprocess.run(["launchctl", "bootstrap", domain, str(path)], check=True)


def _cron(when: tuple[int, int] | None, log: Path) -> None:
    current = subprocess.run(["crontab", "-l"], capture_output=True, text=True)
    if current.returncode and "no crontab" not in current.stderr.lower():
        raise RuntimeError(f"could not read your crontab: {current.stderr.strip()}")
    lines = [line for line in current.stdout.splitlines() if not line.endswith(MARKER)]
    if when:
        lines.append(cron_line(*when, log))
    subprocess.run(["crontab", "-"], input="".join(f"{x}\n" for x in lines), text=True, check=True)


def set_daily(settings: Settings, when: tuple[int, int] | None) -> None:
    """Install the daily job, replacing any earlier one. None removes it."""
    log = settings.data_dir.resolve() / "refresh.log"
    log.parent.mkdir(parents=True, exist_ok=True)
    if sys.platform == "darwin":
        _launchd(when, log)
    elif sys.platform.startswith("linux"):
        _cron(when, log)
    else:
        raise RuntimeError(
            "automatic setup supports macOS and Linux. On Windows, add a daily task in "
            f"Task Scheduler that runs: {subprocess.list2cmdline(_command())} in {ROOT}"
        )
