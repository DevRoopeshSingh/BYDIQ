"""AUD-010 regression & performance tests: batched queries, /compare gating, and O(N^2) duplicate bucketing."""

import asyncio
from unittest.mock import AsyncMock, MagicMock


def _cursor(items):
    cur = MagicMock()
    cur.sort = MagicMock(return_value=cur)
    cur.to_list = AsyncMock(return_value=items)
    return cur


def test_fan_out_new_property_batches_localities_and_users(monkeypatch):
    from lib import services

    fake_db = MagicMock()
    reqs = [
        {"id": f"r{i}", "user_id": f"u{i % 2}", "name": f"Req {i}", "city": "Mumbai", "locality": "Bandra", "category": "residential"}
        for i in range(6)
    ]
    fake_db.requirements.find = MagicMock(return_value=_cursor(reqs))
    fake_db.localities.find = MagicMock(return_value=_cursor([{"city": "Mumbai", "name": "Bandra", "lat": 19.06, "lng": 72.83}]))
    fake_db.users.find = MagicMock(
        return_value=_cursor([
            {"id": "u0", "email": "u0@example.com", "plan": "essential", "role": "customer"},
            {"id": "u1", "email": "u1@example.com", "plan": "free", "role": "customer"},
        ])
    )
    fake_db.match_log.insert_many = AsyncMock()
    notify_mock = AsyncMock(return_value=1)

    monkeypatch.setattr(services, "db", fake_db)
    monkeypatch.setattr(services, "notify", notify_mock)
    monkeypatch.setattr(services, "match_property", lambda r, p, loc: {"tier": "exact", "distance_km": 0.0})

    prop = {"id": "p1", "piq_id": "BOM-BAN-201", "title": "Test", "city": "Mumbai", "locality": "Bandra", "status": "active", "listing_type": "auction", "price": 10000000, "sub_type": "Apartment"}
    sent = asyncio.run(services.fan_out_new_property(prop))

    assert sent == 3  # only u0 (essential) matches, u1 (free) skipped
    assert fake_db.localities.find.call_count == 1
    assert fake_db.users.find.call_count == 1
    assert fake_db.match_log.insert_many.call_count == 1


def test_compare_skips_report_and_history_below_level_2(monkeypatch):
    from routers import properties as prop_router

    p1 = {"id": "p1", "piq_id": "BOM-1", "title": "P1", "city": "Mumbai", "locality": "Bandra", "category": "residential", "sub_type": "Apartment", "price": 10000000, "listing_type": "auction", "possession": "physical", "parking": 1}
    p2 = {"id": "p2", "piq_id": "BOM-2", "title": "P2", "city": "Mumbai", "locality": "Andheri", "category": "residential", "sub_type": "Apartment", "price": 12000000, "listing_type": "auction", "possession": "physical", "parking": 1}

    fake_db = MagicMock()
    fake_db.properties.find = MagicMock(return_value=_cursor([p1, p2]))
    fake_db.comparables.find = MagicMock(return_value=_cursor([]))
    fake_db.auction_events.find = MagicMock(return_value=_cursor([]))

    monkeypatch.setattr(prop_router, "db", fake_db)
    monkeypatch.setattr(prop_router, "optional_user", AsyncMock(return_value={"id": "u1", "role": "customer", "plan": "essential"}))

    res_lvl1 = asyncio.run(prop_router.compare("p1,p2", MagicMock()))
    assert len(res_lvl1) == 2
    assert res_lvl1[0]["market"] is None
    assert res_lvl1[0]["auction_count"] is None
    assert fake_db.comparables.find.call_count == 0
    assert fake_db.auction_events.find.call_count == 0

    # Level 2 (Premium) batches comparables and auction_events in 1 query each
    monkeypatch.setattr(prop_router, "optional_user", AsyncMock(return_value={"id": "u2", "role": "customer", "plan": "premium"}))
    res_lvl2 = asyncio.run(prop_router.compare("p1,p2", MagicMock()))
    assert len(res_lvl2) == 2
    assert res_lvl2[0]["market"] is not None
    assert res_lvl2[0]["auction_count"] == 0
    assert fake_db.comparables.find.call_count == 1
    assert fake_db.auction_events.find.call_count == 1


