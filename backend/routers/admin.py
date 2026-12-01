import uuid
from datetime import timedelta
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, RedirectResponse

from lib.auth import STAFF, areas_for, audit, current_user, hash_pw, optional_user, perm, public_user
from lib.dates import today_iso
from lib.db import db
from lib.engine import now_utc
from lib.notify import WA_PHONE_ID, WA_TOKEN, email_html, notify, retry
from lib.services import (P, add_auction_event, duplicate_candidates, fan_out_new_property, get_property, new_piq_id,
                          notify_favourites, psf)
from lib.storage import UPLOADS_DIR, put_object, s3_enabled, signed_download_url
from models.schemas import (ArticleIn, AuctionEventIn, AuctionOutcomeIn, ContentIn, EnquiryUpdate, ImportIn, LocalityIn,
                            MergeIn, PlanIn, PropertyIn, RoleIn, SourceIn, StaffInviteIn)
import os
from fastapi import Request

router = APIRouter(prefix="/admin", tags=["admin"])
files_router = APIRouter(tags=["files"])
UPLOADS = UPLOADS_DIR


# ---------------- reporting ----------------
@router.get("/stats")
async def stats(user: dict = Depends(perm("reports"))):
    since = now_utc() - timedelta(days=30)
    c = db
    paid = await c.payments.find({"status": "paid"}, P).to_list(10000)
    return {
        "customers": await c.users.count_documents({"role": "customer"}),
        "new_customers_30d": await c.users.count_documents({"role": "customer", "created_at": {"$gte": since}}),
        "active_customers_30d": await c.users.count_documents({"role": "customer", "last_login": {"$gte": since}}),
        "paid_members": await c.users.count_documents({"role": "customer", "plan": {"$in": ["essential", "premium"]}}),
        "properties_active": await c.properties.count_documents({"status": "active", "merged_into": None}),
        "properties_archived": await c.properties.count_documents({"status": "archived"}),
        "property_views_30d": await c.property_views.count_documents({"at": {"$gte": since}}),
        "favourites": await c.favourites.count_documents({}),
        "requirements_active": await c.requirements.count_documents({"active": True}),
        "requirement_matches_notified": await c.match_log.count_documents({}),
        "price_drop_notifications": await c.notifications.count_documents({"type": "price_drop", "channel": "in_app"}),
        "notifications_failed": await c.notifications.count_documents({"status": "failed"}),
        "inspection_requests": await c.inspections.count_documents({}),
        "inspections_pending": await c.inspections.count_documents({"status": {"$in": ["requested", "under_review", "coordinating"]}}),
        "tasks_open": await c.tasks.count_documents({"status": {"$in": ["open", "in_progress", "waiting", "pending_review"]}}),
        "loan_enquiries": await c.enquiries.count_documents({"type": "loan"}),
        "membership_revenue": sum(p["amount"] for p in paid),
        "refunds": sum(p["amount"] for p in await c.payments.find({"status": "refunded"}, P).to_list(10000)),
        "auction_events": await c.auction_events.count_documents({}),
    }


@router.get("/integrations")
async def integrations(user: dict = Depends(perm("reports"))):
    return [
        {"name": "Email (Emergent-managed Resend)", "status": "live" if os.environ.get("EMERGENT_EMAIL_KEY") else "missing",
         "requires": "EMERGENT_EMAIL_KEY, EMAIL_FROM_NAME"},
        {"name": "WhatsApp Business (Meta Cloud API)", "status": "live" if WA_TOKEN and WA_PHONE_ID else "mocked",
         "requires": "WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID + approved message templates"},
        {"name": "Razorpay payments", "status": "live" if os.environ.get("RAZORPAY_KEY_ID") else "mocked",
         "requires": "RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET"},
        {"name": "Google Maps", "status": "alternative", "requires": "Using OpenStreetMap tiles; GOOGLE_MAPS_API_KEY optional"},
        {"name": "Private Object Storage (S3)", "status": "live" if s3_enabled() else "local_fallback",
         "requires": "S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_REGION"},
        {"name": "Third-party listing feeds (99acres, Magicbricks, Housing.com, NoBroker)", "status": "awaiting_agreement",
         "requires": "Commercial data-licensing agreements / approved APIs"},
    ]


