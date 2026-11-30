"""Domain engine: geo, INR formatting, matching (exact / nearby 5 km / potential), market intelligence, acquisition."""

import math
import statistics
from datetime import datetime, timezone

NEARBY_KM = 5.0  # fixed by product spec — never user-selectable
AREA_FACTOR = {"carpet": 1.0, "builtup": 1.2, "super_builtup": 1.35}  # loading assumptions to derive carpet-equivalent
STAMP = {"rate": 0.06, "reg_rate": 0.01, "reg_cap": 30000, "effective_from": "2024-04-01",
         "note": "Maharashtra urban: 5% stamp duty + 1% metro cess; registration 1% capped at ₹30,000"}


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def haversine(lat1, lng1, lat2, lng2) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2 - lat1), math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def inr(v: float | None) -> str:
    if v is None:
        return "—"
    if v >= 1e7:
        return f"₹{v / 1e7:.2f} Cr"
    if v >= 1e5:
        return f"₹{v / 1e5:.2f} lakh"
    return f"₹{v:,.0f}"


def carpet_equiv(doc: dict) -> tuple[float | None, str]:
    if doc.get("carpet_area"):
        return float(doc["carpet_area"]), "carpet"
    if doc.get("builtup_area"):
        return doc["builtup_area"] / AREA_FACTOR["builtup"], "derived_from_builtup"
    if doc.get("super_builtup_area"):
        return doc["super_builtup_area"] / AREA_FACTOR["super_builtup"], "derived_from_super_builtup"
    return None, "unknown"


# ---------------- matching ----------------
TIER_ORDER = {"exact": 0, "nearby": 1, "potential": 2}


def match_property(req: dict, p: dict, req_loc: dict | None) -> dict | None:
    if p.get("listing_type") != "auction":
        return None
    if req.get("category") and req["category"] != p.get("category"):
        return None
    if req.get("sub_type") and req["sub_type"] != p.get("sub_type"):
        return None

    dist = None
    if req_loc and p.get("lat") is not None:
        dist = haversine(req_loc["lat"], req_loc["lng"], p["lat"], p["lng"])
    if req.get("locality"):
        loc_exact = (p.get("locality") or "").lower() == req["locality"].lower()
    else:
        loc_exact = (p.get("city") or "").lower() == (req.get("city") or "").lower()
    if loc_exact:
        tier = "exact"
    elif dist is not None and dist <= NEARBY_KM:
        tier = "nearby"
    else:
        return None

    reasons: list[str] = []
    price = p.get("price") or 0
    mx, mn = req.get("max_budget"), req.get("min_budget")
    if mx and price > mx:
        if price > mx * 1.10:
            return None
        reasons.append(f"Price {inr(price)} is {((price - mx) / mx * 100):.1f}% above your maximum budget of {inr(mx)}")
    if mn and price < mn:
        if price < mn * 0.85:
            return None
        reasons.append(f"Price {inr(price)} is below your minimum budget of {inr(mn)}")

    basis = req.get("area_basis") or "carpet"
    area = p.get("carpet_area") if basis == "carpet" else (p.get("builtup_area") or p.get("carpet_area"))
    amin, amax = req.get("min_area"), req.get("max_area")
    if area:
        if amin and area < amin:
            if area < amin * 0.9:
                return None
            reasons.append(f"{basis.title()} area {area:.0f} sq.ft is marginally below your minimum of {amin:.0f} sq.ft")
        if amax and area > amax:
            if area > amax * 1.1:
                return None
            reasons.append(f"{basis.title()} area {area:.0f} sq.ft is marginally above your maximum of {amax:.0f} sq.ft")
    if req.get("bhk") and p.get("bhk") is not None and p["bhk"] != req["bhk"]:
        if abs(p["bhk"] - req["bhk"]) > 1:
            return None
        reasons.append(f"{p['bhk']} BHK configuration instead of {req['bhk']} BHK")
    need_park = req.get("parking") or 0
    if need_park and (p.get("parking") or 0) < need_park:
        if (p.get("parking") or 0) < need_park - 1:
            return None
        reasons.append(f"{p.get('parking') or 0} parking space(s) against your requirement of {need_park}")
    if req.get("condition") and p.get("condition") and req["condition"] != p["condition"]:
        reasons.append(f"Condition is '{p['condition']}' rather than '{req['condition']}'")
    if req.get("ready_to_move") and not p.get("ready_to_move"):
        reasons.append("Not ready to move in")
    if reasons:
        tier = "potential"
    return {"tier": tier, "distance_km": round(dist, 2) if dist is not None else None, "reasons": reasons}


