from __future__ import annotations

import argparse
import asyncio
import logging

from .config import Settings


def main() -> None:
    parser = argparse.ArgumentParser(prog="vibe", description="San Francisco apartment search")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("refresh", help="fetch listings from every source once")
    serve = commands.add_parser("serve", help="run the web app")
    serve.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    logging.basicConfig(level=logging.WARNING, format="%(levelname)s %(message)s")

    if args.command == "refresh":
        from .pipeline import refresh

        for source, message in asyncio.run(refresh(Settings.load())).items():
            print(f"{source:12} {message}")
    else:
        import uvicorn

        # Loopback only: the app has no accounts, so it should not be reachable by others.
        uvicorn.run("vibe.api:app", host="127.0.0.1", port=args.port)


if __name__ == "__main__":
    main()
