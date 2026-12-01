"""Shared property services: id generation, queries, matching fan-out, auction events, duplicates."""

import re
import uuid

from lib.db import db
from lib.engine import haversine, inr, match_property, now_utc, TIER_ORDER
from lib.notify import notify, price_drop_lines

P = {"_id": 0}


def psf(doc: dict) -> float | None:
    area = doc.get("carpet_area") or doc.get("builtup_area")
    return round(doc["price"] / area) if area and doc.get("price") else None


async def new_piq_id(city: str, locality: str) -> str:
    cc = {"mumbai": "BOM", "navi mumbai": "NAV", "thane": "THN"}.get(city.lower(), re.sub(r"[^A-Z]", "", city.upper())[:3] or "IND")
    lc = re.sub(r"[^A-Z]", "", locality.upper())[:3] or "GEN"
    n = await db.counters.find_one_and_update({"id": "piq"}, {"$inc": {"seq": 1}}, upsert=True, return_document=True)
    return f"{cc}-{lc}-{200 + n['seq']:03d}"


async def get_property(pid: str) -> dict | None:
    return await db.properties.find_one({"$or": [{"id": pid}, {"piq_id": pid}]}, P)


async def locality_coords(city: str, locality: str | None) -> dict | None:
    q = {"city": {"$regex": f"^{re.escape(city)}$", "$options": "i"}}
    if locality:
        q["name"] = {"$regex": f"^{re.escape(locality)}$", "$options": "i"}
    loc = await db.localities.find_one(q, P)
    return loc


async def matches_for_requirement(req: dict, limit: int = 60) -> list[dict]:
    loc = await locality_coords(req["city"], req.get("locality"))
    props = await db.properties.find({"status": "active", "merged_into": None}, P).to_list(2000)
    out = []
    for p in props:
        m = match_property(req, p, loc)
        if m:
            out.append({**m, "property": p, "requirement_id": req["id"], "requirement_name": req["name"]})
    out.sort(key=lambda x: (TIER_ORDER[x["tier"]], x["distance_km"] or 0))
    return out[:limit]


async def fan_out_new_property(p: dict) -> int:
    """Notify owners of active requirements for which a newly published property is an exact or 5 km nearby match."""
    if p.get("status") != "active":
        return 0
    reqs = await db.requirements.find({"active": True}, P).to_list(5000)
    if not reqs:
        return 0
    all_locs = await db.localities.find({}, P).to_list(5000)
    loc_exact: dict[tuple[str, str], dict] = {}
    loc_city: dict[str, dict] = {}
    for loc_doc in all_locs:
        c_key = (loc_doc.get("city") or "").lower()
        n_key = (loc_doc.get("name") or "").lower()
        loc_exact.setdefault((c_key, n_key), loc_doc)
        loc_city.setdefault(c_key, loc_doc)

    matched: list[tuple[dict, dict]] = []
    for r in reqs:
        c_key = (r.get("city") or "").lower()
        l_name = r.get("locality")
        loc = loc_exact.get((c_key, l_name.lower())) if l_name else loc_city.get(c_key)
        m = match_property(r, p, loc)
        if m and m["tier"] != "potential":
            matched.append((r, m))
    if not matched:
        return 0

    uids = list({r["user_id"] for r, _ in matched})
    users_list = await db.users.find({"id": {"$in": uids}}, P).to_list(len(uids))
    users_by_id = {u["id"]: u for u in users_list}

    from lib.auth import has_plan

    sent = 0
    match_logs: list[dict] = []
    for r, m in matched:
        user = users_by_id.get(r["user_id"])
        if not user or not has_plan(user, "essential"):  # matching alerts are an Essential/Premium entitlement
            continue
        label = "Exact Match" if m["tier"] == "exact" else f"Nearby Match ({m['distance_km']} km)"
        await notify(user, "new_match", f"New {label} for '{r['name']}'",
                     [f"{p['title']} ({p['piq_id']}) in {p['locality']}, {p['city']}",
                      f"{'Reserve' if p['listing_type'] == 'auction' else 'Asking'} price: {inr(p['price'])}",
                      f"Configuration: {p.get('config') or p['sub_type']} · {p.get('carpet_area') or '—'} sq.ft carpet"], p,
                     key=f"new_match:{p['id']}:{r['id']}")
        match_logs.append({"id": str(uuid.uuid4()), "user_id": user["id"], "requirement_id": r["id"],
                           "property_id": p["id"], "tier": m["tier"], "created_at": now_utc()})
        sent += 1
    if match_logs:
        await db.match_log.insert_many(match_logs)
    return sent


