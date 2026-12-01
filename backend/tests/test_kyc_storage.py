"""AUD-002 regression tests: KYC S3/local storage persistence, metadata, privacy, and failure handling."""

import asyncio
import io
import uuid
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
from starlette.datastructures import Headers, UploadFile

from .conftest import API_URL


def test_kyc_upload_local_fallback_metadata_and_authorization(client, admin_client):
    cust_a = httpx.Client(base_url=API_URL, timeout=30.0)
    cust_b = httpx.Client(base_url=API_URL, timeout=30.0)
    try:
        r_a = cust_a.post(
            "/auth/register",
            json={"name": "KYC Owner", "email": f"kyc-a-{uuid.uuid4().hex[:8]}@example.com", "password": "KycPass@123"},
        )
        assert r_a.status_code == 200, r_a.text
        uid_a = r_a.json()["id"]

        r_b = cust_b.post(
            "/auth/register",
            json={"name": "KYC Other", "email": f"kyc-b-{uuid.uuid4().hex[:8]}@example.com", "password": "KycPass@123"},
        )
        assert r_b.status_code == 200, r_b.text

        png_bytes = b"\x89PNG\r\n\x1a\n" + b"\x00" * 40
        up = cust_a.post(
            "/me/kyc",
            data={"doc_type": "PAN card", "doc_number": "ABCDE1234F", "consent": "true"},
            files={"file": ("pan.png", png_bytes, "image/png")},
        )
        assert up.status_code == 200, up.text
        assert up.json()["status"] == "submitted"
        assert up.json()["doc_number_masked"].endswith("234F")

        queue = admin_client.get("/admin/kyc")
        assert queue.status_code == 200, queue.text
        rec = next((k for k in queue.json() if k["user_id"] == uid_a), None)
        assert rec is not None, "KYC record missing from admin queue"
        fid = rec["file_id"]

        # Unauthorized access must be rejected
        assert client.get(f"/files/{fid}/link").status_code == 401
        assert cust_b.get(f"/files/{fid}/link").status_code == 403
        assert client.get(f"/files/{fid}").status_code == 403

        # Authorized access (owner and kyc-permitted staff) succeeds
        owner_link = cust_a.get(f"/files/{fid}/link")
        assert owner_link.status_code == 200, owner_link.text
        staff_link = admin_client.get(f"/files/{fid}/link")
        assert staff_link.status_code == 200, staff_link.text

        dl_url = staff_link.json()["url"]
        if dl_url.startswith("/api/"):
            dl = httpx.get(f"{API_URL.removesuffix('/api')}{dl_url}", timeout=30.0)
            assert dl.status_code == 200, dl.text
            assert dl.content == png_bytes
    finally:
        cust_a.close()
        cust_b.close()


def test_submit_kyc_s3_metadata_and_private_key(monkeypatch):
    from routers import inspections

    png_bytes = b"\x89PNG\r\n\x1a\n" + b"\x00" * 24
    upload = UploadFile(
        file=io.BytesIO(png_bytes),
        filename="passport.png",
        headers=Headers({"content-type": "image/png"}),
    )
    user = {"id": "user-kyc-1", "email": "kyc1@example.com", "name": "KYC User"}

    fake_db = MagicMock()
    fake_db.files.insert_one = AsyncMock()
    fake_db.kyc.update_one = AsyncMock()
    fake_db.inspections.update_many = AsyncMock()

    monkeypatch.setattr(inspections, "db", fake_db)
    with patch.object(
        inspections,
        "put_object",
        return_value={"storage": "s3", "s3_key": "private/kyc/fid-123", "path": "/tmp/fid-123"},
    ) as mock_put:
        res = asyncio.run(
            inspections.submit_kyc(
                doc_type="Passport",
                doc_number="Z1234567",
                consent=True,
                file=upload,
                user=user,
            )
        )

    assert res["status"] == "submitted"
    assert mock_put.call_count == 1
    assert mock_put.call_args.args[1] == "kyc"
    assert mock_put.call_args.args[2] == png_bytes
    assert mock_put.call_args.args[3] == "image/png"

    inserted = fake_db.files.insert_one.call_args.args[0]
    assert inserted["kind"] == "kyc"
    assert inserted["public"] is False
    assert inserted["storage"] == "s3"
    assert inserted["s3_key"] == "private/kyc/fid-123"
    assert inserted["owner_id"] == "user-kyc-1"
    assert inserted["kyc_user_id"] == "user-kyc-1"
    assert inserted["filename"] == "passport.png"
    assert inserted["content_type"] == "image/png"
    assert inserted["created_at"] is not None


def test_submit_kyc_storage_failure_does_not_persist_db(monkeypatch):
    from fastapi import HTTPException
    from routers import inspections

    png_bytes = b"\x89PNG\r\n\x1a\n" + b"\x00" * 24
    upload = UploadFile(
        file=io.BytesIO(png_bytes),
        filename="pan.png",
        headers=Headers({"content-type": "image/png"}),
    )
    user = {"id": "user-kyc-2", "email": "kyc2@example.com", "name": "KYC Fail"}

    fake_db = MagicMock()
    fake_db.files.insert_one = AsyncMock()
    fake_db.kyc.update_one = AsyncMock()
    fake_db.inspections.update_many = AsyncMock()

    monkeypatch.setattr(inspections, "db", fake_db)
    with patch.object(inspections, "put_object", side_effect=RuntimeError("S3 outage")):
        with pytest.raises(HTTPException) as exc:
            asyncio.run(
                inspections.submit_kyc(
                    doc_type="PAN card",
                    doc_number="ABCDE1234F",
                    consent=True,
                    file=upload,
                    user=user,
                )
            )
    assert exc.value.status_code == 502
    assert fake_db.files.insert_one.call_count == 0
    assert fake_db.kyc.update_one.call_count == 0
