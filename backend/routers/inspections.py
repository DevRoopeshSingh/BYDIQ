"""Inspections (staff-allocated slots, never self-booked), KYC, and the late-cancellation / no-show policy."""

import logging
import uuid
from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field

from lib.auth import audit, current_user, has_plan, perm
from lib.db import db
from lib.engine import now_utc
from lib.notify import notify
from lib.services import P, get_property
from lib.storage import put_object

logger = logging.getLogger(__name__)

router = APIRouter(tags=["inspections"])
LATE_HOURS = 3
FEE = 500
KYC_DOCS = ["PAN card", "Aadhaar (masked)", "Passport", "Driving licence", "Voter ID"]
ALLOWED_MIME = {"image/jpeg", "image/png", "application/pdf"}


class InspectionIn(BaseModel):
    property_id: str
    preferred_notes: str | None = None
    policy_ack: bool


class CustomerAction(BaseModel):
    action: Literal["cancel", "reschedule"]
    reason: str | None = None


class StaffAction(BaseModel):
    action: Literal["review", "coordinating", "schedule", "complete", "no_show", "cancel", "decline_request"]
    allocated_at: str | None = None  # ISO datetime chosen by BYDIQ after bank coordination
    coordinator: str | None = None
    note: str | None = None


class KycDecision(BaseModel):
    decision: Literal["approved", "rejected"]
    reason: str | None = None


class IncidentDecision(BaseModel):
    fee_status: Literal["approved", "waived"] | None = None
    lift_restriction: bool = False
    note: str | None = None


class AppealIn(BaseModel):
    text: str


def _aware(d):
    return d if d is None or d.tzinfo else d.replace(tzinfo=timezone.utc)


async def _record_incident(user_id: str, kind: str, insp: dict, actor: str) -> dict:
    n = await db.incidents.count_documents({"user_id": user_id, "voided": {"$ne": True}}) + 1
    outcome = "warning_1" if n == 1 else "warning_2" if n == 2 else "fee_and_restriction"
    doc = {"id": str(uuid.uuid4()), "user_id": user_id, "inspection_id": insp["id"], "inspection_ref": insp["ref"], "kind": kind, "number": n,
           "outcome": outcome, "fee_amount": FEE if n >= 3 else 0, "fee_status": "pending_approval" if n >= 3 else None,
           "appeal": None, "created_at": now_utc(), "recorded_by": actor}
    await db.incidents.insert_one(dict(doc))
    if n >= 3:
        await db.users.update_one({"id": user_id}, {"$set": {"inspection_restricted": True}})
    user = await db.users.find_one({"id": user_id}, P)
    if user:
        msg = {"warning_1": "This is Warning 1 under the inspection policy.", "warning_2": "This is Warning 2 under the inspection policy.",
               "fee_and_restriction": f"A ₹{FEE} fee has been recorded for staff review and new inspection requests are paused until review. No charge is made automatically."}[outcome]
        await notify(user, "inspection", f"Inspection policy notice — {insp['ref']}",
                     [f"A {kind.replace('_', ' ')} was recorded for inspection {insp['ref']}.", msg, "You can submit an appeal or explanation from your dashboard."],
                     key=f"incident:{doc['id']}")
    return doc


# ---------------- customer ----------------
@router.get("/me/inspections")
async def my_inspections(user: dict = Depends(current_user)):
    return {"inspections": await db.inspections.find({"user_id": user["id"]}, P).sort("created_at", -1).to_list(200),
            "incidents": await db.incidents.find({"user_id": user["id"]}, P).sort("created_at", -1).to_list(100),
            "kyc": await db.kyc.find_one({"user_id": user["id"]}, {"_id": 0, "file_path": 0}),
            "kyc_documents": KYC_DOCS, "restricted": bool(user.get("inspection_restricted")),
            "policy": f"Cancelling within {LATE_HOURS} hours of the allocated time, or not attending, is a qualifying incident. 1st: Warning 1. 2nd: Warning 2. Subsequent: ₹{FEE} fee recorded for staff approval and new requests paused until review. Warnings are account-wide."}


