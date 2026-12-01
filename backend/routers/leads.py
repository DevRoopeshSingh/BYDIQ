import uuid

from fastapi import APIRouter, Depends, HTTPException, Request

from lib.auth import optional_user
from lib.db import db
from lib.engine import now_utc
from lib.notify import notify
from lib.ratelimit import rate_limit
from lib.services import P, get_property
from models.schemas import EnquiryIn

router = APIRouter(tags=["enquiries"])

LABEL = {"loan": "Auction loan enquiry", "inspection": "Inspection request", "legal": "Legal & document review request",
         "hni": "Private consultation request", "support": "Support request", "contact": "Contact enquiry",
         "partner": "Partner enquiry"}


@router.post("/enquiries", dependencies=[Depends(rate_limit("enquiries_create", limit=10, window_seconds=600))])
async def create_enquiry(body: EnquiryIn, request: Request):
    user = await optional_user(request)
    prop = await get_property(body.property_id) if body.property_id else None
    if body.property_id and not prop:
        raise HTTPException(404, "Property not found")
    n = await db.counters.find_one_and_update({"id": "enq"}, {"$inc": {"seq": 1}}, upsert=True, return_document=True)
    ref = f"BYD-{body.type[:3].upper()}-{1000 + n['seq']}"
    doc = {**body.model_dump(), "id": str(uuid.uuid4()), "ref": ref, "user_id": user["id"] if user else None,
           "property_title": prop["title"] if prop else None, "property_piq_id": prop["piq_id"] if prop else None,
           "status": "new", "history": [{"status": "new", "at": now_utc().isoformat(), "note": "Received"}], "created_at": now_utc()}
    await db.enquiries.insert_one(dict(doc))
    doc.pop("_id", None)
    if user:
        extra = ["Our team will coordinate with the authorised bank officer or approved partner, subject to the bank's rules and availability."] \
            if body.type == "inspection" else ["A member of our team will review your request and respond shortly."]
        await notify(user, "inspection" if body.type == "inspection" else "status_change",
                     f"{LABEL[body.type]} received — {ref}", [f"Reference: {ref}", *extra], prop)
    return doc


@router.get("/enquiries/track")
async def track(ref: str, email: str):
    e = await db.enquiries.find_one({"ref": ref.strip().upper(), "email": email.strip().lower()}, P)
    if not e:
        e = await db.enquiries.find_one({"ref": ref.strip().upper(), "email": email.strip()}, P)
    if not e:
        raise HTTPException(404, "No enquiry found for that reference and email")
    return {k: e.get(k) for k in ("ref", "type", "status", "history", "property_title", "created_at", "details")}
