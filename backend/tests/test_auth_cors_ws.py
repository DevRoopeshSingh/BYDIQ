"""AUD-003 regression tests: CORS validation, cookie flags/deletion, and WebSocket auth."""

import asyncio
from datetime import timedelta
from unittest.mock import AsyncMock, MagicMock

import jwt
import pytest

from .conftest import ADMIN_EMAIL, ADMIN_PASSWORD, API_URL


def test_cors_settings_production_validation(monkeypatch):
    import server

    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.delenv("CORS_ORIGINS", raising=False)
    with pytest.raises(RuntimeError):
        server._cors_settings()

    monkeypatch.setenv("CORS_ORIGINS", "*")
    with pytest.raises(RuntimeError):
        server._cors_settings()

    monkeypatch.setenv("CORS_ORIGINS", "https://bydiq.com/, https://www.bydiq.com ")
    origins, creds = server._cors_settings()
    assert origins == ["https://bydiq.com", "https://www.bydiq.com"]
    assert creds is True

    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.delenv("CORS_ORIGINS", raising=False)
    dev_origins, dev_creds = server._cors_settings()
    assert "*" not in dev_origins
    assert "http://localhost:3000" in dev_origins
    assert dev_creds is True


def test_cookie_flags_samesite_and_domain(monkeypatch):
    from fastapi import Response
    from lib import auth

    req_https = MagicMock()
    req_https.headers = {"x-forwarded-proto": "https"}
    req_https.url.scheme = "http"

    monkeypatch.setattr(auth, "COOKIE_SAMESITE", "lax")
    monkeypatch.setattr(auth, "COOKIE_DOMAIN", ".bydiq.com")
    monkeypatch.setattr(auth, "_COOKIE_SECURE_ENV", "")
    flags = auth._cookie_flags(req_https)
    assert flags == {"httponly": True, "samesite": "lax", "secure": True, "path": "/", "domain": ".bydiq.com"}

    monkeypatch.setattr(auth, "COOKIE_SAMESITE", "none")
    monkeypatch.setattr(auth, "_COOKIE_SECURE_ENV", "false")
    flags_none = auth._cookie_flags(req_https)
    assert flags_none["samesite"] == "none"
    assert flags_none["secure"] is True

    resp = Response()
    auth.clear_session(req_https, resp)
    set_cookies = resp.headers.getlist("set-cookie")
    assert any("bydiq_session=" in c and "Domain=.bydiq.com" in c for c in set_cookies)


def test_chat_ws_rejects_revoked_and_unauthorized_sessions(monkeypatch):
    from lib import auth
    from routers import chat

    now = auth.now_utc()
    revoked_tok = jwt.encode(
        {"sub": "staff-1", "iat": int((now - timedelta(hours=2)).timestamp()), "exp": now + timedelta(hours=1)},
        auth.SECRET,
        algorithm="HS256",
    )
    valid_tok = jwt.encode(
        {"sub": "staff-1", "iat": int(now.timestamp()), "exp": now + timedelta(hours=1)},
        auth.SECRET,
        algorithm="HS256",
    )

    fake_db = MagicMock()
    staff_user = {
        "id": "staff-1",
        "email": "editor@bydiq.com",
        "role": "editor",
        "active": True,
        "tokens_valid_after": int((now - timedelta(hours=1)).timestamp()),
    }
    fake_db.users.find_one = AsyncMock(return_value=staff_user)
    fake_db.channels.find_one = AsyncMock(return_value={"id": "ch-restricted", "member_ids": ["other-staff"]})

    monkeypatch.setattr(auth, "db", fake_db)
    monkeypatch.setattr(chat, "db", fake_db)
    monkeypatch.setattr(chat, "areas_for", AsyncMock(return_value=["chat"]))

    # Missing token -> 4401
    ws_no_tok = MagicMock(cookies={}, close=AsyncMock())
    asyncio.run(chat.chat_ws(ws_no_tok, "ch-restricted"))
    ws_no_tok.close.assert_awaited_once_with(code=4401)

    # Revoked token -> 4401
    ws_revoked = MagicMock(cookies={auth.COOKIE: revoked_tok}, close=AsyncMock())
    asyncio.run(chat.chat_ws(ws_revoked, "ch-restricted"))
    ws_revoked.close.assert_awaited_once_with(code=4401)

    # Valid token but not a member of restricted channel -> 4403
    ws_forbidden = MagicMock(cookies={auth.COOKIE: valid_tok}, close=AsyncMock())
    asyncio.run(chat.chat_ws(ws_forbidden, "ch-restricted"))
    ws_forbidden.close.assert_awaited_once_with(code=4403)


def test_session_cookie_login_me_logout_lifecycle():
    import httpx

    with httpx.Client(base_url=API_URL, timeout=30.0) as c:
        r = c.post("/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
        assert r.status_code == 200, r.text
        assert c.get("/auth/me").json()["email"] == ADMIN_EMAIL
        assert c.post("/auth/logout").status_code == 200
        assert c.get("/auth/me").json() is None
