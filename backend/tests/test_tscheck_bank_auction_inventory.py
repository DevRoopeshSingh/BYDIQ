"""Criterion: Bank-auction-only inventory — GET /api/properties returns only
bank-auction records (listing_type == "auction"), 14 seeded properties, no
sale/rent listing types leak through."""


def test_properties_list_is_bank_auction_only(client):
    r = client.get("/properties")
    assert r.status_code == 200, r.text
    body = r.json()
    items = body["items"]
    assert body["total"] == 14, f"expected 14 seeded bank-auction properties, got {body['total']}"
    assert len(items) > 0
    listing_types = {p.get("listing_type") for p in items}
    assert listing_types == {"auction"}, f"non-auction listing types leaked: {listing_types}"
    assert all(p.get("status") == "active" for p in items)


def test_properties_list_has_no_sale_or_rent_filter_options(client):
    r = client.get("/properties", params={"listing_type": "sale"})
    assert r.status_code in (200, 422), r.text
    if r.status_code == 200:
        items = r.json()["items"]
        # Even if the param is accepted, no sale/rent record should ever be returned.
        assert all(p.get("listing_type") == "auction" for p in items)