# ---------------- market intelligence ----------------
def market_report(subject: dict, comps: list[dict]) -> dict:
    s_carpet, s_basis = carpet_equiv(subject)
    rows = []
    for c in comps:
        if c.get("category") != subject.get("category"):
            continue
        if subject.get("lat") is not None and c.get("lat") is not None:
            d = haversine(subject["lat"], subject["lng"], c["lat"], c["lng"])
        else:
            d = None
        if d is not None and d > NEARBY_KM:
            continue
        if subject.get("bhk") and c.get("bhk") and abs(c["bhk"] - subject["bhk"]) > 1:
            continue
        c_carpet, c_basis = carpet_equiv(c)
        if s_carpet and c_carpet and not (0.6 * s_carpet <= c_carpet <= 1.4 * s_carpet):
            continue
        psf = c["price"] / c_carpet if c_carpet else None
        rows.append({**c, "distance_km": round(d, 2) if d is not None else None, "carpet_equiv": round(c_carpet or 0),
                     "carpet_basis": c_basis, "psf_carpet": round(psf) if psf else None})
    asking = [r for r in rows if r["price_type"] == "asking"]
    registered = [r for r in rows if r["price_type"] == "registered"]
    auction_sale = [r for r in rows if r["price_type"] == "auction_sale"]
    ap = [r["price"] for r in asking]
    apsf = [r["psf_carpet"] for r in asking if r["psf_carpet"]]
    rpsf = [r["psf_carpet"] for r in registered if r["psf_carpet"]]
    median_psf = statistics.median(apsf) if apsf else None
    benchmark = median_psf * s_carpet if median_psf and s_carpet else None
    reg_benchmark = statistics.median(rpsf) * s_carpet if rpsf and s_carpet else None
    diff_pct = ((benchmark - subject["price"]) / benchmark * 100) if benchmark else None
    close = [r for r in asking if (r["distance_km"] or 0) <= 2 and r.get("bhk") == subject.get("bhk") and r["carpet_basis"] == "carpet"]
    confidence = "High" if len(close) >= 5 else "Medium" if len(asking) >= 3 else "Low"
    sources = sorted({r["source"] for r in rows})
    dates = [r["collected_at"] for r in rows if r.get("collected_at")]
    return {
        "subject_price": subject["price"], "subject_price_type": "auction_reserve" if subject.get("listing_type") == "auction" else "asking",
        "subject_carpet_equiv": round(s_carpet) if s_carpet else None, "subject_area_basis": s_basis,
        "comparable_count": len(asking), "registered_count": len(registered),
        "lowest_asking": min(ap) if ap else None, "highest_asking": max(ap) if ap else None,
        "median_asking": statistics.median(ap) if ap else None,
        "median_asking_psf": round(median_psf) if median_psf else None,
        "median_registered_psf": round(statistics.median(rpsf)) if rpsf else None,
        "asking_benchmark": round(benchmark) if benchmark else None,
        "registered_benchmark": round(reg_benchmark) if reg_benchmark else None,
        "indicative_difference_pct": round(diff_pct, 2) if diff_pct is not None else None,
        "confidence": confidence, "sources": sources,
        "latest_collection": max(dates) if dates else None,
        "comparables": sorted(rows, key=lambda r: (r["price_type"], r["distance_km"] or 0)),
        "auction_sales": auction_sale,
        "method": "Comparables within 5 km, same category, ±1 BHK, carpet-equivalent area within ±40%. Built-up and super built-up areas are converted to carpet-equivalent using loading factors of 1.20 and 1.35 respectively.",
    }


def acquisition_estimate(p: dict) -> dict:
    price = p.get("price") or 0
    stamp = price * STAMP["rate"]
    reg = min(price * STAMP["reg_rate"], STAMP["reg_cap"])
    dues = (p.get("society_dues") or 0) + (p.get("tax_dues") or 0)
    legal = 50000 if price < 2e7 else 100000
    total = price + stamp + reg + dues + legal
    return {"price": price, "stamp_duty": round(stamp), "registration": round(reg), "known_dues": dues,
            "legal_and_diligence": legal, "total": round(total), "assumptions": STAMP["note"] + f" (effective {STAMP['effective_from']}); legal & diligence allowance is indicative."}


def investment_metrics(p: dict, report: dict) -> dict:
    acq = acquisition_estimate(p)
    bench = report.get("asking_benchmark")
    rent = p.get("monthly_rent_estimate") or 0
    gross_yield = rent * 12 / acq["total"] * 100 if acq["total"] and rent else None
    discount = (bench - acq["total"]) / bench * 100 if bench else None
    years, growth = 5, 0.05
    resale = (bench or acq["total"]) * (1 + growth) ** years
    profit = resale - acq["total"] + rent * 12 * years * 0.75
    roi = profit / acq["total"] * 100 if acq["total"] else None
    return {"acquisition": acq, "market_benchmark": bench, "indicative_discount_pct": round(discount, 2) if discount is not None else None,
            "gross_rental_yield_pct": round(gross_yield, 2) if gross_yield else None,
            "estimated_roi_5y_pct": round(roi, 2) if roi is not None else None,
            "roi_assumptions": "5-year hold, 5% annual appreciation on benchmark, 25% rent leakage (vacancy, maintenance, tax). Estimate only."}
