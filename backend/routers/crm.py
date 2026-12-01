"""Complete CRM module: Customer Master Record, RM portfolios, assignments, handovers, notes, tags, and global search."""

import re
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from lib.auth import STAFF, audit, public_user, perm
from lib.dates import today_iso
from lib.db import db
from lib.engine import now_utc
from lib.notify import notify
from lib.services import P, get_property

router = APIRouter(prefix="/crm", tags=["crm"])


class NoteIn(BaseModel):
    note: str = Field(min_length=1)
    tags: list[str] | None = None
    next_follow_up: str | None = None


class AssignIn(BaseModel):
    rm_id: str | None = None
    reason: str | None = None


class HandoverIn(BaseModel):
    to_staff_id: str
    kind: Literal["temporary", "permanent", "leave_coverage"] = "permanent"
    reason: str = Field(min_length=2)
    return_date: str | None = None


async def _log_activity(customer_id: str, actor: dict, kind: str, summary: str, meta: dict | None = None) -> None:
    await db.customer_activities.insert_one({
        "id": str(uuid.uuid4()),
        "customer_id": customer_id,
        "actor_id": actor["id"],
        "actor_email": actor["email"],
        "kind": kind,
        "summary": summary,
        "meta": meta or {},
        "created_at": now_utc(),
    })


@router.get("/customers")
async def crm_customers(
    q: str | None = None,
    plan: str | None = None,
    rm_id: str | None = None,
    tag: str | None = None,
    page: int = Query(1, ge=1),
    limit: int = Query(50, ge=1, le=200),
    user: dict = Depends(perm("crm")),
):
    flt: dict = {"role": "customer"}
    if q:
        rx = {"$regex": re.escape(q), "$options": "i"}
        flt["$or"] = [{"name": rx}, {"email": rx}, {"phone": rx}, {"city": rx}]
    if plan:
        flt["plan"] = plan
    if rm_id == "unassigned":
        flt["assigned_rm_id"] = None
    elif rm_id:
        flt["assigned_rm_id"] = rm_id
    if tag:
        flt["tags"] = tag
    total = await db.users.count_documents(flt)
    items = await db.users.find(flt, {"_id": 0, "password_hash": 0}).sort("created_at", -1).skip((page - 1) * limit).limit(limit).to_list(limit)
    return {"items": [public_user(u) for u in items], "total": total, "page": page, "limit": limit}


@router.get("/customers/{uid}")
async def crm_customer_workspace(uid: str, user: dict = Depends(perm("crm"))):
    u = await db.users.find_one({"id": uid}, {"_id": 0, "password_hash": 0})
    if not u:
        raise HTTPException(404, "Customer not found")
    favs = await db.favourites.find({"user_id": uid}, P).to_list(200)
    fav_props = [p for p in [await get_property(f["property_id"]) for f in favs] if p]
    return {
        "customer": public_user(u),
        "requirements": await db.requirements.find({"user_id": uid}, P).sort("created_at", -1).to_list(100),
        "favourites": fav_props,
        "enquiries": await db.enquiries.find({"$or": [{"user_id": uid}, {"email": u["email"]}]}, P).sort("created_at", -1).to_list(200),
        "inspections": await db.inspections.find({"user_id": uid}, P).sort("created_at", -1).to_list(200),
        "kyc": await db.kyc.find_one({"user_id": uid}, {"_id": 0, "file_path": 0}),
        "subscriptions": await db.subscriptions.find({"user_id": uid}, P).sort("created_at", -1).to_list(50),
        "payments": await db.payments.find({"user_id": uid}, P).sort("created_at", -1).to_list(100),
        "notifications": await db.notifications.find({"user_id": uid}, P).sort("created_at", -1).to_list(100),
        "notes": await db.customer_notes.find({"customer_id": uid}, P).sort("created_at", -1).to_list(200),
        "tasks": await db.tasks.find({"customer_id": uid}, P).sort("created_at", -1).to_list(200),
        "assignments": await db.customer_assignments.find({"customer_id": uid}, P).sort("created_at", -1).to_list(100),
        "handovers": await db.customer_handovers.find({"customer_id": uid}, P).sort("created_at", -1).to_list(100),
        "activities": await db.customer_activities.find({"customer_id": uid}, P).sort("created_at", -1).to_list(200),
    }