# ---------------- properties ----------------
@router.get("/properties")
async def admin_properties(status: str | None = None, user: dict = Depends(perm("properties"))):
    q = {"status": status} if status else {}
    return await db.properties.find(q, P).sort("created_at", -1).to_list(3000)


@router.post("/properties")
async def create_property(body: PropertyIn, user: dict = Depends(perm("properties"))):
    d = body.model_dump()
    doc = {**d, "id": str(uuid.uuid4()), "piq_id": await new_piq_id(d["city"], d["locality"]), "status": "active",
           "merged_into": None, "price_psf": psf(d), "price_reduced": False, "reduction_pct": 0, "views": 0,
           "is_demo": d["verification"] == "demo", "created_at": now_utc(), "updated_at": now_utc(),
           "sources": [{"source": d["source"], "url": d.get("source_url"), "recorded_at": now_utc().isoformat()}]}
    needs_review = user["role"] in ("editor",)
    if needs_review:
        doc["status"] = "pending_review"
    await db.properties.insert_one(dict(doc))
    await audit(user, "create", "property", doc["id"], {"piq_id": doc["piq_id"], "title": doc["title"], "status": doc["status"]})
    if needs_review:
        from routers.staff import submit_for_approval
        await submit_for_approval(user, "new_property", doc, None, d.get("source_url"))
        return {**doc, "requirement_owners_notified": 0, "approval": "pending"}
    notified = await fan_out_new_property(doc)
    return {**doc, "requirement_owners_notified": notified}


@router.put("/properties/{pid}")
async def update_property(pid: str, body: PropertyIn, user: dict = Depends(perm("properties"))):
    old = await get_property(pid)
    if not old:
        raise HTTPException(404, "Property not found")
    d = body.model_dump()
    if old.get("listing_type") == "auction" and d["price"] != old["price"]:
        d["price"] = old["price"]  # reserve prices change only through a new auction event (history is never overwritten)
    if user["role"] == "editor":
        changed = {k: [old.get(k), v] for k, v in d.items() if old.get(k) != v}
        from routers.staff import submit_for_approval
        a = await submit_for_approval(user, "update", old, changed, d.get("source_url"))
        await audit(user, "submit_change", "property", old["id"], {"approval": a["id"]})
        return {**old, "approval": "pending"}
    d["price_psf"] = psf(d)
    d["updated_at"] = now_utc()
    d["is_demo"] = d["verification"] == "demo"
    await db.properties.update_one({"id": old["id"]}, {"$set": d})
    changed = {k: [old.get(k), v] for k, v in d.items() if k != "updated_at" and old.get(k) != v}
    await audit(user, "update", "property", old["id"], changed)
    if "auction_status" in changed or "possession" in changed:
        await notify_favourites({**old, **d}, "status_change", f"Listing update: {old['title']}",
                                [f"{k.replace('_', ' ').title()}: {v[0]} → {v[1]}" for k, v in changed.items()
                                 if k in ("auction_status", "possession", "auction_date")])
    return await get_property(old["id"])


@router.post("/properties/{pid}/archive")
async def archive_property(pid: str, archived: bool = True, user: dict = Depends(perm("properties"))):
    p = await get_property(pid)
    if not p:
        raise HTTPException(404, "Property not found")
    await db.properties.update_one({"id": p["id"]}, {"$set": {"status": "archived" if archived else "active", "updated_at": now_utc()}})
    await audit(user, "archive" if archived else "restore", "property", p["id"])
    return {"ok": True}


@router.post("/properties/{pid}/verify-source")
async def verify_source(pid: str, verification: str, user: dict = Depends(perm("properties"))):
    if verification not in ("demo", "unverified", "verified"):
        raise HTTPException(422, "Invalid verification state")
    p = await get_property(pid)
    if not p:
        raise HTTPException(404, "Property not found")
    await db.properties.update_one(
        {"id": p["id"]},
        {"$set": {"verification": verification, "is_demo": verification == "demo", "source_verified_at": now_utc(), "source_verified_by": user["email"]}},
    )
    await audit(user, "verify_source", "property", p["id"], {"verification": verification})
    return {"ok": True}


