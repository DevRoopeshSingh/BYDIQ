"""Canonical production backend entrypoint enforcing single-worker WebSocket safety."""

import os
import sys

import uvicorn


def main() -> None:
    for var in ("WEB_CONCURRENCY", "UVICORN_WORKERS"):
        val = os.environ.get(var, "").strip()
        if val and val != "1":
            raise SystemExit(f"Refusing to start: {var}={val} is unsupported with the in-memory WebSocket chat hub. Use 1 worker.")

    if any(arg == "--workers" or arg.startswith("--workers=") or arg == "-w" for arg in sys.argv[1:]):
        raise SystemExit("Refusing to start: --workers override is unsupported. BYDIQ must run with 1 worker.")

    host = os.environ.get("HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", "8001"))
    uvicorn.run("server:app", host=host, port=port, workers=1)


if __name__ == "__main__":
    main()
