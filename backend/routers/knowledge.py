"""Employee Knowledge Centre (internal SOPs, versioning, approval)."""

import re
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from lib.auth import audit, perm
from lib.db import db
from lib.engine import now_utc
from lib.services import P

router = APIRouter(prefix="/knowledge", tags=["knowledge"])

KB_SECTIONS = [
    "Property Data Entry",
    "Auction Research",
    "Inspection SOP",
    "KYC SOP",
    "Verification SOP",
    "Legal Procedure References",
    "Customer Communication",
    "RM Workflows",
    "Membership Procedures",
    "Escalation Procedures",
    "Support Documentation",
]


class KbArticleIn(BaseModel):
    slug: str = Field(min_length=2)
    title: str = Field(min_length=3)
    category: str
    body: str = Field(min_length=10)
    status: Literal["draft", "approved"] = "approved"


@router.get("/sections")
async def kb_sections(user: dict = Depends(perm("knowledge"))):
    return KB_SECTIONS


@router.get("/articles")
async def list_kb(category: str | None = None, q: str | None = None, user: dict = Depends(perm("knowledge"))):
    flt: dict = {}
    if category:
        flt["category"] = category
    if q:
        rx = {"$regex": re.escape(q), "$options": "i"}
        flt["$or"] = [{"title": rx}, {"body": rx}, {"category": rx}]
    return await db.knowledge_articles.find(flt, P).sort("updated_at", -1).to_list(300)


@router.get("/articles/{slug}")
async def get_kb(slug: str, user: dict = Depends(perm("knowledge"))):
    doc = await db.knowledge_articles.find_one({"slug": slug}, P)
    if not doc:
        raise HTTPException(404, "Knowledge article not found")
    return doc


@router.post("/articles")
async def upsert_kb(body: KbArticleIn, user: dict = Depends(perm("knowledge"))):
    existing = await db.knowledge_articles.find_one({"slug": body.slug}, P)
    version = (existing.get("version", 0) + 1) if existing else 1
    doc = {
        **body.model_dump(),
        "id": existing["id"] if existing else str(uuid.uuid4()),
        "version": version,
        "author": user["email"],
        "updated_at": now_utc(),
    }
    await db.knowledge_articles.update_one({"slug": body.slug}, {"$set": doc}, upsert=True)
    await audit(user, "upsert", "knowledge_article", body.slug, {"version": version})
    return doc


@router.delete("/articles/{slug}")
async def delete_kb(slug: str, user: dict = Depends(perm("content"))):
    await db.knowledge_articles.delete_one({"slug": slug})
    await audit(user, "delete", "knowledge_article", slug)
    return {"ok": True}