def _valid_file_signature(content_type: str, data: bytes) -> bool:
    """Verify actual file magic bytes match the declared MIME category."""
    if content_type.startswith("image/"):
        return (
            data[:3] == b"\xff\xd8\xff"  # JPEG
            or data[:8] == b"\x89PNG\r\n\x1a\n"  # PNG
            or (data[:4] == b"RIFF" and data[8:12] == b"WEBP")  # WEBP
            or data[:6] in (b"GIF87a", b"GIF89a")  # GIF
        )
    if content_type == "application/pdf":
        return data[:4] == b"%PDF"
    if content_type.startswith("video/"):
        return (
            data[4:8] == b"ftyp"  # MP4 / MOV
            or data[:4] == b"\x1a\x45\xdf\xa3"  # WebM / MKV
            or (data[:4] == b"RIFF" and data[8:12] == b"AVI ")  # AVI
        )
    return False


@router.post("/properties/{pid}/files")
async def upload_file(pid: str, kind: str = Form(...), file: UploadFile = File(...), user: dict = Depends(current_user)):
    areas = await areas_for(user) if user["role"] != "customer" else []
    if not ("properties" in areas or (kind == "evidence" and "verification" in areas)):
        raise HTTPException(403, "You cannot upload this file type")
    if kind not in ("photo", "video", "document", "notice", "evidence"):
        raise HTTPException(422, "kind must be photo, video, document, notice or evidence")
    p = await get_property(pid)
    if not p:
        raise HTTPException(404, "Property not found")
    data = await file.read()
    limit = 200 if kind == "video" else 15
    if len(data) > limit * 1024 * 1024:
        raise HTTPException(413, f"File exceeds {limit} MB")
    allowed = {"photo": ("image/",), "video": ("video/",), "document": ("application/pdf", "image/"), "notice": ("application/pdf", "image/"), "evidence": ("image/", "video/", "application/pdf")}[kind]
    ctype = file.content_type or ""
    if not ctype.startswith(allowed):
        raise HTTPException(422, f"{ctype} is not allowed for {kind}")
    if not _valid_file_signature(ctype, data):
        raise HTTPException(422, "File content does not match the declared file type")
    fid = str(uuid.uuid4())
    stored = put_object(fid, kind, data, ctype)
    doc = {"id": fid, "property_id": p["id"], "kind": kind, "filename": file.filename, "content_type": ctype,
           "size": len(data), "path": stored["path"], "storage": stored["storage"], "s3_key": stored["s3_key"],
           "public": kind == "photo", "uploaded_by": user["email"], "created_at": now_utc()}
    await db.files.insert_one(dict(doc))
    if kind == "photo":
        await db.properties.update_one({"id": p["id"]}, {"$push": {"images": f"/api/v1/files/{fid}"}})
    await audit(user, "upload", "file", fid, {"property_id": p["id"], "kind": kind, "filename": file.filename})
    return {k: v for k, v in doc.items() if k not in ("path", "_id")}


@files_router.get("/files/{fid}")
async def get_file(fid: str, request: Request):
    f = await db.files.find_one({"id": fid}, P)
    if not f:
        raise HTTPException(404, "File not found")
    if not f["public"]:
        import hmac as _h, time as _t
        from routers.staff import sign
        exp, sig = request.query_params.get("exp"), request.query_params.get("sig")
        try:
            exp_ts = int(exp) if exp else None
        except ValueError:
            exp_ts = None
        if exp_ts is None or not sig or exp_ts < _t.time() or not _h.compare_digest(sig, sign(fid, exp_ts)):
            raise HTTPException(403, "This link is invalid or has expired")
    if f.get("storage") == "s3" and f.get("s3_key") and s3_enabled():
        return RedirectResponse(signed_download_url(f, expires_in=600), status_code=307)
    path = f.get("path")
    if not path or not Path(path).is_file():
        raise HTTPException(404, "File not found on disk")
    return FileResponse(path, media_type=f["content_type"], filename=f["filename"])


