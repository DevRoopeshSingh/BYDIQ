"""Criterion: Role permissions — Director sees all 15 admin areas and the
role-permission matrix; editor@bydiq.com cannot GET /api/admin/payments (403);
an editor-created property is hidden from the public listing until approved
in Tasks & Approvals."""

import uuid


def test_director_has_all_admin_areas_including_role_permissions(director_client):
    r = director_client.get("/admin/my-areas")
    assert r.status_code == 200, r.text
    areas = set(r.json()["areas"])
    expected = {"reports", "properties", "auctions", "verification", "inspections", "kyc",
                "data", "customers", "enquiries", "comms", "commercial", "content", "staff", "audit"}
    assert expected.issubset(areas), f"director missing areas: {expected - areas}"

    r = director_client.get("/admin/role-permissions")
    assert r.status_code == 200, r.text


def test_editor_cannot_access_payments(editor_client):
    r = editor_client.get("/admin/payments")
    assert r.status_code == 403, r.text
    assert "commercial" in r.text


def test_editor_created_property_hidden_until_approved(editor_client, director_client):
    unique = uuid.uuid4().hex[:8]
    payload = {
        "title": f"TSCHECK-{unique} Test Auction Flat", "listing_type": "auction", "category": "residential",
        "sub_type": "Apartment", "bhk": 2, "city": "Thane", "state": "Maharashtra", "locality": "Tscheck Locality",
        "lat": 19.2, "lng": 72.9, "price": 5000000, "bank": "Test Bank", "notice_type": "SARFAESI Auction",
        "verification": "unverified",
    }
    r = editor_client.post("/admin/properties", json=payload)
    assert r.status_code == 200, r.text
    created = r.json()
    pid = created["id"]
    try:
        assert created["status"] == "pending_review", created
        assert created.get("approval") == "pending"

        # Hidden from the public listing while pending review.
        r = editor_client.get("/properties")
        assert r.status_code == 200, r.text
        public_ids = {p["id"] for p in r.json()["items"]}
        assert pid not in public_ids, "editor-created property leaked into public listing before approval"

        # Visible to a director in Tasks & Approvals.
        r = director_client.get("/admin/approvals", params={"status": "pending"})
        assert r.status_code == 200, r.text
        pending_property_ids = {a.get("property_id") for a in r.json()}
        assert pid in pending_property_ids, "pending property not found in Tasks & Approvals queue"
    finally:
        director_client.post(f"/admin/properties/{pid}/archive")
