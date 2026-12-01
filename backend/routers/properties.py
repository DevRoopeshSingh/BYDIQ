import re
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from lib.auth import has_plan, optional_user, plan_level
from lib.db import db
from lib.engine import acquisition_estimate, investment_metrics, market_report, now_utc
from lib.services import P, get_property, redact

router = APIRouter(tags=["properties"])

SORTS = {"newest": [("created_at", -1)], "price_asc": [("price", 1)], "price_desc": [("price", -1)],
         "auction_date": [("auction_date", 1)], "reduction": [("reduction_pct", -1)], "psf_asc": [("price_psf", 1)]}


def _rng(q: dict, field: str, lo, hi):
    if lo is not None or hi is not None:
        q[field] = {**({"$gte": lo} if lo is not None else {}), **({"$lte": hi} if hi is not None else {})}


@router.get("/meta/locations")
async def locations():
    locs = await db.localities.find({}, P).sort([("city", 1), ("name", 1)]).to_list(5000)
    cities: dict[str, dict] = {}
    for l in locs:
        c = cities.setdefault(l["city"], {"city": l["city"], "state": l["state"], "localities": []})
        c["localities"].append({"name": l["name"], "lat": l["lat"], "lng": l["lng"]})
    return list(cities.values())


@router.get("/meta/filters")
async def filter_meta():
    q = {"status": "active"}
    return {"banks": sorted([b for b in await db.properties.distinct("bank", q) if b]),
            "sources": sorted([s for s in await db.properties.distinct("source", q) if s]),
            "sub_types": sorted([s for s in await db.properties.distinct("sub_type", q) if s]),
            "conditions": sorted([s for s in await db.properties.distinct("condition", q) if s])}


@router.get("/properties")
async def list_properties(q: str | None = None, city: str | None = None, locality: str | None = None,
                          listing_type: str | None = None, category: str | None = None, sub_type: str | None = None,
                          min_price: float | None = None, max_price: float | None = None, bhk: int | None = None,
                          min_carpet: float | None = None, max_carpet: float | None = None,
                          min_builtup: float | None = None, max_builtup: float | None = None,
                          min_psf: float | None = None, max_psf: float | None = None, parking: int | None = None,
                          max_age: int | None = None, condition: str | None = None, possession: str | None = None,
                          auction_status: str | None = None, auction_from: str | None = None, auction_to: str | None = None,
                          bank: str | None = None, source: str | None = None, price_reduced: bool | None = None,
                          new_days: int | None = None, hni: bool | None = None, sort: str = "newest",
                          page: int = Query(1, ge=1), limit: int = Query(24, ge=1, le=100), request: Request = None):
    lvl = plan_level(await optional_user(request))
    if lvl == 0:  # filters on restricted fields would leak them through result sets
        min_carpet = max_carpet = min_builtup = max_builtup = min_psf = max_psf = parking = max_age = None
        condition = possession = None
    if lvl < 2:
        price_reduced = None
        if sort == "reduction":
            sort = "newest"
    if lvl == 0 and sort == "psf_asc":
        sort = "newest"
    f: dict = {"status": "active", "merged_into": None, "listing_type": "auction"}
    if q:
        rx = {"$regex": re.escape(q), "$options": "i"}
        f["$or"] = [{"locality": rx}, {"city": rx}, {"piq_id": rx}, {"bank": rx}] + ([{"title": rx}, {"address": rx}] if lvl else [])
    for k, v in {"city": city, "locality": locality, "listing_type": listing_type, "category": category, "sub_type": sub_type,
                 "condition": condition, "possession": possession, "auction_status": auction_status, "bank": bank,
                 "source": source}.items():
        if v:
            f[k] = v
    if bhk:
        f["bhk"] = {"$gte": 5} if bhk >= 5 else bhk
    _rng(f, "price", min_price, max_price)
    _rng(f, "carpet_area", min_carpet, max_carpet)
    _rng(f, "builtup_area", min_builtup, max_builtup)
    _rng(f, "price_psf", min_psf, max_psf)
    _rng(f, "auction_date", auction_from, auction_to)
    if parking:
        f["parking"] = {"$gte": parking}
    if max_age is not None:
        f["building_age"] = {"$lte": max_age}
    if price_reduced:
        f["price_reduced"] = True
    if hni is not None:
        f["hni"] = hni
    if new_days:
        f["created_at"] = {"$gte": now_utc() - timedelta(days=new_days)}
    total = await db.properties.count_documents(f)
    items = await db.properties.find(f, P).sort(SORTS.get(sort, SORTS["newest"])).skip((page - 1) * limit).limit(limit).to_list(limit)
    return {"items": [redact(p, lvl) for p in items], "total": total, "page": page, "limit": limit, "access_level": lvl}


async def _history(pid: str) -> dict:
    events = await db.auction_events.find({"property_id": pid}, P).sort("auction_no", 1).to_list(200)
    verified = [e for e in events if e.get("verified")]
    first = verified[0]["reserve_price"] if verified else None
    latest = verified[-1]["reserve_price"] if verified else None
    return {"events": events, "first_reserve": first, "latest_reserve": latest,
            "total_reduction": (first - latest) if first and latest else 0,
            "total_reduction_pct": round((first - latest) / first * 100, 2) if first and latest else 0}