# ---------------- auctions ----------------
@router.get("/properties/{pid}/auctions")
async def list_events(pid: str, user: dict = Depends(perm("auctions"))):
    return await db.auction_events.find({"property_id": pid}, P).sort("auction_no", 1).to_list(200)


@router.post("/properties/{pid}/auctions")
async def create_event(pid: str, body: AuctionEventIn, user: dict = Depends(perm("auctions"))):
    p = await get_property(pid)
    if not p:
        raise HTTPException(404, "Property not found")
    ev = await add_auction_event(p, body.model_dump(), user)
    ev.pop("_id", None)
    await audit(user, "create", "auction_event", ev["id"], {"property": p["piq_id"], "reserve": body.reserve_price,
                                                            "reduction_pct": ev["reduction_pct"]})
    if body.outcome in ("postponed", "cancelled", "withdrawn", "rescheduled"):
        await notify_favourites(p, "status_change", f"Auction {body.outcome}: {p['title']}",
                                [f"Auction #{ev['auction_no']} for {p['piq_id']} is now {body.outcome}.",
                                 *( [f"Revised date: {body.revised_date}"] if body.revised_date else [])])
    return ev


@router.patch("/auctions/{eid}")
async def update_outcome(eid: str, body: AuctionOutcomeIn, user: dict = Depends(perm("auctions"))):
    ev = await db.auction_events.find_one({"id": eid}, P)
    if not ev:
        raise HTTPException(404, "Auction event not found")
    await db.auction_events.update_one({"id": eid}, {"$set": {**body.model_dump(), "outcome_updated_at": now_utc()},
                                                     "$push": {"outcome_history": {"from": ev["outcome"], "to": body.outcome,
                                                                                   "at": now_utc().isoformat(), "by": user["email"]}}})
    status_map = {"postponed": "postponed", "cancelled": "cancelled", "withdrawn": "cancelled", "successful": "sold",
                  "unsuccessful": "unsold", "pending": "upcoming", "rescheduled": "upcoming"}
    p = await get_property(ev["property_id"])
    await db.properties.update_one({"id": ev["property_id"]}, {"$set": {"auction_status": status_map[body.outcome],
                                                                         **({"auction_date": body.revised_date} if body.revised_date else {})}})
    await audit(user, "update_outcome", "auction_event", eid, {"from": ev["outcome"], "to": body.outcome})
    if p and body.outcome != ev["outcome"]:
        await notify_favourites(p, "status_change", f"Auction update: {p['title']}",
                                [f"Auction #{ev['auction_no']} outcome changed to {body.outcome}.",
                                 *([f"Revised date: {body.revised_date}"] if body.revised_date else [])])
    return {"ok": True}


# ---------------- data management ----------------
@router.get("/sources")
async def sources(user: dict = Depends(perm("data"))):
    return await db.sources.find({}, P).to_list(200)


@router.post("/sources")
async def create_source(body: SourceIn, user: dict = Depends(perm("data"))):
    doc = {**body.model_dump(), "id": str(uuid.uuid4()), "last_import": None, "created_at": now_utc()}
    await db.sources.insert_one(dict(doc))
    doc.pop("_id", None)
    await audit(user, "create", "source", doc["id"], {"name": body.name})
    return doc


@router.put("/sources/{sid}")
async def update_source(sid: str, body: SourceIn, user: dict = Depends(perm("data"))):
    await db.sources.update_one({"id": sid}, {"$set": body.model_dump()})
    await audit(user, "update", "source", sid, body.model_dump())
    return {"ok": True}


