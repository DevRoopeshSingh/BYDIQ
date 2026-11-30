import uuid

from fastapi import APIRouter, Depends, HTTPException

from lib.auth import current_user, has_plan, plan_level, public_user
from lib.db import db
from lib.engine import now_utc
from lib.services import P, get_property, matches_for_requirement, redact
from models.schemas import FavouriteIn, PrefsIn, ProfileIn, ReportIn, RequirementIn, ScenarioIn

router = APIRouter(prefix="/me", tags=["me"])
FREE_FAV_LIMIT, FREE_REQ_LIMIT = 5, 1


@router.put("/profile")
async def update_profile(body: ProfileIn, user: dict = Depends(current_user)):
    await db.users.update_one({"id": user["id"]}, {"$set": body.model_dump()})
    return public_user({**user, **body.model_dump()})


@router.put("/preferences")
async def update_prefs(body: PrefsIn, user: dict = Depends(current_user)):
    prefs = {**(user.get("prefs") or {}), **body.model_dump()}
    old = user.get("prefs") or {}
    if body.whatsapp_consent != old.get("whatsapp_consent") or body.email_consent != old.get("email_consent"):
        prefs["consent_at"] = now_utc().isoformat()
        await db.consents.insert_one({"id": str(uuid.uuid4()), "user_id": user["id"], "user_email": user["email"],
                                      "whatsapp": body.whatsapp_consent, "email": body.email_consent, "at": now_utc()})
    await db.users.update_one({"id": user["id"]}, {"$set": {"prefs": prefs}})
    return public_user({**user, "prefs": prefs})


# ---------- favourites (single unified saved-property list) ----------
@router.get("/favourites")
async def favourites(user: dict = Depends(current_user)):
    favs = await db.favourites.find({"user_id": user["id"]}, P).sort("added_at", -1).to_list(1000)
    out = []
    for f in favs:
        p = await get_property(f["property_id"])
        if p:
            out.append({"property": redact(p, plan_level(user)), "added_at": f["added_at"], "price_at_save": f.get("price_at_save")})
    return out


@router.post("/favourites")
async def add_favourite(body: FavouriteIn, user: dict = Depends(current_user)):
    p = await get_property(body.property_id)
    if not p:
        raise HTTPException(404, "Property not found")
    if await db.favourites.find_one({"user_id": user["id"], "property_id": p["id"]}):
        return {"ok": True}
    if not has_plan(user, "essential") and await db.favourites.count_documents({"user_id": user["id"]}) >= FREE_FAV_LIMIT:
        raise HTTPException(402, f"Free plan allows {FREE_FAV_LIMIT} Favourites. Upgrade to Essential for unlimited saves.")
    await db.favourites.insert_one({"id": str(uuid.uuid4()), "user_id": user["id"], "property_id": p["id"],
                                    "price_at_save": p["price"], "added_at": now_utc()})
    return {"ok": True}


@router.delete("/favourites/{pid}")
async def remove_favourite(pid: str, user: dict = Depends(current_user)):
    await db.favourites.delete_one({"user_id": user["id"], "property_id": pid})
    return {"ok": True}


# ---------- requirements & matching ----------
@router.get("/requirements")
async def requirements(user: dict = Depends(current_user)):
    reqs = await db.requirements.find({"user_id": user["id"]}, P).sort("created_at", -1).to_list(100)
    for r in reqs:
        ms = await matches_for_requirement(r)
        r["match_counts"] = {t: sum(1 for m in ms if m["tier"] == t) for t in ("exact", "nearby", "potential")}
    return reqs


@router.post("/requirements")
async def create_requirement(body: RequirementIn, user: dict = Depends(current_user)):
    if not has_plan(user, "essential"):
        raise HTTPException(402, "Requirement-based matching and alerts are included with Essential and Premium.")
    doc = {**body.model_dump(), "id": str(uuid.uuid4()), "user_id": user["id"], "active": True, "created_at": now_utc()}
    await db.requirements.insert_one(dict(doc))
    doc.pop("_id", None)
    return doc


@router.put("/requirements/{rid}")
async def update_requirement(rid: str, body: RequirementIn, user: dict = Depends(current_user)):
    r = await db.requirements.find_one_and_update({"id": rid, "user_id": user["id"]}, {"$set": body.model_dump()}, projection=P,
                                                  return_document=True)
    if not r:
        raise HTTPException(404, "Requirement not found")
    return r