@router.post("/me/inspections")
async def request_inspection(body: InspectionIn, user: dict = Depends(current_user)):
    if not has_plan(user, "essential"):
        raise HTTPException(402, "Inspection coordination is included with Essential and Premium.")
    if user.get("inspection_restricted"):
        raise HTTPException(403, "New inspection requests are paused pending staff review of policy incidents.")
    if not body.policy_ack:
        raise HTTPException(422, "Please acknowledge the inspection cancellation and no-show policy.")
    p = await get_property(body.property_id)
    if not p or p["status"] != "active":
        raise HTTPException(404, "Property not found")
    if await db.inspections.find_one({"user_id": user["id"], "property_id": p["id"], "status": {"$in": ["requested", "under_review", "coordinating", "scheduled"]}}):
        raise HTTPException(409, "You already have an open inspection request for this property.")
    n = await db.counters.find_one_and_update({"id": "ins"}, {"$inc": {"seq": 1}}, upsert=True, return_document=True)
    kyc = await db.kyc.find_one({"user_id": user["id"]}, P)
    doc = {"id": str(uuid.uuid4()), "ref": f"INS-{1000 + n['seq']}", "user_id": user["id"], "user_email": user["email"], "user_name": user["name"],
           "user_phone": user.get("phone"), "property_id": p["id"], "property_piq_id": p["piq_id"], "property_title": p["title"],
           "preferred_notes": body.preferred_notes, "status": "requested", "kyc_status": (kyc or {}).get("status", "not_submitted"),
           "allocated_at": None, "coordinator": None, "customer_request": None, "policy_ack_at": now_utc(),
           "history": [{"status": "requested", "at": now_utc().isoformat(), "by": user["email"], "note": body.preferred_notes}], "created_at": now_utc()}
    await db.inspections.insert_one(dict(doc))
    doc.pop("_id", None)
    await notify(user, "inspection", f"Inspection request received — {doc['ref']}",
                 [f"Property: {p['title']} ({p['piq_id']})", "BYDIQ will review your request and KYC, coordinate with the bank's authorised officer and allocate the date and time.",
                  "Your preferred timing is a request only, not a confirmed slot."], p, key=f"ins_req:{doc['id']}")
    from routers.tasks import create_auto_task
    await create_auto_task(
        title=f"Coordinate inspection {doc['ref']} ({p['piq_id']})",
        category="inspection_coordination",
        priority="high",
        idempotency_key=f"ins_coord:{doc['id']}",
        customer_id=user["id"],
        property_id=p["id"],
        inspection_id=doc["id"],
    )
    return doc


@router.post("/me/inspections/{iid}/request")
async def customer_request(iid: str, body: CustomerAction, user: dict = Depends(current_user)):
    i = await db.inspections.find_one({"id": iid, "user_id": user["id"]}, P)
    if not i or i["status"] in ("completed", "cancelled", "no_show"):
        raise HTTPException(404, "Open inspection not found")
    upd: dict = {"customer_request": {"action": body.action, "reason": body.reason, "at": now_utc().isoformat()}}
    if body.action == "cancel":
        alloc = _aware(datetime.fromisoformat(i["allocated_at"])) if i.get("allocated_at") else None
        late = bool(alloc and i["status"] == "scheduled" and alloc - now_utc() < timedelta(hours=LATE_HOURS))
        upd["status"] = "cancelled"
        if late:
            await _record_incident(user["id"], "late_cancellation", i, user["email"])
    await db.inspections.update_one({"id": iid}, {"$set": upd, "$push": {"history": {"status": upd.get("status", "reschedule_requested"),
                                    "at": now_utc().isoformat(), "by": user["email"], "note": body.reason}}})
    return await db.inspections.find_one({"id": iid}, P)


@router.post("/me/kyc")
async def submit_kyc(doc_type: str = Form(...), doc_number: str = Form(...), consent: bool = Form(...), file: UploadFile = File(...),
                     user: dict = Depends(current_user)):
    if not consent:
        raise HTTPException(422, "Consent is required to process KYC")
    if doc_type not in KYC_DOCS:
        raise HTTPException(422, "Unsupported document type")
    data = await file.read()
    if file.content_type not in ALLOWED_MIME or len(data) > 5 * 1024 * 1024:
        raise HTTPException(422, "Upload a JPG, PNG or PDF under 5 MB")
    if not (data[:4] == b"%PDF" or data[:3] == b"\xff\xd8\xff" or data[:8] == b"\x89PNG\r\n\x1a\n"):
        raise HTTPException(422, "File content does not match an allowed type")
    fid = str(uuid.uuid4())
    try:
        stored = put_object(fid, "kyc", data, file.content_type)
    except Exception as exc:
        logger.error("KYC storage failed for user %s: %s", user["id"], exc)
        raise HTTPException(502, "Could not store KYC document. Please try again.")
    await db.files.insert_one({
        "id": fid,
        "property_id": None,
        "owner_id": user["id"],
        "kyc_user_id": user["id"],
        "kind": "kyc",
        "filename": file.filename,
        "content_type": file.content_type,
        "size": len(data),
        "path": stored["path"],
        "storage": stored["storage"],
        "s3_key": stored["s3_key"],
        "public": False,
        "created_at": now_utc(),
    })
    rec = {"user_id": user["id"], "user_email": user["email"], "user_name": user["name"], "doc_type": doc_type,
           "doc_number_masked": "X" * max(0, len(doc_number) - 4) + doc_number[-4:], "file_id": fid, "status": "submitted",
           "consent_at": now_utc(), "reason": None, "submitted_at": now_utc(), "retention": "Deleted 24 months after last inspection unless law requires longer"}
    await db.kyc.update_one({"user_id": user["id"]}, {"$set": rec, "$push": {"history": {"status": "submitted", "at": now_utc().isoformat()}}}, upsert=True)
    await db.inspections.update_many({"user_id": user["id"], "status": {"$in": ["requested", "under_review"]}}, {"$set": {"kyc_status": "submitted"}})
    return {"status": "submitted", "doc_number_masked": rec["doc_number_masked"]}