@router.post("/sources/{sid}/import")
async def import_rows(sid: str, body: ImportIn, user: dict = Depends(perm("data"))):
    src = await db.sources.find_one({"id": sid}, P)
    if not src:
        raise HTTPException(404, "Source not found")
    if src["status"] not in ("active", "demo"):
        raise HTTPException(409, "Only active (authorised) or demo sources can import data")
    ok, errors = 0, []
    for i, row in enumerate(body.rows):
        try:
            if body.kind == "comparables":
                for k in ("city", "category", "price", "price_type", "lat", "lng"):
                    if k not in row:
                        raise ValueError(f"missing {k}")
                await db.comparables.insert_one({**row, "id": str(uuid.uuid4()), "source": src["name"],
                                                 "collected_at": row.get("collected_at") or now_utc().date().isoformat(),
                                                 "is_demo": src["status"] == "demo"})
            else:
                d = PropertyIn(**{**row, "source": src["name"]}).model_dump()
                doc = {**d, "id": str(uuid.uuid4()), "piq_id": await new_piq_id(d["city"], d["locality"]), "status": "active",
                       "merged_into": None, "price_psf": psf(d), "price_reduced": False, "reduction_pct": 0, "views": 0,
                       "is_demo": src["status"] == "demo", "created_at": now_utc(),
                       "sources": [{"source": src["name"], "url": d.get("source_url"), "recorded_at": now_utc().isoformat()}]}
                await db.properties.insert_one(doc)
            ok += 1
        except Exception as e:
            errors.append({"row": i, "error": str(e)[:200]})
    await db.sources.update_one({"id": sid}, {"$set": {"last_import": now_utc(), "last_import_count": ok}})
    await audit(user, "import", "source", sid, {"kind": body.kind, "imported": ok, "errors": len(errors)})
    return {"imported": ok, "errors": errors}


@router.get("/comparables")
async def comparables(city: str | None = None, user: dict = Depends(perm("data"))):
    return await db.comparables.find({"city": city} if city else {}, P).sort("collected_at", -1).to_list(2000)


@router.delete("/comparables/{cid}")
async def delete_comparable(cid: str, user: dict = Depends(perm("data"))):
    await db.comparables.delete_one({"id": cid})
    await audit(user, "delete", "comparable", cid)
    return {"ok": True}


@router.get("/duplicates")
async def duplicates(user: dict = Depends(perm("data"))):
    return await duplicate_candidates()


@router.post("/duplicates/merge")
async def merge(body: MergeIn, user: dict = Depends(perm("data"))):
    a, b = await get_property(body.canonical_id), await get_property(body.duplicate_id)
    if not a or not b or a["id"] == b["id"]:
        raise HTTPException(404, "Both properties must exist and differ")
    await db.properties.update_one({"id": b["id"]}, {"$set": {"merged_into": a["id"], "status": "merged"}})
    await db.properties.update_one({"id": a["id"]}, {"$push": {"sources": {"$each": b.get("sources") or []}}})
    await db.favourites.update_many({"property_id": b["id"]}, {"$set": {"property_id": a["id"]}})
    await audit(user, "merge", "property", a["id"], {"merged": b["piq_id"], "into": a["piq_id"]})
    return {"ok": True}


@router.get("/localities")
async def localities(user: dict = Depends(perm("data"))):
    return await db.localities.find({}, P).sort([("state", 1), ("city", 1)]).to_list(5000)


@router.post("/localities")
async def add_locality(body: LocalityIn, user: dict = Depends(perm("data"))):
    await db.localities.update_one({"city": body.city, "name": body.name}, {"$set": body.model_dump()}, upsert=True)
    await audit(user, "upsert", "locality", f"{body.city}/{body.name}", body.model_dump())
    return {"ok": True}


# ---------------- customers ----------------
@router.get("/customers")
async def customers(user: dict = Depends(perm("customers"))):
    users = await db.users.find({"role": "customer"}, {"_id": 0, "password_hash": 0}).sort("created_at", -1).to_list(5000)
    if not users:
        return users
    uids = [u["id"] for u in users]
    fav_counts = {
        r["_id"]: r["n"]
        async for r in db.favourites.aggregate([{"$match": {"user_id": {"$in": uids}}}, {"$group": {"_id": "$user_id", "n": {"$sum": 1}}}])
    }
    req_counts = {
        r["_id"]: r["n"]
        async for r in db.requirements.aggregate([{"$match": {"user_id": {"$in": uids}}}, {"$group": {"_id": "$user_id", "n": {"$sum": 1}}}])
    }
    for u in users:
        u["favourites"] = fav_counts.get(u["id"], 0)
        u["requirements"] = req_counts.get(u["id"], 0)
    return users


