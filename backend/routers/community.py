"""Customer Community Forum (completely isolated from internal employee chat and CRM)."""

import re
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from lib.auth import STAFF, audit, current_user, optional_user
from lib.db import db
from lib.engine import now_utc
from lib.services import P

router = APIRouter(prefix="/community", tags=["community"])

CATEGORIES = [
    "Bank Auction Basics",
    "Property Due Diligence",
    "Auction Experiences",
    "EMD and Financing",
    "Possession and Legal Questions",
    "Mumbai and Navi Mumbai Opportunities",
    "Commercial Auction Properties",
    "General Questions",
]


class PostIn(BaseModel):
    title: str = Field(min_length=4, max_length=180)
    category: str
    body: str = Field(min_length=10, max_length=5000)
    property_id: str | None = None


class CommentIn(BaseModel):
    body: str = Field(min_length=2, max_length=2000)
    parent_id: str | None = None


class ModerateIn(BaseModel):
    status: Literal["published", "hidden", "locked"]
    reason: str | None = None


@router.get("/categories")
async def categories():
    return CATEGORIES


@router.get("/posts")
async def list_posts(
    category: str | None = None,
    q: str | None = None,
    property_id: str | None = None,
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=50),
):
    flt: dict = {"status": {"$ne": "hidden"}}
    if category:
        flt["category"] = category
    if property_id:
        flt["property_id"] = property_id
    if q:
        rx = {"$regex": re.escape(q), "$options": "i"}
        flt["$or"] = [{"title": rx}, {"body": rx}]
    total = await db.community_posts.count_documents(flt)
    items = await db.community_posts.find(flt, P).sort("created_at", -1).skip((page - 1) * limit).limit(limit).to_list(limit)
    return {"items": items, "total": total, "page": page, "limit": limit}


@router.post("/posts")
async def create_post(body: PostIn, user: dict = Depends(current_user)):
    if body.category not in CATEGORIES:
        raise HTTPException(422, "Invalid community category")
    doc = {
        "id": str(uuid.uuid4()),
        "title": body.title,
        "category": body.category,
        "body": body.body,
        "property_id": body.property_id,
        "author_id": user["id"],
        "author_name": user["name"],
        "status": "published",
        "reports": 0,
        "comment_count": 0,
        "created_at": now_utc(),
    }
    await db.community_posts.insert_one(dict(doc))
    doc.pop("_id", None)
    return doc


@router.get("/posts/{pid}")
async def get_post(pid: str):
    post = await db.community_posts.find_one({"id": pid, "status": {"$ne": "hidden"}}, P)
    if not post:
        raise HTTPException(404, "Post not found")
    comments = await db.community_comments.find({"post_id": pid, "hidden": {"$ne": True}}, P).sort("created_at", 1).to_list(300)
    return {**post, "comments": comments}


@router.post("/posts/{pid}/comments")
async def add_comment(pid: str, body: CommentIn, user: dict = Depends(current_user)):
    post = await db.community_posts.find_one({"id": pid, "status": "published"}, P)
    if not post:
        raise HTTPException(404, "Open post not found")
    doc = {
        "id": str(uuid.uuid4()),
        "post_id": pid,
        "parent_id": body.parent_id,
        "author_id": user["id"],
        "author_name": user["name"],
        "body": body.body,
        "hidden": False,
        "created_at": now_utc(),
    }
    await db.community_comments.insert_one(dict(doc))
    await db.community_posts.update_one({"id": pid}, {"$inc": {"comment_count": 1}})
    doc.pop("_id", None)
    return doc


@router.post("/posts/{pid}/report")
async def report_post(pid: str, user: dict = Depends(current_user)):
    res = await db.community_posts.update_one({"id": pid}, {"$inc": {"reports": 1}})
    if not res.matched_count:
        raise HTTPException(404, "Post not found")
    return {"ok": True}


@router.get("/moderation/posts")
async def list_moderation_posts(
    status: Literal["reported", "published", "hidden", "locked", "all"] = "reported",
    q: str | None = None,
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=50),
    user: dict = Depends(current_user),
):
    if user["role"] not in STAFF:
        raise HTTPException(403, "Staff only")
    flt: dict = {}
    if status == "reported":
        flt["reports"] = {"$gt": 0}
    elif status != "all":
        flt["status"] = status
    if q:
        rx = {"$regex": re.escape(q), "$options": "i"}
        flt["$or"] = [{"title": rx}, {"body": rx}, {"author_name": rx}]
    total = await db.community_posts.count_documents(flt)
    sort = [("reports", -1), ("created_at", -1)] if status == "reported" else [("created_at", -1)]
    items = await db.community_posts.find(flt, P).sort(sort).skip((page - 1) * limit).limit(limit).to_list(limit)
    return {"items": items, "total": total, "page": page, "limit": limit}


@router.patch("/posts/{pid}/moderate")
async def moderate_post(pid: str, body: ModerateIn, user: dict = Depends(current_user)):
    if user["role"] not in STAFF:
        raise HTTPException(403, "Staff only")
    now = now_utc()
    res = await db.community_posts.update_one(
        {"id": pid},
        {
            "$set": {
                "status": body.status,
                "moderated_by": user["email"],
                "moderated_by_id": user["id"],
                "moderation_reason": body.reason,
                "moderated_at": now,
            },
            "$push": {
                "moderation_history": {
                    "status": body.status,
                    "reason": body.reason,
                    "by": user["email"],
                    "by_id": user["id"],
                    "at": now.isoformat(),
                }
            },
        },
    )
    if not res.matched_count:
        raise HTTPException(404, "Post not found")
    await audit(user, "moderate", "community_post", pid, {"status": body.status, "reason": body.reason})
    return {"ok": True, "status": body.status}
