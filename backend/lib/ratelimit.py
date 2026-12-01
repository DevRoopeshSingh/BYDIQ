"""MongoDB-backed fixed-window API rate limiter with TTL auto-expiry.

Shared across backend instances via db.rate_limits (TTL index on expires_at).
"""

import logging
import os
from datetime import datetime, timezone

from fastapi import HTTPException, Request
from pymongo import ReturnDocument

from lib.db import db
from lib.engine import now_utc

logger = logging.getLogger(__name__)


def _client_ip(request: Request) -> str:
    """Resolve client IP without trusting spoofable forwarded headers unless configured."""
    trust_proxy = os.environ.get("TRUST_PROXY_HEADERS", "").strip().lower() in ("1", "true", "yes")
    if trust_proxy:
        xff = request.headers.get("x-forwarded-for", "")
        if xff:
            parts = [p.strip() for p in xff.split(",") if p.strip()]
            if parts:
                try:
                    hops = max(1, int(os.environ.get("TRUSTED_PROXY_HOPS", "1")))
                except ValueError:
                    hops = 1
                idx = max(0, len(parts) - hops)
                return parts[idx]
    return request.client.host if request.client and request.client.host else "unknown"


async def check_rate_limit(request: Request, scope: str, limit: int, window_seconds: int) -> None:
    now = now_utc()
    ts = int(now.timestamp())
    window_id = ts // window_seconds
    reset_ts = (window_id + 1) * window_seconds
    retry_after = max(1, reset_ts - ts)
    expires_at = datetime.fromtimestamp(reset_ts, tz=timezone.utc)
    client_id = _client_ip(request)
    key = f"{scope}:{client_id}:{window_id}"

    try:
        doc = await db.rate_limits.find_one_and_update(
            {"key": key},
            {"$inc": {"count": 1}, "$setOnInsert": {"expires_at": expires_at}},
            upsert=True,
            return_document=ReturnDocument.AFTER,
        )
        count = int((doc or {}).get("count", 1))
    except Exception as exc:
        logger.error("Rate limiter storage error for scope=%s: %s", scope, exc)
        fail_open = os.environ.get("RATE_LIMIT_FAIL_OPEN", "").strip().lower() in ("1", "true", "yes")
        app_env = os.environ.get("APP_ENV", os.environ.get("ENVIRONMENT", "development")).strip().lower()
        if app_env in ("production", "prod") or not fail_open:
            raise HTTPException(503, "Service temporarily unavailable. Please try again shortly.")
        return

    if count > limit:
        raise HTTPException(
            status_code=429,
            detail="Too many requests. Please try again later.",
            headers={"Retry-After": str(retry_after)},
        )


def rate_limit(scope: str, limit: int, window_seconds: int):
    """FastAPI dependency enforcing per-client fixed-window rate limits."""
    async def dep(request: Request) -> None:
        await check_rate_limit(request, scope, limit, window_seconds)

    return dep