@router.get("/customers/{uid}")
async def customer(uid: str, user: dict = Depends(perm("customers"))):
    u = await db.users.find_one({"id": uid}, {"_id": 0, "password_hash": 0})
    if not u:
        raise HTTPException(404, "Customer not found")
    favs = await db.favourites.find({"user_id": uid}, P).to_list(500)
    fav_pids = [f["property_id"] for f in favs]
    fav_props = await db.properties.find({"$or": [{"id": {"$in": fav_pids}}, {"piq_id": {"$in": fav_pids}}]}, P).to_list(500) if fav_pids else []
    prop_by_key = {}
    for prop in fav_props:
        prop_by_key[prop["id"]] = prop
        if prop.get("piq_id"):
            prop_by_key[prop["piq_id"]] = prop
    return {"user": public_user(u), "requirements": await db.requirements.find({"user_id": uid}, P).to_list(100),
            "favourites": [prop_by_key.get(f["property_id"]) for f in favs],
            "subscriptions": await db.subscriptions.find({"user_id": uid}, P).to_list(50),
            "enquiries": await db.enquiries.find({"user_id": uid}, P).to_list(200),
            "consents": await db.consents.find({"user_id": uid}, P).to_list(100)}


# ---------------- enquiries / inspections / leads ----------------
@router.get("/enquiries")
async def enquiries(type: str | None = None, user: dict = Depends(perm("enquiries"))):
    return await db.enquiries.find({"type": type} if type else {}, P).sort("created_at", -1).to_list(3000)


@router.patch("/enquiries/{eid}")
async def update_enquiry(eid: str, body: EnquiryUpdate, user: dict = Depends(perm("enquiries"))):
    e = await db.enquiries.find_one({"id": eid}, P)
    if not e:
        raise HTTPException(404, "Enquiry not found")
    upd = {"status": body.status, **({"scheduled_date": body.scheduled_date} if body.scheduled_date else {})}
    await db.enquiries.update_one({"id": eid}, {"$set": upd, "$push": {"history": {"status": body.status, "note": body.note,
                                                                                  "at": now_utc().isoformat(), "by": user["email"]}}})
    await audit(user, "update", "enquiry", eid, upd)
    if e.get("user_id"):
        cust = await db.users.find_one({"id": e["user_id"]}, P)
        if cust:
            lines = [f"Reference: {e['ref']}", f"Status: {body.status.replace('_', ' ').title()}"]
            if body.scheduled_date:
                lines.append(f"Scheduled date: {body.scheduled_date}")
            if body.note:
                lines.append(body.note)
            await notify(cust, "inspection" if e["type"] == "inspection" else "status_change",
                         f"Update on your {e['type']} request {e['ref']}", lines,
                         await get_property(e["property_id"]) if e.get("property_id") else None)
    return {"ok": True}


# ---------------- communications ----------------
@router.get("/notifications")
async def all_notifications(status: str | None = None, channel: str | None = None, user: dict = Depends(perm("comms"))):
    q = {**({"status": status} if status else {}), **({"channel": channel} if channel else {})}
    return await db.notifications.find(q, P).sort("created_at", -1).to_list(1000)


@router.post("/notifications/{nid}/retry")
async def retry_notification(nid: str, user: dict = Depends(perm("comms"))):
    n = await db.notifications.find_one({"id": nid}, P)
    if not n or n["channel"] == "in_app":
        raise HTTPException(404, "Notification not found")
    await retry(n)
    return await db.notifications.find_one({"id": nid}, P)


@router.get("/consents")
async def consents(user: dict = Depends(perm("comms"))):
    return await db.consents.find({}, P).sort("at", -1).to_list(2000)


