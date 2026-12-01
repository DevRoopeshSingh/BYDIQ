"""AUD-004 regression tests: API rate limiting, Retry-After, anti-spoofing, expiry, and fail-closed production mode."""

import asyncio
from datetime import datetime, timezone
from unittest.mock import MagicMock

import pytest
from fastapi import HTTPException


def _make_req(host: str = "10.0.0.1", xff: str | None = None):
    req = MagicMock()
    req.client = MagicMock()
    req.client.host = host
    req.headers = {"x-forwarded-for": xff} if xff else {}
    return req


class _InMemoryRateLimitCol:
    def __init__(self):
        self.docs = {}

    async def find_one_and_update(self, flt, update, upsert=False, return_document=None):
        key = flt["key"]
        rec = self.docs.get(key)
        if rec is None and upsert:
            rec = {"key": key, "count": 0, **update.get("$setOnInsert", {})}
            self.docs[key] = rec
        rec["count"] += update.get("$inc", {}).get("count", 0)
        return dict(rec)


@pytest.mark.parametrize(
    "scope,limit,window",
    [
        ("auth_login", 15, 300),
        ("auth_register", 10, 600),
        ("auth_forgot", 5, 900),
        ("auth_reset", 10, 900),
        ("enquiries_create", 10, 600),
    ],
)
def test_endpoint_rate_limits_return_429_with_retry_after(monkeypatch, scope, limit, window):
    from lib import ratelimit

    fake_db = MagicMock()
    fake_db.rate_limits = _InMemoryRateLimitCol()
    monkeypatch.setattr(ratelimit, "db", fake_db)
    monkeypatch.setattr(ratelimit, "now_utc", lambda: datetime(2026, 12, 1, 12, 0, 10, tzinfo=timezone.utc))

    req = _make_req("203.0.113.10")
    for _ in range(limit):
        asyncio.run(ratelimit.check_rate_limit(req, scope, limit, window))

    with pytest.raises(HTTPException) as exc:
        asyncio.run(ratelimit.check_rate_limit(req, scope, limit, window))
    assert exc.value.status_code == 429
    assert int(exc.value.headers["Retry-After"]) >= 1


def test_separate_clients_and_anti_spoofing(monkeypatch):
    from lib import ratelimit

    fake_db = MagicMock()
    fake_db.rate_limits = _InMemoryRateLimitCol()
    monkeypatch.setattr(ratelimit, "db", fake_db)
    monkeypatch.delenv("TRUST_PROXY_HEADERS", raising=False)

    # Spoofed X-Forwarded-For must be ignored when TRUST_PROXY_HEADERS is unset
    req1 = _make_req("198.51.100.1", xff="1.1.1.1")
    req2 = _make_req("198.51.100.1", xff="2.2.2.2")
    asyncio.run(ratelimit.check_rate_limit(req1, "auth_login", 1, 300))
    with pytest.raises(HTTPException) as exc:
        asyncio.run(ratelimit.check_rate_limit(req2, "auth_login", 1, 300))
    assert exc.value.status_code == 429

    # Different client IP is unaffected
    req_other = _make_req("198.51.100.2")
    asyncio.run(ratelimit.check_rate_limit(req_other, "auth_login", 1, 300))


def test_rate_limit_window_expiry_and_recovery(monkeypatch):
    from lib import ratelimit

    fake_db = MagicMock()
    fake_db.rate_limits = _InMemoryRateLimitCol()
    monkeypatch.setattr(ratelimit, "db", fake_db)

    now_box = [datetime(2026, 12, 1, 12, 0, 5, tzinfo=timezone.utc)]
    monkeypatch.setattr(ratelimit, "now_utc", lambda: now_box[0])

    req = _make_req("203.0.113.55")
    asyncio.run(ratelimit.check_rate_limit(req, "auth_forgot", 1, 60))
    with pytest.raises(HTTPException) as exc:
        asyncio.run(ratelimit.check_rate_limit(req, "auth_forgot", 1, 60))
    assert exc.value.status_code == 429

    # Advance past 60s window -> client recovers
    now_box[0] = datetime(2026, 12, 1, 12, 1, 5, tzinfo=timezone.utc)
    asyncio.run(ratelimit.check_rate_limit(req, "auth_forgot", 1, 60))


def test_production_fails_closed_when_limiter_unavailable(monkeypatch):
    from lib import ratelimit

    fake_db = MagicMock()

    async def boom(*args, **kwargs):
        raise RuntimeError("MongoDB connection lost")

    fake_db.rate_limits.find_one_and_update = boom
    monkeypatch.setattr(ratelimit, "db", fake_db)
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("RATE_LIMIT_FAIL_OPEN", "true")  # production must still fail closed

    req = _make_req("203.0.113.99")
    with pytest.raises(HTTPException) as exc:
        asyncio.run(ratelimit.check_rate_limit(req, "auth_login", 15, 300))
    assert exc.value.status_code == 503


def test_auth_and_leads_routers_wire_rate_limit_dependencies():
    from routers import auth, leads

    auth_deps = {
        r.path: [d.dependency for d in r.dependencies]
        for r in auth.router.routes
    }
    for p in ("/auth/login", "/auth/register", "/auth/forgot-password", "/auth/reset-password"):
        assert len(auth_deps.get(p, [])) >= 1, f"Missing rate_limit dependency on {p}"

    enq_deps = {
        r.path: [d.dependency for d in r.dependencies]
        for r in leads.router.routes
    }
    assert len(enq_deps.get("/enquiries", [])) >= 1, "Missing rate_limit dependency on /enquiries"
