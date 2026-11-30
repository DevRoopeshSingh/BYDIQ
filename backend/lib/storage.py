"""Private & public object storage abstraction (S3-compatible via boto3, with local disk fallback for dev)."""

import logging
import os
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)

UPLOADS_DIR = Path(__file__).parent.parent / "uploads"
UPLOADS_DIR.mkdir(exist_ok=True)

S3_BUCKET = os.environ.get("S3_BUCKET", "").strip()
S3_REGION = os.environ.get("S3_REGION", "ap-south-1").strip()
S3_ENDPOINT = os.environ.get("S3_ENDPOINT_URL", "").strip() or None
S3_KEY = os.environ.get("S3_ACCESS_KEY_ID", "").strip()
S3_SECRET = os.environ.get("S3_SECRET_ACCESS_KEY", "").strip()


def s3_enabled() -> bool:
    return bool(S3_BUCKET and S3_KEY and S3_SECRET)


def _s3_client():
    import boto3
    from botocore.config import Config

    return boto3.client(
        "s3",
        region_name=S3_REGION,
        endpoint_url=S3_ENDPOINT,
        aws_access_key_id=S3_KEY,
        aws_secret_access_key=S3_SECRET,
        config=Config(signature_version="s3v4"),
    )


def put_object(fid: str, kind: str, data: bytes, content_type: str) -> dict[str, Any]:
    """Store object in S3 (when configured) or local private uploads directory."""
    key = f"{'public' if kind == 'photo' else 'private'}/{kind}/{fid}"
    if s3_enabled():
        client = _s3_client()
        client.put_object(
            Bucket=S3_BUCKET,
            Key=key,
            Body=data,
            ContentType=content_type,
            ServerSideEncryption="AES256",
        )
        return {"storage": "s3", "s3_key": key, "path": str(UPLOADS_DIR / fid)}
    path = UPLOADS_DIR / fid
    path.write_bytes(data)
    return {"storage": "local", "s3_key": None, "path": str(path)}


def signed_download_url(file_doc: dict[str, Any], expires_in: int = 600, local_signer=None) -> str:
    """Return an expiring signed URL (S3 presigned URL or signed API route)."""
    if file_doc.get("storage") == "s3" and file_doc.get("s3_key") and s3_enabled():
        client = _s3_client()
        return client.generate_presigned_url(
            "get_object",
            Params={"Bucket": S3_BUCKET, "Key": file_doc["s3_key"]},
            ExpiresIn=expires_in,
        )
    import time

    exp = int(time.time()) + expires_in
    sig = local_signer(file_doc["id"], exp)
    return f"/api/v1/files/{file_doc['id']}?exp={exp}&sig={sig}"


def delete_object(file_doc: dict[str, Any]) -> None:
    if file_doc.get("storage") == "s3" and file_doc.get("s3_key") and s3_enabled():
        try:
            _s3_client().delete_object(Bucket=S3_BUCKET, Key=file_doc["s3_key"])
        except Exception as exc:
            logger.warning("S3 delete failed for %s: %s", file_doc.get("id"), exc)
    p = file_doc.get("path")
    if p and Path(p).is_file():
        Path(p).unlink(missing_ok=True)
