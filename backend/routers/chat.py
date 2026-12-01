"""Real-time Employee Chat module (channels, DMs, threads, pins, task creation, WebSocket broadcast).

Completely separate from Customer Community and KYC/payment documents.
"""

import logging
import re
import uuid
from collections import defaultdict
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field

from lib.auth import COOKIE, LEGACY_COOKIE, STAFF, areas_for, authenticate_user_token, perm
from lib.db import db
from lib.engine import now_utc
from lib.services import P
from routers.tasks import create_auto_task

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/chat", tags=["chat"])
ws_router = APIRouter(tags=["chat-ws"])

DEFAULT_CHANNELS = [
    ("general", "General", "general"),
    ("property-research", "Property Research", "research"),
    ("inspection-team", "Inspection Team", "inspections"),
    ("verification-desk", "Verification Desk", "verification"),
    ("customer-relations", "Customer Relations", "crm"),
    ("management", "Management", "management"),
    ("urgent-issues", "Urgent Issues", "urgent"),
]


class ChannelIn(BaseModel):
    name: str = Field(min_length=2)
    kind: Literal["general", "research", "inspections", "verification", "crm", "management", "urgent", "property", "customer_restricted", "dm"] = "general"
    property_id: str | None = None
    customer_id: str | None = None
    member_ids: list[str] = []


class MessageIn(BaseModel):
    body: str = Field(min_length=1)
    parent_id: str | None = None
    mentions: list[str] = []
    attachment_ids: list[str] = []


class _Hub:
    def __init__(self):
        self.rooms: dict[str, set[WebSocket]] = defaultdict(set)

    async def join(self, cid: str, ws: WebSocket):
        await ws.accept()
        self.rooms[cid].add(ws)

    def leave(self, cid: str, ws: WebSocket):
        self.rooms[cid].discard(ws)

    async def broadcast(self, cid: str, payload: dict):
        dead = []
        for ws in list(self.rooms.get(cid, ())):
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.rooms[cid].discard(ws)

    async def close_all(self, code: int = 1001):
        for cid in list(self.rooms.keys()):
            for ws in list(self.rooms.get(cid, ())):
                try:
                    await ws.close(code=code)
                except Exception:
                    pass
        self.rooms.clear()


hub = _Hub()


async def _ensure_default_channels():
    if await db.channels.count_documents({}) == 0:
        docs = [
            {
                "id": str(uuid.uuid4()),
                "slug": slug,
                "name": name,
                "kind": kind,
                "property_id": None,
                "customer_id": None,
                "member_ids": [],
                "created_at": now_utc(),
            }
            for slug, name, kind in DEFAULT_CHANNELS
        ]
        await db.channels.insert_many(docs)


@router.get("/channels")
async def list_channels(user: dict = Depends(perm("chat"))):
    await _ensure_default_channels()
    chans = await db.channels.find({}, P).sort("created_at", 1).to_list(200)
    # Restricted rooms / DMs are visible only to listed members or Director
    if user["role"] == "director":
        return chans
    return [c for c in chans if not c.get("member_ids") or user["id"] in c["member_ids"]]


@router.post("/channels")
async def create_channel(body: ChannelIn, user: dict = Depends(perm("chat"))):
    slug = re.sub(r"[^a-z0-9]+", "-", body.name.lower()).strip("-") or uuid.uuid4().hex[:6]
    if await db.channels.find_one({"slug": slug}):
        slug = f"{slug}-{uuid.uuid4().hex[:4]}"
    doc = {
        "id": str(uuid.uuid4()),
        "slug": slug,
        "name": body.name,
        "kind": body.kind,
        "property_id": body.property_id,
        "customer_id": body.customer_id,
        "member_ids": list(set(body.member_ids + ([user["id"]] if body.member_ids else []))),
        "created_by": user["email"],
        "created_at": now_utc(),
    }
    await db.channels.insert_one(dict(doc))
    doc.pop("_id", None)
    return doc