async def add_auction_event(p: dict, ev: dict, actor: dict | None = None) -> dict:
    """Append (never overwrite) an auction notice, compute reductions, and alert ONLY users who favourited the property."""
    prev_events = await db.auction_events.find({"property_id": p["id"]}, P).sort("auction_no", 1).to_list(200)
    verified_prev = [e for e in prev_events if e.get("verified")]
    prev = verified_prev[-1]["reserve_price"] if verified_prev else None
    first = verified_prev[0]["reserve_price"] if verified_prev else ev["reserve_price"]
    new = ev["reserve_price"]
    red = (prev - new) if prev else None
    doc = {**ev, "id": str(uuid.uuid4()), "property_id": p["id"], "auction_no": len(prev_events) + 1,
           "previous_reserve": prev, "reduction_amount": red if red and red > 0 else (red or None),
           "reduction_pct": round(red / prev * 100, 2) if prev and red else None,
           "total_reduction_from_first": first - new, "total_reduction_pct_from_first": round((first - new) / first * 100, 2) if first else 0,
           "created_at": now_utc(), "recorded_by": actor["email"] if actor else "seed"}
    await db.auction_events.insert_one(dict(doc))
    status_map = {"postponed": "postponed", "cancelled": "cancelled", "withdrawn": "cancelled", "successful": "sold",
                  "unsuccessful": "unsold", "pending": "upcoming", "rescheduled": "upcoming"}
    upd = {"auction_status": status_map[ev["outcome"]], "auction_date": ev.get("revised_date") or ev["auction_date"],
           "updated_at": now_utc()}
    if ev.get("emd"):
        upd["emd"] = ev["emd"]
    genuine_drop = bool(ev.get("verified") and prev and new < prev)
    if ev.get("verified"):
        upd["price"] = new
        upd["price_psf"] = psf({**p, "price": new})
        upd["first_reserve"] = first
        total = first - new
        upd["price_reduced"] = total > 0
        upd["reduction_pct"] = round(total / first * 100, 2) if total > 0 else 0
    await db.properties.update_one({"id": p["id"]}, {"$set": upd})
    notified = 0
    if genuine_drop and actor is not None:
        favs = await db.favourites.find({"property_id": p["id"]}, P).to_list(5000)
        uids = list({f["user_id"] for f in favs})
        users_by_id = {u["id"]: u for u in await db.users.find({"id": {"$in": uids}}, P).to_list(len(uids))} if uids else {}
        for f in favs:
            user = users_by_id.get(f["user_id"])
            if user:
                notified += await notify(user, "price_drop", "BYDIQ Price Drop Alert",
                                         price_drop_lines(p, prev, new, ev.get("revised_date")), p,
                                         key=f"price_drop:{doc['id']}:{user['id']}") and 1
    doc["favourite_users_notified"] = notified
    return doc


async def notify_favourites(p: dict, ntype: str, subject: str, lines: list[str]) -> int:
    favs = await db.favourites.find({"property_id": p["id"]}, P).to_list(5000)
    uids = list({f["user_id"] for f in favs})
    users_by_id = {u["id"]: u for u in await db.users.find({"id": {"$in": uids}}, P).to_list(len(uids))} if uids else {}
    n = 0
    for f in favs:
        user = users_by_id.get(f["user_id"])
        if user:
            await notify(user, ntype, subject, lines, p)
            n += 1
    return n


async def duplicate_candidates() -> list[dict]:
    props = await db.properties.find({"status": {"$ne": "archived"}, "merged_into": None}, P).to_list(3000)
    buckets: dict[tuple, list[tuple[int, dict]]] = {}
    for idx, p in enumerate(props):
        key = ((p.get("city") or "").strip().lower(), (p.get("category") or "").strip().lower(), p.get("bhk"))
        buckets.setdefault(key, []).append((idx, p))

    ordered_pairs: list[tuple[int, int, dict]] = []
    for bucket in buckets.values():
        if len(bucket) < 2:
            continue
        for pos, (i, a) in enumerate(bucket):
            ca = a.get("carpet_area") or 0
            if not ca:
                continue
            for j, b in bucket[pos + 1:]:
                cb = b.get("carpet_area") or 0
                if not cb:
                    continue
                area_diff = abs(ca - cb) / max(ca, cb)
                if area_diff > 0.05:
                    continue
                d = haversine(a["lat"], a["lng"], b["lat"], b["lng"])
                if d <= 0.15:
                    score = 100 - d * 200 - (area_diff * 200)
                    ordered_pairs.append((
                        i,
                        j,
                        {
                            "a": a,
                            "b": b,
                            "distance_m": round(d * 1000),
                            "area_diff_pct": round(area_diff * 100, 2),
                            "score": round(score),
                            "evidence": ["Same city & category", f"{round(d * 1000)} m apart", "Same configuration", "Carpet area within 5%"],
                        },
                    ))
    ordered_pairs.sort(key=lambda item: (item[0], item[1]))
    return [pair for _, _, pair in ordered_pairs]


# ---------------- membership entitlements (server-side field stripping) ----------------
FREE_FIELDS = {"id", "piq_id", "listing_type", "category", "sub_type", "config", "bhk", "city", "state", "locality", "price", "bank",
               "bank_branch", "notice_type", "auction_date", "auction_status", "emd", "images", "verification", "is_demo", "status", "created_at"}
PREMIUM_FIELDS = {"price_reduced": False, "reduction_pct": None, "first_reserve": None, "monthly_rent_estimate": None}
NULLABLE = ["title", "address", "lat", "lng", "carpet_area", "builtup_area", "super_builtup_area", "price_psf", "parking", "building_age",
            "floor", "condition", "ready_to_move", "possession", "description", "society_dues", "tax_dues", "source", "source_url"]


def redact(p: dict, level: int) -> dict:
    """level 0=free/anon, 1=essential, 2=premium/staff. Restricted fields never leave the server."""
    if level == 0:
        out = {k: p.get(k) for k in FREE_FIELDS} | {k: None for k in NULLABLE}
        out |= {"title": f"{p.get('config') or p.get('sub_type')} · {p['locality']}, {p['city']}", "amenities": [], "sources": [],
                "hni": p.get("hni", False), "merged_into": None, "views": 0}
    else:
        out = dict(p)
    if level < 2:
        out |= PREMIUM_FIELDS
    out["access_level"] = level
    return out