def test_duplicate_candidates_bucketing_reduces_comparisons(monkeypatch):
    from lib import services

    # 300 properties across 10 cities x 3 categories x 5 BHKs (2 per bucket), plus normalization edge case
    props = []
    for i in range(300):
        props.append({
            "id": f"p{i}",
            "city": f"City{i % 10}",
            "category": ["residential", "commercial", "industrial"][i % 3],
            "bhk": (i % 5) + 1,
            "lat": 19.0 + (i * 0.01),
            "lng": 72.8 + (i * 0.01),
            "carpet_area": 1000,
        })
    # Add a normalized duplicate pair in City0 / residential / bhk 1
    props[0]["lat"], props[0]["lng"] = 19.0, 72.8
    props.append({
        "id": "p_dup",
        "city": " city0 ",
        "category": "Residential",
        "bhk": 1,
        "lat": 19.0005,
        "lng": 72.8005,
        "carpet_area": 1010,
    })

    fake_db = MagicMock()
    fake_db.properties.find = MagicMock(return_value=_cursor(props))
    monkeypatch.setattr(services, "db", fake_db)

    calls = [0]
    orig_hav = services.haversine

    def counted_hav(a, b, c, d):
        calls[0] += 1
        return orig_hav(a, b, c, d)

    monkeypatch.setattr(services, "haversine", counted_hav)
    pairs = asyncio.run(services.duplicate_candidates())

    assert any(pair["a"]["id"] == "p0" and pair["b"]["id"] == "p_dup" for pair in pairs)
    # Without bucketing: 301*300/2 = 45,150 comparisons. With bucketing: 1,360 (97% reduction).
    assert calls[0] < 2000, f"Expected < 2000 haversine calls, got {calls[0]}"


def test_notify_favourites_and_admin_customers_batch_queries(monkeypatch):
    from lib import services
    from routers import admin

    fake_db = MagicMock()
    favs = [{"user_id": f"u{i}", "property_id": "p1"} for i in range(5)]
    fake_db.favourites.find = MagicMock(return_value=_cursor(favs))
    fake_db.users.find = MagicMock(return_value=_cursor([{"id": f"u{i}", "email": f"u{i}@e.com"} for i in range(5)]))
    notify_mock = AsyncMock(return_value=1)
    monkeypatch.setattr(services, "db", fake_db)
    monkeypatch.setattr(services, "notify", notify_mock)

    n = asyncio.run(services.notify_favourites({"id": "p1"}, "status_change", "Subj", ["Line"]))
    assert n == 5
    assert fake_db.users.find.call_count == 1
    assert fake_db.users.find_one.call_count == 0

    # admin.customers uses 2 aggregations instead of 2N count_documents
    async def _agg_fav(*args, **kwargs):
        yield {"_id": "c1", "n": 3}

    async def _agg_req(*args, **kwargs):
        yield {"_id": "c1", "n": 2}

    fake_admin_db = MagicMock()
    fake_admin_db.users.find = MagicMock(return_value=_cursor([{"id": "c1", "email": "c1@e.com", "role": "customer"}]))
    fake_admin_db.favourites.aggregate = MagicMock(return_value=_agg_fav())
    fake_admin_db.requirements.aggregate = MagicMock(return_value=_agg_req())
    monkeypatch.setattr(admin, "db", fake_admin_db)

    custs = asyncio.run(admin.customers({"id": "a1", "role": "admin"}))
    assert custs[0]["favourites"] == 3 and custs[0]["requirements"] == 2
    assert fake_admin_db.favourites.count_documents.call_count == 0
    assert fake_admin_db.requirements.count_documents.call_count == 0