@router.get("/channels/{cid}/messages")
async def get_messages(cid: str, q: str | None = None, pinned: bool = False, user: dict = Depends(perm("chat"))):
    ch = await db.channels.find_one({"id": cid}, P)
    if not ch:
        raise HTTPException(404, "Channel not found")
    if ch.get("member_ids") and user["role"] != "director" and user["id"] not in ch["member_ids"]:
        raise HTTPException(403, "You are not a member of this restricted room")
    flt: dict = {"channel_id": cid}
    if q:
        flt["body"] = {"$regex": re.escape(q), "$options": "i"}
    if pinned:
        flt["pinned"] = True
    msgs = await db.messages.find(flt, P).sort("created_at", -1).to_list(200)
    return list(reversed(msgs))


@router.post("/channels/{cid}/messages")
async def post_message(cid: str, body: MessageIn, user: dict = Depends(perm("chat"))):
    ch = await db.channels.find_one({"id": cid}, P)
    if not ch:
        raise HTTPException(404, "Channel not found")
    if ch.get("member_ids") and user["role"] != "director" and user["id"] not in ch["member_ids"]:
        raise HTTPException(403, "You are not a member of this restricted room")
    # Never expose KYC files in general employee channels
    if body.attachment_ids and ch["kind"] not in ("customer_restricted",):
        kyc_hits = await db.files.count_documents({"id": {"$in": body.attachment_ids}, "kind": "kyc"})
        if kyc_hits:
            raise HTTPException(403, "KYC documents cannot be shared in general channels")
    doc = {
        "id": str(uuid.uuid4()),
        "channel_id": cid,
        "author_id": user["id"],
        "author_email": user["email"],
        "author_name": user["name"],
        "author_role": user["role"],
        "body": body.body,
        "parent_id": body.parent_id,
        "mentions": body.mentions,
        "attachment_ids": body.attachment_ids,
        "pinned": False,
        "created_at": now_utc(),
    }
    await db.messages.insert_one(dict(doc))
    doc.pop("_id", None)
    await hub.broadcast(cid, {**doc, "created_at": doc["created_at"].isoformat()})
    return doc


@router.patch("/messages/{mid}/pin")
async def toggle_pin(mid: str, pinned: bool = True, user: dict = Depends(perm("chat"))):
    res = await db.messages.update_one({"id": mid}, {"$set": {"pinned": pinned}})
    if not res.matched_count:
        raise HTTPException(404, "Message not found")
    return {"ok": True, "pinned": pinned}


@router.post("/messages/{mid}/create-task")
async def task_from_message(mid: str, user: dict = Depends(perm("tasks"))):
    m = await db.messages.find_one({"id": mid}, P)
    if not m:
        raise HTTPException(404, "Message not found")
    t = await create_auto_task(
        title=f"Follow-up: {m['body'][:80]}",
        category="chat_followup",
        priority="medium",
        idempotency_key=f"chat_msg:{mid}",
        created_by=user["email"],
    )
    if not t:
        raise HTTPException(409, "A task has already been created from this message")
    return t


@ws_router.websocket("/ws/chat/{cid}")
async def chat_ws(ws: WebSocket, cid: str):
    tok = ws.cookies.get(COOKIE) or ws.cookies.get(LEGACY_COOKIE)
    u = await authenticate_user_token(tok)
    if not u:
        await ws.close(code=4401)
        return
    if u.get("role") not in STAFF or "chat" not in await areas_for(u):
        await ws.close(code=4403)
        return
    ch = await db.channels.find_one({"id": cid}, P)
    if not ch:
        await ws.close(code=4404)
        return
    if ch.get("member_ids") and u["role"] != "director" and u["id"] not in ch["member_ids"]:
        await ws.close(code=4403)
        return
    await hub.join(cid, ws)
    try:
        while True:
            await ws.receive_text()
    except WebSocketDisconnect:
        pass
    except Exception as exc:
        logger.exception("Unexpected WebSocket error in channel %s for user %s: %s", cid, u.get("id"), exc)
        raise
    finally:
        hub.leave(cid, ws)
