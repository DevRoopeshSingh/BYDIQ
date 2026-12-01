"""AUD-005 regression tests: forgot-password reset link, token validation/expiry, and change-password."""

import asyncio
import hashlib
import uuid
from datetime import timedelta
from unittest.mock import AsyncMock, MagicMock

import httpx
import pytest
from fastapi import HTTPException

from .conftest import API_URL


def test_forgot_password_generic_for_unknown_email_and_https_link_for_known(monkeypatch):
    from models.schemas import ForgotPasswordIn
    from routers import auth

    fake_db = MagicMock()
    fake_db.users.find_one = AsyncMock(return_value=None)
    fake_db.password_resets.insert_one = AsyncMock()
    notify_mock = AsyncMock()
    monkeypatch.setattr(auth, "db", fake_db)
    monkeypatch.setattr(auth, "notify", notify_mock)

    res_unknown = asyncio.run(auth.forgot_password(ForgotPasswordIn(email="nobody@example.com")))
    assert res_unknown["ok"] is True
    assert notify_mock.call_count == 0
    assert fake_db.password_resets.insert_one.call_count == 0

    monkeypatch.setenv("PUBLIC_APP_URL", "https://bydiq.com")
    fake_db.users.find_one = AsyncMock(return_value={"id": "u1", "email": "u1@example.com", "name": "User One"})
    res_known = asyncio.run(auth.forgot_password(ForgotPasswordIn(email="u1@example.com")))
    assert res_known == res_unknown  # identical response prevents account enumeration

    inserted = fake_db.password_resets.insert_one.call_args.args[0]
    assert "token_hash" in inserted and "token" not in inserted
    assert notify_mock.call_count == 1
    kwargs = notify_mock.call_args.kwargs
    assert kwargs["link"].startswith("https://bydiq.com/reset-password?token=")
    assert kwargs["cta_label"] == "Reset Password"


def test_reset_password_valid_invalid_and_expired_tokens(monkeypatch):
    from models.schemas import ResetPasswordIn
    from routers import auth

    raw = "valid-reset-token-123"
    tok_hash = hashlib.sha256(raw.encode()).hexdigest()

    fake_db = MagicMock()
    fake_db.password_resets.find_one = AsyncMock(return_value=None)
    monkeypatch.setattr(auth, "db", fake_db)

    with pytest.raises(HTTPException) as exc_bad:
        asyncio.run(auth.reset_password(ResetPasswordIn(token="wrong", new_password="NewPass@123")))
    assert exc_bad.value.status_code == 400

    # Expired token -> 400
    fake_db.password_resets.find_one = AsyncMock(
        return_value={"id": "r1", "user_id": "u1", "token_hash": tok_hash, "expires_at": auth.now_utc() - timedelta(minutes=5), "used": False}
    )
    with pytest.raises(HTTPException) as exc_exp:
        asyncio.run(auth.reset_password(ResetPasswordIn(token=raw, new_password="NewPass@123")))
    assert exc_exp.value.status_code == 400

    # Valid token -> updates password, sets tokens_valid_after, marks used
    fake_db.password_resets.find_one = AsyncMock(
        return_value={"id": "r2", "user_id": "u1", "token_hash": tok_hash, "expires_at": auth.now_utc() + timedelta(minutes=30), "used": False}
    )
    fake_db.users.update_one = AsyncMock()
    fake_db.password_resets.update_one = AsyncMock()
    res = asyncio.run(auth.reset_password(ResetPasswordIn(token=raw, new_password="NewPass@123")))
    assert res["ok"] is True
    upd_set = fake_db.users.update_one.call_args.args[1]["$set"]
    assert "password_hash" in upd_set and "tokens_valid_after" in upd_set
    assert fake_db.password_resets.update_one.call_args.args[1]["$set"]["used"] is True


def test_change_password_live_flow():
    c = httpx.Client(base_url=API_URL, timeout=30.0)
    try:
        email = f"pw-change-{uuid.uuid4().hex[:8]}@example.com"
        assert c.post("/auth/register", json={"name": "PW User", "email": email, "password": "OldPass@123"}).status_code == 200

        bad = c.post("/auth/change-password", json={"current_password": "Wrong@123", "new_password": "NewPass@123"})
        assert bad.status_code == 400

        ok = c.post("/auth/change-password", json={"current_password": "OldPass@123", "new_password": "NewPass@123"})
        assert ok.status_code == 200

        assert c.post("/auth/login", json={"email": email, "password": "OldPass@123"}).status_code == 401
        assert c.post("/auth/login", json={"email": email, "password": "NewPass@123"}).status_code == 200
    finally:
        c.close()
