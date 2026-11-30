"""Staff workflow: approvals (editor submissions → reviewer), field verification evidence, role-permission matrix, signed file links."""

import hashlib
import hmac
import time
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from lib.auth import AREAS, SECRET, areas_for, audit, current_user, has_plan, perm, role_perms
from lib.db import db
from lib.engine import now_utc
from lib.services import P, fan_out_new_property, get_property, psf
from lib.storage import signed_download_url

router = APIRouter(tags=["staff"])
EVIDENCE_REQUIRED = {"price": "source verification", "auction_status": "source verification", "possession": "supporting evidence",
                     "society_dues": "source and verification date", "tax_dues": "source and verification date"}


class Decision(BaseModel):
    decision: Literal["approve", "request_changes", "reject"]
    reason: str | None = None


class VerificationIn(BaseModel):
    condition_notes: str
    possession_observed: Literal["vacant", "occupied_borrower", "occupied_tenant", "locked", "not_determined"]
    dues_observed: str | None = None
    dues_source: str | None = None
    file_ids: list[str] = []
    visit_started_at: str | None = None
    visit_ended_at: str | None = None


class PermsIn(BaseModel):
    perms: dict[str, list[str]]


@router.get("/admin/my-areas")
async def my_areas(user: dict = Depends(current_user)):
    if user["role"] == "customer":
        raise HTTPException(403, "Staff only")
    return {"role": user["role"], "areas": await areas_for(user)}


@router.get("/admin/role-permissions")
async def get_perms(user: dict = Depends(perm("staff"))):
    return {"areas": AREAS, "perms": await role_perms()}


@router.put("/admin/role-permissions")
async def put_perms(body: PermsIn, user: dict = Depends(current_user)):
    if user["role"] != "director":
        raise HTTPException(403, "Only a Director can configure role permissions")
    clean = {r: [a for a in v if a in AREAS] for r, v in body.perms.items() if r in ("admin", "editor", "inspector", "support")}
    await db.settings.update_one({"id": "role_permissions"}, {"$set": {"perms": clean, "updated_by": user["email"], "updated_at": now_utc()}}, upsert=True)
    await audit(user, "update", "role_permissions", "matrix", clean)
    return {"ok": True}


async def submit_for_approval(user: dict, kind: str, prop: dict, changes: dict | None, sources: str | None = None) -> dict:
    doc = {"id": str(uuid.uuid4()), "kind": kind, "property_id": prop["id"], "property_piq_id": prop["piq_id"], "property_title": prop["title"],
           "changes": changes, "evidence_needed": sorted({EVIDENCE_REQUIRED[k] for k in (changes or {}) if k in EVIDENCE_REQUIRED}),
           "sources": sources, "status": "pending", "submitted_by": user["email"], "submitted_at": now_utc(), "history": []}
    await db.approvals.insert_one(dict(doc))
    doc.pop("_id", None)
    return doc


@router.get("/admin/approvals")
async def approvals(status: str = "pending", user: dict = Depends(perm("properties"))):
    q = {} if status == "all" else {"status": status}
    if user["role"] == "editor":
        q["submitted_by"] = user["email"]
    return await db.approvals.find(q, P).sort("submitted_at", -1).to_list(1000)


