"""Criterion: Free/anonymous entitlements enforced server-side, and Essential vs
Premium tiering. Anonymous / free@bydiq.com must not receive building name, lat/lng,
carpet_area, dues, history or market fields; access_level must be 0. Essential
(customer@bydiq.com) sees specs/location/acquisition but auction history and market
report stay locked; Premium (premium@bydiq.com) gets full history + market report."""

import httpx

from .conftest import API_URL, FREE_EMAIL, FREE_PASSWORD

RESTRICTED_FIELDS = ["lat", "lng", "carpet_area", "society_dues", "tax_dues", "address"]


def _seeded_property_id(client) -> str:
    r = client.get("/properties")
    assert r.status_code == 200, r.text
    items = r.json()["items"]
    assert items, "no seeded properties available for entitlement check"
    return items[0]["id"]


def test_anonymous_sees_restricted_fields_and_access_level_zero(client):
    pid = _seeded_property_id(client)
    r = client.get(f"/properties/{pid}")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["access_level"] == 0, body
    p = body["property"]
    for f in RESTRICTED_FIELDS:
        assert p.get(f) in (None, [], ""), f"anonymous user received restricted field {f}={p.get(f)}"
    assert body["auction_history"]["locked"] is True


def test_free_account_sees_same_restrictions_as_anonymous(client):
    pid = _seeded_property_id(client)
    with httpx.Client(base_url=API_URL, timeout=30.0) as c:
        r = c.post("/auth/login", json={"email": FREE_EMAIL, "password": FREE_PASSWORD})
        assert r.status_code == 200, r.text
        r = c.get(f"/properties/{pid}")
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["access_level"] == 0, body
        p = body["property"]
        for f in RESTRICTED_FIELDS:
            assert p.get(f) in (None, [], ""), f"free user received restricted field {f}={p.get(f)}"


def test_essential_sees_specs_but_history_and_market_locked(customer_client):
    pid = _seeded_property_id(customer_client)
    r = customer_client.get(f"/properties/{pid}")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["access_level"] == 1, body
    p = body["property"]
    # Essential unlocks specs/location.
    assert p.get("lat") is not None
    assert p.get("carpet_area") is not None
    # ...but auction history stays locked.
    assert body["auction_history"]["locked"] is True, body["auction_history"]
    # Market report stays locked for Essential, though acquisition estimate is visible.
    r = customer_client.get(f"/properties/{pid}/market")
    assert r.status_code == 200, r.text
    market = r.json()
    assert market["locked"] is True
    assert market["report"] is None
    assert market["acquisition"] is not None


def test_premium_sees_full_history_and_market_report(premium_client):
    pid = _seeded_property_id(premium_client)
    r = premium_client.get(f"/properties/{pid}")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["access_level"] == 2, body
    assert body["auction_history"].get("locked") is not True
    assert isinstance(body["auction_history"]["events"], list)

    r = premium_client.get(f"/properties/{pid}/market")
    assert r.status_code == 200, r.text
    market = r.json()
    assert market["locked"] is False
    assert market["report"] is not None
    assert market["report"].get("locked") is not True
