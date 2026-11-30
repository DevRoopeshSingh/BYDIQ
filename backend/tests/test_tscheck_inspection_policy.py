"""Criterion: Late cancel / no-show policy — marking an inspection no_show records
Warning 1, a 2nd no_show records Warning 2, and a 3rd+ records a pending-approval
₹500 fee (never auto-charged) and pauses new inspection requests.

Uses a freshly-registered tscheck customer (upgraded to Essential via the mock
checkout) against a seeded auction property, so the shared demo accounts and
their seeded inspection history (INS-1001/INS-1002) are never touched.
"""

import uuid

import httpx

from .conftest import ADMIN_EMAIL, ADMIN_PASSWORD, API_URL


def _register_essential_customer() -> httpx.Client:
    c = httpx.Client(base_url=API_URL, timeout=30.0)
    email = f"tscheck-inspection-{uuid.uuid4().hex[:8]}@example.com"
    r = c.post("/auth/register", json={"name": "TEST_ Inspection Policy", "email": email, "password": "Tscheck@123", "phone": "9000000001"})
    assert r.status_code == 200, r.text
    # Upgrade to Essential via the mock checkout (Razorpay is mocked in this env).
    r = c.post("/billing/checkout", json={"plan": "essential"})
    assert r.status_code == 200, r.text
    order = r.json()
    r = c.post("/billing/verify", json={"order_id": order["order_id"], "razorpay_payment_id": "mock", "razorpay_signature": "mock"})
    assert r.status_code == 200, r.text
    return c


def test_no_show_policy_progression_warning1_warning2_fee_pending(client):
    cust = _register_essential_customer()
    staff = httpx.Client(base_url=API_URL, timeout=30.0)
    try:
        r = staff.post("/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
        assert r.status_code == 200, r.text

        r = client.get("/properties")
        pid = r.json()["items"][0]["id"]

        outcomes = []
        for _ in range(3):
            r = cust.post("/me/inspections", json={"property_id": pid, "preferred_notes": "TEST_ slot", "policy_ack": True})
            assert r.status_code == 200, r.text
            iid = r.json()["id"]
            r = staff.patch(f"/admin/inspections/{iid}", json={"action": "no_show"})
            assert r.status_code == 200, r.text

        me = cust.get("/auth/me").json()
        r = staff.get("/admin/incidents")
        assert r.status_code == 200, r.text
        incidents = [n for n in r.json() if n["user_id"] == me["id"]]
        incidents.sort(key=lambda n: n["number"])
        assert len(incidents) == 3, incidents
        assert incidents[0]["outcome"] == "warning_1"
        assert incidents[1]["outcome"] == "warning_2"
        assert incidents[2]["outcome"] == "fee_and_restriction"
        assert incidents[2]["fee_amount"] == 500
        assert incidents[2]["fee_status"] == "pending_approval", "fee must stay pending staff approval, never auto-charged"

        # New requests are now paused.
        r = cust.post("/me/inspections", json={"property_id": pid, "preferred_notes": "TEST_ blocked", "policy_ack": True})
        assert r.status_code == 403, r.text
    finally:
        staff.close()
        cust.close()