@router.post("/customers/{uid}/notes")
async def add_customer_note(uid: str, body: NoteIn, user: dict = Depends(perm("crm"))):
    u = await db.users.find_one({"id": uid}, P)
    if not u:
        raise HTTPException(404, "Customer not found")
    doc = {
        "id": str(uuid.uuid4()),
        "customer_id": uid,
        "author_id": user["id"],
        "author_email": user["email"],
        "author_name": user["name"],
        "note": body.note,
        "created_at": now_utc(),
    }
    await db.customer_notes.insert_one(dict(doc))
    upd: dict = {"last_interaction_at": now_utc()}
    if body.tags is not None:
        upd["tags"] = body.tags
    if body.next_follow_up is not None:
        upd["next_follow_up"] = body.next_follow_up
    await db.users.update_one({"id": uid}, {"$set": upd})
    await _log_activity(uid, user, "note", f"Note added: {body.note[:80]}", {"next_follow_up": body.next_follow_up})
    doc.pop("_id", None)
    return doc


class TagsIn(BaseModel):
    tags: list[str] = Field(default_factory=list, max_length=30)


@router.patch("/customers/{uid}/tags")
async def update_customer_tags(uid: str, body: TagsIn, user: dict = Depends(perm("crm"))):
    u = await db.users.find_one({"id": uid}, P)
    if not u:
        raise HTTPException(404, "Customer not found")
    cleaned: list[str] = []
    seen: set[str] = set()
    for raw in body.tags:
        norm = " ".join(raw.split())[:40]
        if not norm:
            continue
        low = norm.lower()
        if low in seen:
            continue
        seen.add(low)
        cleaned.append(norm)
    await db.users.update_one({"id": uid}, {"$set": {"tags": cleaned, "updated_at": now_utc()}})
    await _log_activity(uid, user, "tags", f"Tags updated ({len(cleaned)})", {"tags": cleaned})
    await audit(user, "update_tags", "customer", uid, {"tags": cleaned})
    return {"ok": True, "tags": cleaned}


@router.post("/customers/{uid}/assign")
async def assign_rm(uid: str, body: AssignIn, user: dict = Depends(perm("crm"))):
    u = await db.users.find_one({"id": uid}, P)
    if not u:
        raise HTTPException(404, "Customer not found")
    rm = None
    if body.rm_id:
        rm = await db.users.find_one({"id": body.rm_id, "role": {"$in": list(STAFF)}}, P)
        if not rm:
            raise HTTPException(404, "Staff member not found")
    rec = {
        "id": str(uuid.uuid4()),
        "customer_id": uid,
        "from_rm_id": u.get("assigned_rm_id"),
        "to_rm_id": rm["id"] if rm else None,
        "to_rm_name": rm["name"] if rm else None,
        "reason": body.reason,
        "assigned_by": user["email"],
        "created_at": now_utc(),
    }
    await db.customer_assignments.insert_one(dict(rec))
    await db.users.update_one(
        {"id": uid},
        {"$set": {"assigned_rm_id": rm["id"] if rm else None, "assigned_rm_name": rm["name"] if rm else None}},
    )
    await _log_activity(uid, user, "assignment", f"RM assigned to {rm['name'] if rm else 'Unassigned'}", {"reason": body.reason})
    await audit(user, "assign_rm", "customer", uid, {"rm_id": body.rm_id, "reason": body.reason})
    rec.pop("_id", None)
    return rec