@router.post("/admin/approvals/{aid}/decide")
async def decide(aid: str, body: Decision, user: dict = Depends(perm("approvals"))):
    a = await db.approvals.find_one({"id": aid}, P)
    if not a or a["status"] not in ("pending", "changes_requested"):
        raise HTTPException(404, "Open approval not found")
    if a["submitted_by"] == user["email"] and user["role"] != "director":
        raise HTTPException(403, "You cannot approve your own submission")
    if body.decision != "approve" and not body.reason:
        raise HTTPException(422, "A reason is required")
    status = {"approve": "approved", "request_changes": "changes_requested", "reject": "rejected"}[body.decision]
    p = await get_property(a["property_id"])
    if body.decision == "approve" and p:
        if a["kind"] == "new_property":
            await db.properties.update_one({"id": p["id"]}, {"$set": {"status": "active", "approved_by": user["email"], "approved_at": now_utc()}})
            await fan_out_new_property({**p, "status": "active"})
        else:
            new = {k: v[1] for k, v in (a["changes"] or {}).items()}
            new["price_psf"] = psf({**p, **new})
            if "verification" in new:
                new["is_demo"] = new["verification"] == "demo"
            await db.properties.update_one({"id": p["id"]}, {"$set": {**new, "updated_at": now_utc()}})
    await db.approvals.update_one({"id": aid}, {"$set": {"status": status, "decided_by": user["email"], "decided_at": now_utc(), "reason": body.reason},
                                              "$push": {"history": {"status": status, "by": user["email"], "at": now_utc().isoformat(), "reason": body.reason}}})
    await audit(user, f"approval_{status}", "property", a["property_id"], {"approval": aid, "kind": a["kind"], "changes": a["changes"], "reason": body.reason})
    return {"ok": True, "status": status}


@router.post("/admin/properties/{pid}/verifications")
async def submit_verification(pid: str, body: VerificationIn, user: dict = Depends(perm("verification"))):
    p = await get_property(pid)
    if not p:
        raise HTTPException(404, "Property not found")
    doc = {**body.model_dump(), "id": str(uuid.uuid4()), "property_id": p["id"], "property_piq_id": p["piq_id"], "submitted_by": user["email"],
           "status": "submitted", "created_at": now_utc(),
           "disclaimer": "Factual field observation only. Not a legal title search or legal verification."}
    await db.verifications.insert_one(dict(doc))
    doc.pop("_id", None)
    await audit(user, "submit", "verification", doc["id"], {"property": p["piq_id"], "possession_observed": body.possession_observed})
    return doc


@router.get("/admin/verifications")
async def verifications(user: dict = Depends(perm("verification"))):
    q = {"submitted_by": user["email"]} if user["role"] == "inspector" else {}
    return await db.verifications.find(q, P).sort("created_at", -1).to_list(1000)


@router.patch("/admin/verifications/{vid}")
async def review_verification(vid: str, body: Decision, user: dict = Depends(perm("approvals"))):
    status = {"approve": "accepted", "request_changes": "correction_requested", "reject": "rejected"}[body.decision]
    res = await db.verifications.update_one({"id": vid}, {"$set": {"status": status, "reviewed_by": user["email"], "review_reason": body.reason, "reviewed_at": now_utc()}})
    if not res.matched_count:
        raise HTTPException(404, "Verification not found")
    await audit(user, f"verification_{status}", "verification", vid, {"reason": body.reason})
    return {"ok": True}


# ---------------- signed, time-limited file links ----------------
def sign(fid: str, exp: int) -> str:
    return hmac.new(SECRET.encode(), f"{fid}:{exp}".encode(), hashlib.sha256).hexdigest()[:32]


@router.get("/files/{fid}/link")
async def file_link(fid: str, user: dict = Depends(current_user)):
    f = await db.files.find_one({"id": fid}, P)
    if not f:
        raise HTTPException(404, "File not found")
    staff_areas = await areas_for(user) if user["role"] != "customer" else []
    allowed = (f["kind"] == "document" and has_plan(user, "essential")) or (f["kind"] == "kyc" and ("kyc" in staff_areas or f.get("owner_id") == user["id"])) \
        or (f["kind"] in ("notice", "evidence", "document", "photo") and user["role"] != "customer")
    if not allowed:
        raise HTTPException(403, "You do not have access to this file")
    await db.file_access.insert_one({"file_id": fid, "user_id": user["id"], "user_email": user["email"], "kind": f["kind"], "at": now_utc()})
    return {"url": signed_download_url(f, expires_in=600, local_signer=sign), "expires_in": 600}
