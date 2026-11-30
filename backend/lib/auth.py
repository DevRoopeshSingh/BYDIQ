"""Cookie-JWT auth, role permissions, audit logging."""

import os
import uuid
from datetime import timedelta, timezone

import jwt
from fastapi import Depends, HTTPException, Request, Response
from passlib.context import CryptContext

from lib.db import db
from lib.engine import now_utc

pwd = CryptContext(schemes=["pbkdf2_sha256"], deprecated="auto")
COOKIE = "bydiq_session"
LEGACY_COOKIE = "aiq_session"
SECRET = os.environ.get("JWT_SECRET", "")
if not SECRET:
    raise RuntimeError("JWT_SECRET environment variable must be set")
STAFF = {"director", "admin", "editor", "inspector", "support"}

AREAS = [
    "properties", "auctions", "data", "content", "customers", "enquiries", "comms",
    "reports", "commercial", "staff", "audit", "kyc", "inspections", "verification",
    "approvals", "crm", "tasks", "chat", "knowledge", "settings",
]
# Defaults; the Director can override per role via db.settings {id: "role_permissions"}. Director always has every area.
DEFAULT_PERMS = {
    "admin": [a for a in AREAS if a not in ("staff", "settings")],
    "editor": ["properties", "auctions", "data", "content", "reports", "tasks", "chat", "knowledge"],
    "inspector": ["verification", "inspections", "reports", "tasks", "chat", "knowledge"],
    "support": ["customers", "crm", "enquiries", "comms", "reports", "inspections", "kyc", "tasks", "chat", "knowledge"],
}


async def role_perms() -> dict:
    doc = await db.settings.find_one({"id": "role_permissions"}, {"_id": 0})
    return {**DEFAULT_PERMS, **((doc or {}).get("perms") or {})}


async def areas_for(user: dict) -> list[str]:
    if user["role"] == "director":
        return AREAS
    return (await role_perms()).get(user["role"], [])


DEFAULT_PREFS = {
    "channels": "both", "frequency": "instant", "email_consent": True, "whatsapp_consent": False, "consent_at": None,
    "types": {"new_match": True, "price_drop": True, "auction_reminder": True, "inspection": True, "status_change": True},
}


def hash_pw(p: str) -> str:
    return pwd.hash(p)


def verify_pw(p: str, h: str) -> bool:
    return pwd.verify(p, h)


def set_session(request: Request, resp: Response, user_id: str) -> None:
    now = now_utc()
    token = jwt.encode({"sub": user_id, "iat": int(now.timestamp()), "exp": now + timedelta(days=7)}, SECRET, algorithm="HS256")
    secure = request.headers.get("x-forwarded-proto", request.url.scheme) == "https"
    resp.set_cookie(COOKIE, token, httponly=True, samesite="lax", secure=secure, max_age=7 * 86400, path="/")


def public_user(u: dict) -> dict:
    return {
        k: u.get(k)
        for k in (
            "id", "email", "name", "phone", "role", "created_at", "city",
            "plan_expires_at", "inspection_restricted", "assigned_rm_id",
            "assigned_rm_name", "tags", "email_verified", "mfa_enabled",
        )
    } | {
        "plan": effective_plan(u),
        "prefs": {**DEFAULT_PREFS, **(u.get("prefs") or {})},
    }


async def optional_user(request: Request) -> dict | None:
    tok = request.cookies.get(COOKIE) or request.cookies.get(LEGACY_COOKIE)
    if not tok:
        return None
    try:
        payload = jwt.decode(tok, SECRET, algorithms=["HS256"])
        sub = payload["sub"]
    except jwt.PyJWTError:
        return None
    u = await db.users.find_one({"id": sub, "active": {"$ne": False}}, {"_id": 0})
    if not u:
        return None
    min_iat = u.get("tokens_valid_after")
    if min_iat and payload.get("iat") and payload["iat"] < min_iat:
        return None
    return u


async def current_user(request: Request) -> dict:
    u = await optional_user(request)
    if not u:
        raise HTTPException(401, "Please sign in to continue")
    return u


def perm(area: str):
    async def dep(user: dict = Depends(current_user)) -> dict:
        if area in await areas_for(user):
            return user
        raise HTTPException(403, f"Your role ({user['role']}) cannot access {area}")
    return dep


PLAN_RANK = {"free": 0, "essential": 1, "premium": 2}


def effective_plan(user: dict | None) -> str:
    """Paid plans lapse to free once plan_expires_at passes (cancelled subs keep access until period end)."""
    if not user:
        return "free"
    if user["role"] in STAFF:
        return "premium"
    p = user.get("plan") or "free"
    exp = user.get("plan_expires_at")
    if p != "free" and exp is not None:
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        if exp < now_utc():
            return "free"
    return p


def plan_level(user: dict | None) -> int:
    return PLAN_RANK[effective_plan(user)]


def has_plan(user: dict | None, plan: str) -> bool:
    return plan_level(user) >= PLAN_RANK[plan]


async def audit(actor: dict, action: str, entity: str, entity_id: str, details: dict | None = None) -> None:
    await db.audit_logs.insert_one({"id": str(uuid.uuid4()), "actor_id": actor["id"], "actor_email": actor["email"],
                                    "actor_role": actor["role"], "action": action, "entity": entity, "entity_id": entity_id,
                                    "details": details or {}, "created_at": now_utc()})