@router.patch("/requirements/{rid}/active")
async def toggle_requirement(rid: str, active: bool, user: dict = Depends(current_user)):
    res = await db.requirements.update_one({"id": rid, "user_id": user["id"]}, {"$set": {"active": active}})
    if not res.matched_count:
        raise HTTPException(404, "Requirement not found")
    return {"ok": True, "active": active}


@router.delete("/requirements/{rid}")
async def delete_requirement(rid: str, user: dict = Depends(current_user)):
    await db.requirements.delete_one({"id": rid, "user_id": user["id"]})
    return {"ok": True}


@router.get("/requirements/{rid}/matches")
async def requirement_matches(rid: str, user: dict = Depends(current_user)):
    r = await db.requirements.find_one({"id": rid, "user_id": user["id"]}, P)
    if not r:
        raise HTTPException(404, "Requirement not found")
    lvl = plan_level(user)
    return [{**m, "property": redact(m["property"], lvl)} for m in await matches_for_requirement(r)] if lvl else []


@router.get("/matches")
async def all_matches(user: dict = Depends(current_user)):
    out, seen = [], set()
    for r in await db.requirements.find({"user_id": user["id"], "active": True}, P).to_list(100):
        for m in await matches_for_requirement(r, 30):
            key = (m["property"]["id"], r["id"])
            if key not in seen:
                seen.add(key)
                out.append({**m, "property": redact(m["property"], plan_level(user))})
    return out if plan_level(user) else []


# ---------- notifications ----------
@router.get("/notifications")
async def notifications(user: dict = Depends(current_user)):
    return await db.notifications.find({"user_id": user["id"]}, P).sort("created_at", -1).to_list(300)


@router.post("/notifications/read")
async def mark_read(user: dict = Depends(current_user)):
    await db.notifications.update_many({"user_id": user["id"]}, {"$set": {"read": True}})
    return {"ok": True}


# ---------- calculator scenarios & saved reports ----------
@router.get("/scenarios")
async def scenarios(tool_slug: str | None = None, user: dict = Depends(current_user)):
    q = {"user_id": user["id"], **({"tool_slug": tool_slug} if tool_slug else {})}
    return await db.scenarios.find(q, P).sort("created_at", -1).to_list(500)


@router.post("/scenarios")
async def save_scenario(body: ScenarioIn, user: dict = Depends(current_user)):
    doc = {**body.model_dump(), "id": str(uuid.uuid4()), "user_id": user["id"], "created_at": now_utc()}
    await db.scenarios.insert_one(dict(doc))
    doc.pop("_id", None)
    return doc


@router.delete("/scenarios/{sid}")
async def delete_scenario(sid: str, user: dict = Depends(current_user)):
    await db.scenarios.delete_one({"id": sid, "user_id": user["id"]})
    return {"ok": True}


@router.get("/reports")
async def reports(user: dict = Depends(current_user)):
    return await db.saved_reports.find({"user_id": user["id"]}, P).sort("created_at", -1).to_list(300)


@router.post("/reports")
async def save_report(body: ReportIn, user: dict = Depends(current_user)):
    doc = {**body.model_dump(), "id": str(uuid.uuid4()), "user_id": user["id"], "created_at": now_utc()}
    await db.saved_reports.insert_one(dict(doc))
    doc.pop("_id", None)
    return doc


@router.delete("/reports/{rid}")
async def delete_report(rid: str, user: dict = Depends(current_user)):
    await db.saved_reports.delete_one({"id": rid, "user_id": user["id"]})
    return {"ok": True}


@router.get("/enquiries")
async def my_enquiries(user: dict = Depends(current_user)):
    return await db.enquiries.find({"$or": [{"user_id": user["id"]}, {"email": user["email"]}]}, P).sort("created_at", -1).to_list(300)


@router.get("/summary")
async def summary(user: dict = Depends(current_user)):
    uid = user["id"]
    return {"favourites": await db.favourites.count_documents({"user_id": uid}),
            "requirements": await db.requirements.count_documents({"user_id": uid}),
            "unread": await db.notifications.count_documents({"user_id": uid, "read": False, "channel": "in_app"}),
            "enquiries": await db.enquiries.count_documents({"user_id": uid}),
            "scenarios": await db.scenarios.count_documents({"user_id": uid}),
            "favourite_ids": [f["property_id"] for f in await db.favourites.find({"user_id": uid}, P).to_list(1000)]}
