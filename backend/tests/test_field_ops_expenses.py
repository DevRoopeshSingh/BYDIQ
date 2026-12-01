"""AUD-006 regression tests: field check-in/check-out, expense submission/retrieval, and RBAC."""

import uuid

import httpx

from .conftest import API_URL, EDITOR_EMAIL, EDITOR_PASSWORD


def test_field_visit_checkin_checkout_and_expenses(admin_client, customer_client, client):
    props = client.get("/properties").json()["items"]
    pid = props[0]["id"]

    # Create an inspection request as an Essential/Premium customer (customer_client is Essential)
    ins_resp = customer_client.post(
        "/me/inspections",
        json={"property_id": pid, "preferred_notes": "AUD-006 field test", "policy_ack": True},
    )
    assert ins_resp.status_code == 200, ins_resp.text
    iid = ins_resp.json()["id"]

    # Unauthorized: customer and editor (lacks verification area) must get 403
    assert customer_client.post(f"/admin/inspections/{iid}/field-visit", json={"action": "check_in"}).status_code == 403
    assert customer_client.post(
        f"/admin/inspections/{iid}/expenses",
        json={"amount": 250, "category": "Travel"},
    ).status_code == 403

    editor = httpx.Client(base_url=API_URL, timeout=30.0)
    try:
        assert editor.post("/auth/login", json={"email": EDITOR_EMAIL, "password": EDITOR_PASSWORD}).status_code == 200
        assert editor.post(f"/admin/inspections/{iid}/field-visit", json={"action": "check_in"}).status_code == 403
        assert editor.get(f"/admin/inspections/{iid}/expenses").status_code == 403
    finally:
        editor.close()

    # Check-out before check-in must fail (400)
    co_early = admin_client.post(f"/admin/inspections/{iid}/field-visit", json={"action": "check_out"})
    assert co_early.status_code == 400, co_early.text

    # Valid check-in -> 200
    ci = admin_client.post(f"/admin/inspections/{iid}/field-visit", json={"action": "check_in", "note": "Arrived"})
    assert ci.status_code == 200, ci.text

    # Duplicate check-in -> 409
    ci_dup = admin_client.post(f"/admin/inspections/{iid}/field-visit", json={"action": "check_in"})
    assert ci_dup.status_code == 409, ci_dup.text

    # Valid check-out -> 200
    co = admin_client.post(f"/admin/inspections/{iid}/field-visit", json={"action": "check_out", "note": "Done"})
    assert co.status_code == 200, co.text

    # Invalid expense amount -> 422
    bad_exp = admin_client.post(
        f"/admin/inspections/{iid}/expenses",
        json={"amount": -50, "category": "Travel"},
    )
    assert bad_exp.status_code == 422, bad_exp.text

    # Valid expense submission & retrieval
    exp = admin_client.post(
        f"/admin/inspections/{iid}/expenses",
        json={"amount": 450, "category": "Travel", "note": "Cab to site"},
    )
    assert exp.status_code == 200, exp.text
    assert exp.json()["amount"] == 450

    listed = admin_client.get(f"/admin/inspections/{iid}/expenses")
    assert listed.status_code == 200, listed.text
    assert any(x["id"] == exp.json()["id"] for x in listed.json())