async def _report(p: dict, user: dict | None) -> dict:
    comps = await db.comparables.find({"city": p["city"]}, P).to_list(3000)
    rep = market_report(p, comps)
    rep["locked"] = not has_plan(user, "essential")
    if rep["locked"]:
        rep["comparables"] = []
    return rep


@router.get("/properties/{pid}")
async def property_detail(pid: str, request: Request):
    p = await get_property(pid)
    if not p:
        raise HTTPException(404, "Property not found")
    user = await optional_user(request)
    await db.property_views.insert_one({"property_id": p["id"], "user_id": user["id"] if user else None, "at": now_utc()})
    await db.properties.update_one({"id": p["id"]}, {"$inc": {"views": 1}})
    linked = await db.properties.find({"merged_into": p["id"]}, {"_id": 0, "id": 1, "piq_id": 1, "source": 1, "source_url": 1}).to_list(50)
    docs = await db.files.find({"property_id": p["id"]}, {"_id": 0, "path": 0}).to_list(100)
    fav = bool(user and await db.favourites.find_one({"user_id": user["id"], "property_id": p["id"]}))
    lvl = plan_level(user)
    hist = await _history(p["id"]) if lvl >= 2 else {"events": [], "first_reserve": None, "latest_reserve": None, "total_reduction": 0,
                                                       "total_reduction_pct": 0, "locked": True}
    staff = bool(user and user["role"] != "customer")
    docs = [d for d in docs if d["kind"] == "document" or staff] if lvl >= 1 else []  # sale notices / evidence / KYC never public
    sim = await db.properties.find({"status": "active", "listing_type": "auction", "city": p["city"], "category": p["category"],
                                    "id": {"$ne": p["id"]}}, P).limit(4).to_list(4)
    return {"property": redact(p, lvl), "auction_history": hist, "linked_listings": linked if lvl >= 1 else [], "files": docs,
            "is_favourite": fav, "similar": [redact(x, lvl) for x in sim], "access_level": lvl}


@router.get("/properties/{pid}/market")
async def property_market(pid: str, request: Request):
    p = await get_property(pid)
    if not p:
        raise HTTPException(404, "Property not found")
    user = await optional_user(request)
    lvl = plan_level(user)
    if lvl < 2:  # Essential: acquisition estimate only; Free: nothing (dues are restricted)
        return {"locked": True, "access_level": lvl, "acquisition": acquisition_estimate(p) if lvl == 1 else None, "report": None}
    rep = await _report(p, user)
    return {"locked": False, "access_level": lvl, "acquisition": acquisition_estimate(p), "report": {**rep, "investment": investment_metrics(p, rep)}}


@router.get("/compare")
async def compare(ids: str, request: Request):
    user = await optional_user(request)
    lvl = plan_level(user)
    if lvl < 1:
        raise HTTPException(402, "Side-by-side comparison is included with Essential and Premium.")
    pids = [i for i in ids.split(",") if i][:4]
    if not pids:
        raise HTTPException(404, "No valid properties to compare")
    found = await db.properties.find({"$or": [{"id": {"$in": pids}}, {"piq_id": {"$in": pids}}]}, P).to_list(8)
    by_key: dict[str, dict] = {}
    for prop in found:
        by_key[prop["id"]] = prop
        if prop.get("piq_id"):
            by_key[prop["piq_id"]] = prop
    matched = [by_key[pid] for pid in pids if pid in by_key]
    if not matched:
        raise HTTPException(404, "No valid properties to compare")

    prem = lvl >= 2
    comps_by_city: dict[str, list[dict]] = {}
    events_by_prop: dict[str, list[dict]] = {}
    if prem:
        cities = list({p["city"] for p in matched})
        all_comps = await db.comparables.find({"city": {"$in": cities}}, P).to_list(10000)
        for c in all_comps:
            comps_by_city.setdefault(c["city"], []).append(c)
        prop_ids = [p["id"] for p in matched]
        all_events = await db.auction_events.find({"property_id": {"$in": prop_ids}}, P).sort("auction_no", 1).to_list(800)
        for ev in all_events:
            events_by_prop.setdefault(ev["property_id"], []).append(ev)

    out = []
    for p in matched:
        if prem:
            rep = market_report(p, comps_by_city.get(p["city"], []))
            events = events_by_prop.get(p["id"], [])
            verified = [e for e in events if e.get("verified")]
            first = verified[0]["reserve_price"] if verified else None
            latest = verified[-1]["reserve_price"] if verified else None
            total_red_pct = round((first - latest) / first * 100, 2) if first and latest else 0
            market = {k: rep[k] for k in ("asking_benchmark", "median_asking_psf", "comparable_count", "confidence", "indicative_difference_pct")}
            inv = investment_metrics(p, rep)
            auc_cnt = len(events)
        else:
            market = None
            inv = None
            auc_cnt = None
            total_red_pct = None
        out.append({
            "property": redact(p, lvl),
            "market": market,
            "investment": inv,
            "acquisition": acquisition_estimate(p),
            "auction_count": auc_cnt,
            "total_reduction_pct": total_red_pct,
        })
    return out
