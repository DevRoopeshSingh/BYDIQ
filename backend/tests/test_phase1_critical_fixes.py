"""Phase 1 regression tests: security, billing/refunds, invoice RBAC, file validation, and property admin edge cases."""

import uuid

import httpx

from .conftest import API_URL


def test_list_properties_limit_and_page_bounds(client):
    assert client.get("/properties", params={"limit": 500}).status_code == 422
    assert client.get("/properties", params={"limit": 0}).status_code == 422
    assert client.get("/properties", params={"page": 0}).status_code == 422
    r = client.get("/properties", params={"limit": 100, "page": 1})
    assert r.status_code == 200, r.text


def test_signed_file_malformed_exp_returns_403(admin_client):
    # Upload a tiny valid PNG first so we have a private or public file id, or test non-existent/private file
    r = admin_client.get("/properties")
    pid = r.json()["items"][0]["id"]
    png_bytes = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
    up = admin_client.post(
        f"/admin/properties/{pid}/files",
        data={"kind": "document"},
        files={"file": ("test.png", png_bytes, "image/png")},
    )
    assert up.status_code == 200, up.text
    fid = up.json()["id"]

    # Non-integer exp must return 403, never 500
    bad = admin_client.get(f"/files/{fid}", params={"exp": "not-an-int", "sig": "deadbeef"})
    assert bad.status_code == 403, bad.text


def test_upload_rejects_spoofed_mime_magic_bytes(admin_client):
    r = admin_client.get("/properties")
    pid = r.json()["items"][0]["id"]
    fake_png = b"<html><script>alert(1)</script></html>"
    up = admin_client.post(
        f"/admin/properties/{pid}/files",
        data={"kind": "photo"},
        files={"file": ("evil.png", fake_png, "image/png")},
    )
    assert up.status_code == 422, up.text


def test_archive_and_verify_source_return_404_for_missing_property(admin_client):
    missing = f"nonexistent-{uuid.uuid4().hex[:8]}"
    assert admin_client.post(f"/admin/properties/{missing}/archive").status_code == 404
    assert admin_client.post(
        f"/admin/properties/{missing}/verify-source",
        params={"verification": "verified"},
    ).status_code == 404


def test_refund_revokes_subscription_and_downgrades_customer(client, admin_client, director_client):
    cfg = client.get("/billing/config").json()
    if cfg["mode"] != "mock":
        return  # Live Razorpay mode cannot be auto-verified without real gateway credentials

    cust = httpx.Client(base_url=API_URL, timeout=30.0)
    try:
        email = f"phase1-refund-{uuid.uuid4().hex[:8]}@example.com"
        name = "Phase1 Refund User"
        r = cust.post("/auth/register", json={"name": name, "email": email, "password": "Phase1Pass@123"})
        assert r.status_code == 200, r.text

        co = cust.post("/billing/checkout", json={"plan": "essential"})
        assert co.status_code == 200, co.text
        ver = cust.post("/billing/verify", json={"order_id": co.json()["order_id"]})
        assert ver.status_code == 200, ver.text
        payment_id = ver.json()["id"]

        # Verify Essential access is active
        assert cust.get("/auth/me").json()["plan"] == "essential"

        # Director can view the customer's invoice with the customer's name (ISS-006)
        inv = director_client.get(f"/billing/invoices/{payment_id}")
        assert inv.status_code == 200, inv.text
        assert inv.json()["billed_to"]["name"] == name
        assert inv.json()["billed_to"]["email"] == email

        # Admin processes refund -> customer must be downgraded to free (ISS-002)
        ref = admin_client.post(f"/admin/payments/{payment_id}/refund", params={"reason": "Phase 1 test"})
        assert ref.status_code == 200, ref.text

        me_after = cust.get("/auth/me").json()
        assert me_after["plan"] == "free", me_after
        assert me_after["plan_expires_at"] is None
    finally:
        cust.close()


def test_public_photo_upload_and_signed_document_download(admin_client, customer_client):
    pid = admin_client.get("/properties").json()["items"][0]["id"]
    png_bytes = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32

    photo_up = admin_client.post(
        f"/admin/properties/{pid}/files",
        data={"kind": "photo"},
        files={"file": ("photo.png", png_bytes, "image/png")},
    )
    assert photo_up.status_code == 200, photo_up.text
    photo_id = photo_up.json()["id"]
    assert admin_client.get(f"/files/{photo_id}").status_code == 200

    doc_up = admin_client.post(
        f"/admin/properties/{pid}/files",
        data={"kind": "document"},
        files={"file": ("doc.png", png_bytes, "image/png")},
    )
    assert doc_up.status_code == 200, doc_up.text
    doc_id = doc_up.json()["id"]
    link = customer_client.get(f"/files/{doc_id}/link")
    assert link.status_code == 200, link.text
    url = link.json()["url"]
    assert url.startswith("/api/v1/files/") or url.startswith("https://")
    if url.startswith("/api/v1/files/"):
        dl = httpx.get(f"{API_URL.removesuffix('/api')}{url}", timeout=30.0)
        assert dl.status_code == 200, dl.text
