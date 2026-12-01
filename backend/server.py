import asyncio
import json
import logging
import os
import re
import time
import uuid
from contextlib import asynccontextmanager, suppress
from pathlib import Path

from dotenv import load_dotenv
from fastapi import APIRouter, FastAPI, Request
from fastapi.responses import JSONResponse
from starlette.middleware.cors import CORSMiddleware

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
from lib.bg import tracker
from lib.db import client, db, ensure_indexes
from routers import admin, auth, billing, chat, community, content, crm, inspections, knowledge, leads, me, properties, staff, tasks

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)
_REQ_ID_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")


import sys


def _parse_cli_workers(argv: list[str]) -> int:
    for i, arg in enumerate(argv):
        if arg.startswith("--workers="):
            try:
                return int(arg.split("=", 1)[1])
            except ValueError:
                return 1
        if arg in ("--workers", "-w") and i + 1 < len(argv):
            try:
                return int(argv[i + 1])
            except ValueError:
                return 1
    return 1


def _validate_single_worker() -> None:
    app_env = os.environ.get("APP_ENV", os.environ.get("ENVIRONMENT", "development")).strip().lower()
    raw_workers = os.environ.get("WEB_CONCURRENCY") or os.environ.get("UVICORN_WORKERS") or "1"
    try:
        env_workers = int(raw_workers)
    except ValueError:
        env_workers = 1
    workers = max(env_workers, _parse_cli_workers(sys.argv[1:]))
    if workers > 1:
        msg = (
            f"Multi-worker backend (workers={workers}) is not supported with the in-memory WebSocket chat hub. "
            "Run with 1 worker (python backend/start.py or uvicorn server:app --workers 1)."
        )
        if app_env in ("production", "prod"):
            raise RuntimeError(msg)
        logger.warning(msg)


@asynccontextmanager
async def lifespan(app: FastAPI):
    _validate_single_worker()
    app.state.index_task = asyncio.create_task(ensure_indexes())  # background: a big index build must not block boot
    yield
    app.state.index_task.cancel()
    with suppress(asyncio.CancelledError):
        await app.state.index_task
    await chat.hub.close_all(code=1001)
    await tracker.shutdown()
    client.close()


app = FastAPI(lifespan=lifespan, title="BYDIQ API", version="1.0.0")


@app.middleware("http")
async def request_observability(request: Request, call_next):
    raw_id = request.headers.get("x-request-id", "").strip()
    req_id = raw_id if _REQ_ID_RE.match(raw_id) else str(uuid.uuid4())
    start = time.perf_counter()
    try:
        response = await call_next(request)
    except Exception:
        duration_ms = round((time.perf_counter() - start) * 1000, 2)
        with suppress(Exception):
            logger.exception(json.dumps({
                "event": "http_error",
                "request_id": req_id,
                "method": request.method,
                "path": request.url.path,
                "status": 500,
                "duration_ms": duration_ms,
            }))
        return JSONResponse({"detail": "Internal server error"}, status_code=500, headers={"X-Request-ID": req_id})
    duration_ms = round((time.perf_counter() - start) * 1000, 2)
    response.headers["X-Request-ID"] = req_id
    with suppress(Exception):
        logger.info(json.dumps({
            "event": "http_request",
            "request_id": req_id,
            "method": request.method,
            "path": request.url.path,
            "status": response.status_code,
            "duration_ms": duration_ms,
        }))
    return response
api_router = APIRouter(prefix="/api")
v1_router = APIRouter(prefix="/api/v1")


def _register_core(router: APIRouter):
    @router.get("/")
    async def root():
        return {"message": "BYDIQ API", "status": "ok", "version": "v1"}

    @router.get("/health")
    async def health():
        await db.command("ping")
        return {"status": "ok", "db": "up"}

    for r in (
        auth.router, properties.router, me.router, leads.router, billing.router,
        content.router, admin.router, admin.files_router, inspections.router,
        staff.router, crm.router, tasks.router, chat.router, community.router,
        knowledge.router,
    ):
        router.include_router(r)


_register_core(api_router)
_register_core(v1_router)
api_router.include_router(chat.ws_router)
v1_router.include_router(chat.ws_router)

# Mount both /api/v1 (canonical) and /api (backward-compatible)
app.include_router(v1_router)
app.include_router(api_router)

def _cors_settings() -> tuple[list[str], bool]:
    app_env = os.environ.get("APP_ENV", os.environ.get("ENVIRONMENT", "development")).strip().lower()
    raw = os.environ.get("CORS_ORIGINS", "")
    origins = [o.strip().rstrip("/") for o in raw.split(",") if o.strip()]
    if app_env in ("production", "prod"):
        if not origins or "*" in origins:
            raise RuntimeError("CORS_ORIGINS must be explicitly configured with non-wildcard origins in production")
        return origins, True
    if not origins:
        return ["http://localhost:3000", "http://127.0.0.1:3000", "http://localhost:5173", "http://127.0.0.1:5173"], True
    return origins, "*" not in origins


_cors_origins, _cors_credentials = _cors_settings()
app.add_middleware(
    CORSMiddleware,
    allow_credentials=_cors_credentials,
    allow_origins=_cors_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)