@router.get("/email-templates")
async def email_templates(user: dict = Depends(perm("comms"))):
    samples = {
        "price_drop": ("BYDIQ Price Drop Alert", ["The reserve price of a property in your Favourites has been reduced.",
                                                       "Previous reserve price: ₹1.35 Cr", "New reserve price: ₹1.15 Cr",
                                                       "Price reduction: ₹20.00 lakh", "Reduction percentage: 14.81%"]),
        "new_match": ("New Exact Match for 'Family Home'", ["2 BHK in Vashi, Navi Mumbai", "Reserve price: ₹98.00 lakh"]),
        "auction_reminder": ("Auction in 3 days", ["Auction #2 for NAV-VAS-118 is scheduled on 12 Dec 2026.", "EMD deadline: 10 Dec 2026"]),
        "inspection": ("Inspection request confirmed", ["Reference: BYD-INS-1001", "Scheduled date: 05 Dec 2026"]),
        "status_change": ("Auction postponed", ["Auction #3 is postponed. Revised date: 20 Jan 2027"]),
    }
    return [{"type": k, "subject": s, "html": email_html("Customer", s, l, os.environ.get("PUBLIC_APP_URL", "https://bydiq.com"))}
            for k, (s, l) in samples.items()]


@router.post("/reminders/run")
async def run_reminders(user: dict = Depends(perm("comms"))):
    """Scheduled-reminder job (also callable by a cron): auction reminders ≤3 days to favouriters, inspection reminders for tomorrow."""
    from datetime import date
    today = date.fromisoformat(today_iso())
    horizon = (today + timedelta(days=3)).isoformat()
    sent = 0
    for p in await db.properties.find({"listing_type": "auction", "status": "active", "auction_status": "upcoming",
                                       "auction_date": {"$gte": today.isoformat(), "$lte": horizon}}, P).to_list(1000):
        sent += await notify_favourites(p, "auction_reminder", f"Upcoming auction: {p['title']}",
                                        [f"Auction for {p['piq_id']} is scheduled on {p['auction_date']}.",
                                         "Ensure your EMD and KYC documents are submitted before the bank's deadline."])
    tomorrow = (today + timedelta(days=1)).isoformat()
    for ins in await db.inspections.find({"status": "scheduled", "allocated_at": {"$regex": f"^{tomorrow}"}}, P).to_list(1000):
        cust = await db.users.find_one({"id": ins.get("user_id")}, P)
        if cust:
            await notify(cust, "inspection", f"Inspection reminder — {ins['ref']}",
                         [f"Your inspection for {ins['property_title']} is scheduled for {ins['allocated_at'].replace('T', ' ')}."],
                         key=f"ins_rem:{ins['id']}:{tomorrow}")
            sent += 1
    await audit(user, "run", "reminders", "job", {"sent": sent})
    return {"reminders_sent": sent}


# ---------------- commercial ----------------
@router.get("/payments")
async def payments(user: dict = Depends(perm("commercial"))):
    return await db.payments.find({}, P).sort("created_at", -1).to_list(5000)


@router.get("/subscriptions")
async def subscriptions(user: dict = Depends(perm("commercial"))):
    return await db.subscriptions.find({}, P).sort("created_at", -1).to_list(5000)


@router.post("/payments/{pid}/refund")
async def refund(pid: str, reason: str = "Customer request", user: dict = Depends(perm("commercial"))):
    p = await db.payments.find_one({"id": pid}, P)
    if not p or p["status"] != "paid":
        raise HTTPException(404, "Paid payment not found")
    now = now_utc()
    await db.payments.update_one(
        {"id": pid},
        {"$set": {"status": "refunded", "refund_reason": reason, "refunded_at": now, "refunded_by": user["email"]}},
    )
    sub = await db.subscriptions.find_one(
        {"user_id": p["user_id"], "plan": p["plan"], "status": {"$in": ["active", "cancelling"]}},
        P,
        sort=[("created_at", -1)],
    )
    if sub:
        await db.subscriptions.update_one(
            {"id": sub["id"]},
            {"$set": {"status": "refunded", "auto_renew": False, "refunded_at": now}},
        )
    # Recompute active entitlement in case another non-refunded subscription exists
    remaining = await db.subscriptions.find_one(
        {"user_id": p["user_id"], "status": {"$in": ["active", "cancelling"]}, "current_period_end": {"$gt": now}},
        P,
        sort=[("current_period_end", -1)],
    )
    if remaining:
        await db.users.update_one(
            {"id": p["user_id"]},
            {"$set": {"plan": remaining["plan"], "plan_expires_at": remaining["current_period_end"]}},
        )
    else:
        await db.users.update_one(
            {"id": p["user_id"]},
            {"$set": {"plan": "free", "plan_expires_at": None}},
        )
    await audit(
        user,
        "refund",
        "payment",
        pid,
        {"amount": p["amount"], "reason": reason, "user_id": p["user_id"], "subscription_id": sub["id"] if sub else None,
         "new_plan": remaining["plan"] if remaining else "free"},
    )
    return {"ok": True}