@router.post("/me/incidents/{nid}/appeal")
async def appeal(nid: str, body: AppealIn, user: dict = Depends(current_user)):
    res = await db.incidents.update_one({"id": nid, "user_id": user["id"]}, {"$set": {"appeal": {"text": body.text, "at": now_utc().isoformat(), "status": "pending"}}})
    if not res.matched_count:
        raise HTTPException(404, "Incident not found")
    return {"ok": True}


# ---------------- staff ----------------
@router.get("/admin/inspections")
async def staff_inspections(status: str | None = None, user: dict = Depends(perm("inspections"))):
    return await db.inspections.find({"status": status} if status else {}, P).sort("created_at", -1).to_list(2000)


@router.patch("/admin/inspections/{iid}")
async def staff_action(iid: str, body: StaffAction, user: dict = Depends(perm("inspections"))):
    i = await db.inspections.find_one({"id": iid}, P)
    if not i:
        raise HTTPException(404, "Inspection not found")
    status = {"review": "under_review", "coordinating": "coordinating", "schedule": "scheduled", "complete": "completed",
              "no_show": "no_show", "cancel": "cancelled", "decline_request": i["status"]}[body.action]
    upd: dict = {"status": status}
    if body.action == "schedule":
        if not body.allocated_at:
            raise HTTPException(422, "Allocated date/time is required")
        kyc = await db.kyc.find_one({"user_id": i["user_id"]}, P)
        if not kyc or kyc["status"] != "approved":
            raise HTTPException(409, "KYC must be approved before an inspection slot is allocated")
        upd |= {"allocated_at": body.allocated_at, "coordinator": body.coordinator or user["name"], "kyc_status": "approved", "customer_request": None}
    if body.action == "decline_request":
        upd["customer_request"] = None
    await db.inspections.update_one({"id": iid}, {"$set": upd, "$push": {"history": {"status": status, "at": now_utc().isoformat(), "by": user["email"], "note": body.note}}})
    await audit(user, f"inspection_{body.action}", "inspection", iid, {k: v for k, v in upd.items() if k != "customer_request"})
    if body.action == "no_show":
        await _record_incident(i["user_id"], "no_show", i, user["email"])
    cust = await db.users.find_one({"id": i["user_id"]}, P)
    if cust and body.action in ("schedule", "complete", "cancel", "coordinating"):
        lines = [f"Reference: {i['ref']} · {i['property_title']}"]
        if body.action == "schedule":
            lines += [f"Allocated date & time: {body.allocated_at.replace('T', ' ')} (subject to the bank's confirmation on the day)",
                      f"Coordinator: {upd['coordinator']}", f"Late cancellation (within {LATE_HOURS} hours) or non-attendance counts under the inspection policy."]
        await notify(cust, "inspection", f"Inspection {status.replace('_', ' ')} — {i['ref']}", lines + ([body.note] if body.note else []),
                     key=f"ins:{iid}:{status}:{body.allocated_at or ''}")
    return await db.inspections.find_one({"id": iid}, P)


@router.get("/admin/kyc")
async def kyc_queue(user: dict = Depends(perm("kyc"))):
    return await db.kyc.find({}, P).sort("submitted_at", -1).to_list(2000)