@router.post("/customers/{uid}/handover")
async def handover_customer(uid: str, body: HandoverIn, user: dict = Depends(perm("crm"))):
    u = await db.users.find_one({"id": uid}, P)
    if not u:
        raise HTTPException(404, "Customer not found")
    target = await db.users.find_one({"id": body.to_staff_id, "role": {"$in": list(STAFF)}}, P)
    if not target:
        raise HTTPException(404, "Target staff member not found")
    rec = {
        "id": str(uuid.uuid4()),
        "customer_id": uid,
        "from_staff_id": u.get("assigned_rm_id"),
        "to_staff_id": target["id"],
        "to_staff_name": target["name"],
        "kind": body.kind,
        "reason": body.reason,
        "return_date": body.return_date,
        "acknowledged": False,
        "initiated_by": user["email"],
        "created_at": now_utc(),
    }
    await db.customer_handovers.insert_one(dict(rec))
    # Transfer open tasks and RM ownership without losing history
    await db.tasks.update_many(
        {"customer_id": uid, "status": {"$nin": ["completed", "cancelled"]}},
        {"$set": {"assigned_to": target["id"], "updated_at": now_utc()}},
    )
    await db.users.update_one(
        {"id": uid},
        {"$set": {"assigned_rm_id": target["id"], "assigned_rm_name": target["name"]}},
    )
    await _log_activity(uid, user, "handover", f"{body.kind.replace('_', ' ').title()} handover to {target['name']}: {body.reason}")
    await notify(target, "status_change", f"Customer handover: {u['name']}", [f"Reason: {body.reason}", "Please acknowledge in CRM."])
    await audit(user, "handover", "customer", uid, {"to": target["email"], "kind": body.kind})
    rec.pop("_id", None)
    return rec


@router.post("/handovers/{hid}/acknowledge")
async def acknowledge_handover(hid: str, user: dict = Depends(perm("crm"))):
    res = await db.customer_handovers.update_one(
        {"id": hid, "to_staff_id": user["id"]},
        {"$set": {"acknowledged": True, "acknowledged_at": now_utc()}},
    )
    if not res.matched_count:
        raise HTTPException(404, "Handover not found")
    return {"ok": True}


@router.get("/rm/portfolio")
async def rm_portfolio(user: dict = Depends(perm("crm"))):
    my_customers = await db.users.find({"role": "customer", "assigned_rm_id": user["id"]}, {"_id": 0, "password_hash": 0}).to_list(500)
    cids = [c["id"] for c in my_customers]
    today = today_iso()
    open_tasks = await db.tasks.find({"assigned_to": user["id"], "status": {"$nin": ["completed", "cancelled"]}}, P).to_list(200)
    overdue_tasks = [t for t in open_tasks if t.get("due_date") and t["due_date"] < today]
    pending_inspections = await db.inspections.find({"user_id": {"$in": cids}, "status": {"$in": ["requested", "under_review", "coordinating"]}}, P).to_list(200) if cids else []
    unresolved_enquiries = await db.enquiries.find({"user_id": {"$in": cids}, "status": {"$nin": ["closed", "completed", "rejected"]}}, P).to_list(200) if cids else []
    return {
        "customers": [public_user(c) for c in my_customers],
        "open_tasks": open_tasks,
        "overdue_tasks": overdue_tasks,
        "pending_inspections": pending_inspections,
        "unresolved_enquiries": unresolved_enquiries,
    }


@router.get("/search")
async def global_crm_search(q: str = Query(min_length=2), user: dict = Depends(perm("crm"))):
    rx = {"$regex": re.escape(q), "$options": "i"}
    customers = await db.users.find({"role": "customer", "$or": [{"name": rx}, {"email": rx}, {"phone": rx}]}, {"_id": 0, "password_hash": 0}).limit(15).to_list(15)
    properties = await db.properties.find({"$or": [{"piq_id": rx}, {"title": rx}, {"locality": rx}, {"bank": rx}]}, P).limit(15).to_list(15)
    inspections = await db.inspections.find({"$or": [{"ref": rx}, {"user_name": rx}, {"property_piq_id": rx}]}, P).limit(15).to_list(15)
    tasks = await db.tasks.find({"$or": [{"ref": rx}, {"title": rx}]}, P).limit(15).to_list(15)
    enquiries = await db.enquiries.find({"$or": [{"ref": rx}, {"name": rx}, {"email": rx}]}, P).limit(15).to_list(15)
    return {
        "customers": [public_user(c) for c in customers],
        "properties": properties,
        "inspections": inspections,
        "tasks": tasks,
        "enquiries": enquiries,
    }
