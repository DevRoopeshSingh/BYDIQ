import re

from fastapi import APIRouter, HTTPException, Request

from lib.auth import has_plan, optional_user, plan_level
from lib.db import db
from lib.engine import investment_metrics, market_report
from lib.services import P, get_property, redact

router = APIRouter(tags=["content"])


@router.get("/learn/articles")
async def articles(q: str | None = None, category: str | None = None, type: str | None = None):
    f: dict = {}
    if q:
        rx = {"$regex": re.escape(q), "$options": "i"}
        f["$or"] = [{"title": rx}, {"summary": rx}, {"body": rx}, {"category": rx}]
    if category:
        f["category"] = category
    if type:
        f["type"] = type
    return await db.articles.find(f, {"_id": 0, "body": 0}).sort("order", 1).to_list(500)


@router.get("/learn/categories")
async def categories():
    return sorted(await db.articles.distinct("category"))


@router.get("/learn/articles/{slug}")
async def article(slug: str):
    a = await db.articles.find_one({"slug": slug}, P)
    if not a:
        raise HTTPException(404, "Article not found")
    related = await db.articles.find({"category": a["category"], "slug": {"$ne": slug}}, {"_id": 0, "body": 0}).limit(4).to_list(4)
    return {**a, "related": related}


@router.get("/content/{key}")
async def content(key: str):
    c = await db.content.find_one({"key": key}, P)
    if not c:
        raise HTTPException(404, "Content not found")
    return c


@router.get("/hni/opportunities")
async def hni_opps(request: Request):
    lvl = plan_level(await optional_user(request))
    items = await db.properties.find({"status": "active", "hni": True, "merged_into": None}, P).sort("price", -1).to_list(50)
    return [redact(p, lvl) for p in items]


@router.get("/hni/dossier/{pid}")
async def dossier(pid: str, request: Request):
    user = await optional_user(request)
    if not has_plan(user, "premium"):
        raise HTTPException(402, "Investment research dossiers are included with the Premium plan.")
    p = await get_property(pid)
    if not p:
        raise HTTPException(404, "Property not found")
    rep = market_report(p, await db.comparables.find({"city": p["city"]}, P).to_list(3000))
    inv = investment_metrics(p, rep)
    total = inv["acquisition"]["total"]
    bench = rep.get("asking_benchmark") or total
    exits = [{"strategy": s, "years": y, "assumed_growth_pct": g, "exit_value": round(bench * (1 + g / 100) ** y),
              "gain_vs_cost": round(bench * (1 + g / 100) ** y - total)}
             for s, y, g in (("Early resale", 2, 4), ("Medium-term hold", 5, 5), ("Long-term rental hold", 10, 6))]
    return {"property": redact(p, 2), "market": rep, "investment": inv, "exit_scenarios": exits,
            "disclaimer": "Indicative research only. Not a certified valuation, investment advice or guarantee of returns."}