@router.patch("/admin/kyc/{uid}")
async def kyc_decide(uid: str, body: KycDecision, user: dict = Depends(perm("kyc"))):
    if body.decision == "rejected" and not body.reason:
        raise HTTPException(422, "A rejection reason is required")
    res = await db.kyc.update_one({"user_id": uid}, {"$set": {"status": body.decision, "reason": body.reason, "reviewed_by": user["email"], "reviewed_at": now_utc()},
                                                    "$push": {"history": {"status": body.decision, "at": now_utc().isoformat(), "by": user["email"], "reason": body.reason}}})
    if not res.matched_count:
        raise HTTPException(404, "KYC record not found")
    await db.inspections.update_many({"user_id": uid, "status": {"$nin": ["completed", "cancelled", "no_show"]}}, {"$set": {"kyc_status": body.decision}})
    await audit(user, f"kyc_{body.decision}", "kyc", uid, {"reason": body.reason})
    cust = await db.users.find_one({"id": uid}, P)
    if cust:
        await notify(cust, "inspection", f"KYC {body.decision}", [f"Your KYC has been {body.decision}."] + ([f"Reason: {body.reason}. Please resubmit."] if body.reason else []),
                     key=f"kyc:{uid}:{body.decision}:{now_utc().isoformat()[:16]}")
    return {"ok": True}


@router.get("/admin/incidents")
async def incidents(user: dict = Depends(perm("inspections"))):
    return await db.incidents.find({}, P).sort("created_at", -1).to_list(2000)


@router.patch("/admin/incidents/{nid}")
async def decide_incident(nid: str, body: IncidentDecision, user: dict = Depends(perm("inspections"))):
    n = await db.incidents.find_one({"id": nid}, P)
    if not n:
        raise HTTPException(404, "Incident not found")
    upd: dict = {"reviewed_by": user["email"], "review_note": body.note}
    if body.fee_status and n["fee_amount"]:
        upd["fee_status"] = body.fee_status
    if n.get("appeal"):
        upd["appeal.status"] = "reviewed"
    await db.incidents.update_one({"id": nid}, {"$set": upd})
    if body.lift_restriction:
        await db.users.update_one({"id": n["user_id"]}, {"$set": {"inspection_restricted": False}})
    await audit(user, "incident_review", "incident", nid, {**upd, "lift_restriction": body.lift_restriction})
    return {"ok": True}


class FieldCheckIn(BaseModel):
    action: Literal["check_in", "check_out"]
    note: str | None = None


class ExpenseIn(BaseModel):
    amount: float = Field(gt=0, le=1_000_000)
    category: str = Field(min_length=2, max_length=60)
    note: str | None = None


@router.post("/admin/inspections/{iid}/field-visit")
async def field_visit(iid: str, body: FieldCheckIn, user: dict = Depends(perm("verification"))):
    i = await db.inspections.find_one({"id": iid}, P)
    if not i:
        raise HTTPException(404, "Inspection not found")
    if body.action == "check_in" and i.get("field_checked_in_at"):
        raise HTTPException(409, "Already checked in for this inspection")
    if body.action == "check_out":
        if not i.get("field_checked_in_at"):
            raise HTTPException(400, "Cannot check out before checking in")
        if i.get("field_checked_out_at"):
            raise HTTPException(409, "Already checked out for this inspection")
    field = "field_checked_in_at" if body.action == "check_in" else "field_checked_out_at"
    await db.inspections.update_one(
        {"id": iid},
        {
            "$set": {field: now_utc().isoformat(), "field_officer": user["email"]},
            "$push": {"history": {"status": f"field_{body.action}", "at": now_utc().isoformat(), "by": user["email"], "note": body.note}},
        },
    )
    await audit(user, f"field_{body.action}", "inspection", iid, {"note": body.note})
    return {"ok": True}


@router.get("/admin/inspections/{iid}/expenses")
async def list_expenses(iid: str, user: dict = Depends(perm("verification"))):
    return await db.inspection_expenses.find({"inspection_id": iid}, P).sort("created_at", -1).to_list(100)


@router.post("/admin/inspections/{iid}/expenses")
async def add_expense(iid: str, body: ExpenseIn, user: dict = Depends(perm("verification"))):
    i = await db.inspections.find_one({"id": iid}, P)
    if not i:
        raise HTTPException(404, "Inspection not found")
    doc = {
        "id": str(uuid.uuid4()),
        "inspection_id": iid,
        "inspection_ref": i["ref"],
        "amount": body.amount,
        "category": body.category,
        "note": body.note,
        "submitted_by": user["email"],
        "status": "pending",
        "created_at": now_utc(),
    }
    await db.inspection_expenses.insert_one(dict(doc))
    doc.pop("_id", None)
    return doc
