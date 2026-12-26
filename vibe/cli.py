from __future__ import annotations

import argparse
import asyncio
import logging
import subprocess

from .config import Settings


def main() -> None:
    parser = argparse.ArgumentParser(prog="vibe", description="San Francisco apartment search")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("refresh", help="fetch listings from every source once")
    serve = commands.add_parser("serve", help="run the web app")
    serve.add_argument("--port", type=int, default=8000)
    schedule = commands.add_parser("schedule", help="refresh once a day, even with the app closed")
    schedule.add_argument("time", nargs="?", default="07:00", help="24-hour time (default 07:00)")
    schedule.add_argument("--off", action="store_true", help="remove the daily refresh")
    commands.add_parser("mcp", help="let an agent harness search your listings over MCP (stdio)")
    args = parser.parse_args()
    logging.basicConfig(level=logging.WARNING, format="%(levelname)s %(message)s")

    if args.command == "refresh":
        from .pipeline import refresh

        for source, message in asyncio.run(refresh(Settings.load())).items():
            print(f"{source:12} {message}")
    elif args.command == "schedule":
        from .schedule import parse_time, set_daily

        try:
            set_daily(Settings.load(), None if args.off else parse_time(args.time))
        except (ValueError, RuntimeError, OSError, subprocess.CalledProcessError) as error:
            parser.exit(1, f"vibe schedule: {error}\n")
        print(
            "Daily refresh removed." if args.off else f"Listings will refresh daily at {args.time}."
        )
    elif args.command == "mcp":
        try:
            from .mcp_server import server
        except ImportError:
            parser.exit(1, 'vibe mcp needs an extra package: pip install -e ".[mcp]"\n')
        server.run()
    else:
        import uvicorn

        # Loopback only: the app has no accounts, so it should not be reachable by others.
        uvicorn.run("vibe.api:app", host="127.0.0.1", port=args.port)


if __name__ == "__main__":
    main()
