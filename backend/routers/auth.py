import hashlib
import os
import secrets
import uuid
from datetime import timedelta
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Request, Response

from lib.auth import DEFAULT_PREFS, clear_session, current_user, hash_pw, optional_user, public_user, set_session, verify_pw
from lib.db import db
from lib.engine import now_utc
from lib.notify import notify
from lib.ratelimit import rate_limit
from models.schemas import ForgotPasswordIn, LoginIn, PasswordChangeIn, RegisterIn, ResetPasswordIn

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/register", dependencies=[Depends(rate_limit("auth_register", limit=10, window_seconds=600))])
async def register(body: RegisterIn, request: Request, response: Response):
    email = body.email.lower()
    if await db.users.find_one({"email": email}):
        raise HTTPException(409, "An account with this email already exists")
    user = {"id": str(uuid.uuid4()), "email": email, "name": body.name, "phone": body.phone, "city": body.city,
            "password_hash": hash_pw(body.password), "role": "customer", "plan": "free", "active": True,
            "prefs": DEFAULT_PREFS, "created_at": now_utc()}
    await db.users.insert_one(dict(user))
    set_session(request, response, user["id"])
    return public_user(user)


@router.post("/login", dependencies=[Depends(rate_limit("auth_login", limit=15, window_seconds=300))])
async def login(body: LoginIn, request: Request, response: Response):
    user = await db.users.find_one({"email": body.email.lower()}, {"_id": 0})
    if not user or not verify_pw(body.password, user["password_hash"]):
        raise HTTPException(401, "Incorrect email or password")
    if user.get("active") is False:
        raise HTTPException(403, "This account is disabled")
    await db.users.update_one({"id": user["id"]}, {"$set": {"last_login": now_utc()}})
    set_session(request, response, user["id"])
    return public_user(user)


@router.post("/logout")
async def logout(request: Request, response: Response):
    clear_session(request, response)
    return {"ok": True}


@router.post("/revoke-sessions")
async def revoke_sessions(request: Request, response: Response, user: dict = Depends(current_user)):
    await db.users.update_one({"id": user["id"]}, {"$set": {"tokens_valid_after": int(now_utc().timestamp())}})
    set_session(request, response, user["id"])
    return {"ok": True}


@router.post("/change-password")
async def change_password(body: PasswordChangeIn, request: Request, response: Response, user: dict = Depends(current_user)):
    if not verify_pw(body.current_password, user["password_hash"]):
        raise HTTPException(400, "Current password is incorrect")
    await db.users.update_one(
        {"id": user["id"]},
        {"$set": {"password_hash": hash_pw(body.new_password), "tokens_valid_after": int(now_utc().timestamp())}},
    )
    set_session(request, response, user["id"])
    return {"ok": True}


@router.post("/forgot-password", dependencies=[Depends(rate_limit("auth_forgot", limit=5, window_seconds=900))])
async def forgot_password(body: ForgotPasswordIn):
    user = await db.users.find_one({"email": body.email.lower(), "active": {"$ne": False}}, {"_id": 0})
    if user:
        raw = secrets.token_urlsafe(32)
        tok_hash = hashlib.sha256(raw.encode()).hexdigest()
        await db.password_resets.insert_one({
            "id": str(uuid.uuid4()),
            "user_id": user["id"],
            "token_hash": tok_hash,
            "expires_at": now_utc() + timedelta(hours=1),
            "used": False,
        })
        app_url = os.environ.get("PUBLIC_APP_URL", "").strip().rstrip("/")
        reset_path = f"/reset-password?token={quote(raw, safe='')}"
        reset_url = f"{app_url}{reset_path}" if app_url else f"http://localhost:3000{reset_path}"
        https_link = reset_url if reset_url.startswith("https://") else None
        lines = [
            "A password reset was requested for your BYDIQ account.",
            "Click the button below to choose a new password. This link expires in 1 hour."
            if https_link
            else f"Open this link within 1 hour to reset your password: {reset_url}",
            "If you did not request this, you can safely ignore this message.",
        ]
        await notify(
            user,
            "status_change",
            "BYDIQ Password Reset",
            lines,
            link=https_link,
            cta_label="Reset Password",
        )
    return {"ok": True, "message": "If an account exists for that email, reset instructions have been sent."}


@router.post("/reset-password", dependencies=[Depends(rate_limit("auth_reset", limit=10, window_seconds=900))])
async def reset_password(body: ResetPasswordIn):
    tok_hash = hashlib.sha256(body.token.encode()).hexdigest()
    rec = await db.password_resets.find_one({"token_hash": tok_hash, "used": False}, {"_id": 0})
    if not rec:
        raise HTTPException(400, "Invalid or expired reset token")
    exp = rec["expires_at"]
    if exp.tzinfo is None:
        from datetime import timezone
        exp = exp.replace(tzinfo=timezone.utc)
    if exp < now_utc():
        raise HTTPException(400, "Reset token has expired")
    await db.users.update_one(
        {"id": rec["user_id"]},
        {"$set": {"password_hash": hash_pw(body.new_password), "tokens_valid_after": int(now_utc().timestamp())}},
    )
    await db.password_resets.update_one({"id": rec["id"]}, {"$set": {"used": True, "used_at": now_utc()}})
    return {"ok": True}


@router.get("/me")
async def me(request: Request):
    """Returns the signed-in user, or null when logged out (200 either way — no console noise for visitors)."""
    user = await optional_user(request)
    return public_user(user) if user else None