@router.put("/plans/{code}")
async def update_plan(code: str, body: PlanIn, user: dict = Depends(perm("commercial"))):
    await db.plans.update_one({"code": code}, {"$set": body.model_dump()})
    await audit(user, "update", "plan", code, body.model_dump())
    return {"ok": True}


# ---------------- content ----------------
@router.post("/articles")
async def upsert_article(body: ArticleIn, user: dict = Depends(perm("content"))):
    await db.articles.update_one({"slug": body.slug}, {"$set": {**body.model_dump(), "updated_at": now_utc()},
                                                       "$setOnInsert": {"order": 999}}, upsert=True)
    await audit(user, "upsert", "article", body.slug, {"title": body.title})
    return {"ok": True}


@router.delete("/articles/{slug}")
async def delete_article(slug: str, user: dict = Depends(perm("content"))):
    await db.articles.delete_one({"slug": slug})
    await audit(user, "delete", "article", slug)
    return {"ok": True}


@router.get("/content")
async def list_content(user: dict = Depends(perm("content"))):
    return await db.content.find({}, P).to_list(100)


@router.put("/content/{key}")
async def update_content(key: str, body: ContentIn, user: dict = Depends(perm("content"))):
    await db.content.update_one({"key": key}, {"$set": {**body.model_dump(), "key": key, "updated_at": now_utc()}}, upsert=True)
    await audit(user, "update", "content", key, {"title": body.title})
    return {"ok": True}


# ---------------- staff & audit ----------------
@router.get("/staff")
async def staff(user: dict = Depends(perm("staff"))):
    return await db.users.find({"role": {"$in": list(STAFF)}}, {"_id": 0, "password_hash": 0}).to_list(500)


@router.post("/staff")
async def create_staff(body: StaffInviteIn, user: dict = Depends(perm("staff"))):
    if body.role == "director" and user["role"] != "director":
        raise HTTPException(403, "Only a Director can create a Director account")
    email = body.email.lower()
    if await db.users.find_one({"email": email}):
        raise HTTPException(409, "An account with this email already exists")
    doc = {
        "id": str(uuid.uuid4()),
        "email": email,
        "name": body.name,
        "phone": body.phone,
        "password_hash": hash_pw(body.password),
        "role": body.role,
        "plan": "premium",
        "active": True,
        "created_at": now_utc(),
        "created_by": user["email"],
    }
    await db.users.insert_one(dict(doc))
    await audit(user, "create_staff", "user", doc["id"], {"email": email, "role": body.role})
    return public_user(doc)


@router.patch("/users/{uid}/active")
async def set_active(uid: str, active: bool, user: dict = Depends(perm("staff"))):
    if uid == user["id"]:
        raise HTTPException(400, "You cannot disable your own account")
    res = await db.users.update_one({"id": uid}, {"$set": {"active": active}})
    if not res.matched_count:
        raise HTTPException(404, "User not found")
    await audit(user, "set_active", "user", uid, {"active": active})
    return {"ok": True}


@router.patch("/users/{uid}/role")
async def set_role(uid: str, body: RoleIn, user: dict = Depends(perm("staff"))):
    if body.role == "director" and user["role"] != "director":
        raise HTTPException(403, "Only a Director can appoint a Director")
    if uid == user["id"]:
        raise HTTPException(400, "You cannot change your own role")
    await db.users.update_one({"id": uid}, {"$set": {"role": body.role}})
    await audit(user, "set_role", "user", uid, {"role": body.role})
    return {"ok": True}


@router.get("/audit")
async def audit_logs(user: dict = Depends(perm("audit"))):
    return await db.audit_logs.find({}, P).sort("created_at", -1).to_list(1000)
