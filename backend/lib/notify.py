"""Notification engine: in-app + email (Emergent-managed Resend) + WhatsApp (Meta Cloud API, MOCKED until credentials).

Every attempt is recorded in db.notifications with channel, status and error so admins can audit delivery.
"""

import asyncio
import ipaddress
import logging
import os
import re
import uuid
from html import escape
from html.parser import HTMLParser
from urllib.parse import urlparse

import httpx
from pymongo.errors import DuplicateKeyError

from lib.bg import spawn
from lib.db import db
from lib.engine import inr, now_utc

logger = logging.getLogger(__name__)
EMAIL_BASE_URL = "https://integrations.emergentagent.com"
EMAIL_KEY = os.environ.get("EMERGENT_EMAIL_KEY")
EMAIL_FROM_NAME = os.environ.get("EMAIL_FROM_NAME", "BYDIQ")
APP_URL = os.environ.get("PUBLIC_APP_URL", "").rstrip("/")
WA_TOKEN = os.environ.get("WHATSAPP_ACCESS_TOKEN")
WA_PHONE_ID = os.environ.get("WHATSAPP_PHONE_NUMBER_ID")

# ---------- email guardrail gate (from Emergent playbook; do not weaken) ----------
_SHORTENERS = ("bit.ly", "tinyurl.com", "t.co", "is.gd", "cutt.ly", "goo.gl", "rebrand.ly")
_CRED_ASK = ("reply with your password", "reply with the code", "send your password", "cvv",
             "send us your password", "enter your password below", "confirm your card number",
             "your full card number", "seed phrase", "recovery phrase", "verify your card",
             "social security number", "confirm your bank details")
_HOSTISH = re.compile(r"\b(?:https?://)?((?:[a-z0-9-]+\.)+[a-z]{2,})", re.I)


def _host_ok(host: str) -> bool:
    if not host or "xn--" in host:
        return False
    try:
        ipaddress.ip_address(host)
        return False
    except ValueError:
        pass
    return not any(host == s or host.endswith("." + s) for s in _SHORTENERS)


def _same_site(shown: str, real: str) -> bool:
    return shown == real or real.endswith("." + shown) or shown.endswith("." + real)


class _EmailScan(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tags, self.urls, self.anchors = set(), [], []
        self._href, self._text = None, []

    def handle_starttag(self, tag, attrs):
        self.tags.add(tag.lower())
        self.urls += [v for k, v in attrs if k.lower() in ("href", "src") and v]
        if tag.lower() == "a":
            self._href = dict((k.lower(), v) for k, v in attrs).get("href")
            self._text = []

    def handle_data(self, data):
        if self._href is not None:
            self._text.append(data)

    def handle_endtag(self, tag):
        if tag.lower() == "a" and self._href is not None:
            self.anchors.append((self._href, "".join(self._text)))
            self._href, self._text = None, []


def _assert_safe_email(subject: str, html: str) -> None:
    scan = _EmailScan()
    scan.feed(html)
    if scan.tags & {"form", "input", "textarea", "select"}:
        raise ValueError("No forms or input fields in email (G2)")
    body = f"{subject}\n{html}".lower()
    for p in _CRED_ASK:
        if p in body:
            raise ValueError(f"Email asks the recipient for credentials: {p!r} (G2)")
    for url in scan.urls:
        low = url.strip().lower()
        if low.startswith(("mailto:", "tel:", "cid:", "#")):
            continue
        if not low.startswith("https://"):
            raise ValueError(f"Email links/assets must be absolute https: {url!r} (G3)")
        host = urlparse(low).hostname or ""
        if not _host_ok(host) or urlparse(low).username is not None:
            raise ValueError(f"Shortened, numeric-host or credential-bearing URL: {url!r} (G3)")
    for href, text in scan.anchors:
        real = urlparse(href.strip().lower()).hostname or ""
        if not real:
            continue
        for m in _HOSTISH.finditer(text):
            if not _same_site(m.group(1).lower(), real):
                raise ValueError(f"Anchor text {m.group(1)!r} ≠ real link host {real!r} (G3)")


def email_html(name: str, subject: str, lines: list[str], link: str | None, cta_label: str = "View details on BYDIQ") -> str:
    paras = "".join(f'<p style="margin:0 0 10px;font-size:15px;color:#1F1F1F;line-height:1.55">{escape(x)}</p>' for x in lines)
    cta = (f'<p style="margin:18px 0"><a href="{escape(link)}" style="background:#C5A059;color:#ffffff;text-decoration:none;'
           f'font-weight:bold;padding:11px 20px;border-radius:6px;font-size:14px">{escape(cta_label)}</a></p>') if link else ""
    return (f'<table role="presentation" width="100%" style="background:#FAF8F3;padding:24px 0"><tr><td align="center">'
            f'<table role="presentation" width="560" style="background:#ffffff;border:1px solid #E8E4DA;border-radius:12px">'
            f'<tr><td style="background:#FAF8F3;padding:18px 24px;border-bottom:2px solid #C5A059;border-radius:12px 12px 0 0;font-family:Georgia,serif;font-size:22px;'
            f'font-weight:bold;color:#0F2740">BYD<span style="color:#C5A059">IQ</span></td></tr>'
            f'<tr><td style="padding:24px;font-family:Arial,sans-serif"><h2 style="font-family:Georgia,serif;color:#0F2740;margin:0 0 14px;'
            f'font-size:20px">{escape(subject)}</h2><p style="margin:0 0 10px;font-size:15px">Dear {escape(name)},</p>{paras}{cta}'
            f'<p style="font-size:12px;color:#8A94A0;margin-top:22px">Sent by {escape(EMAIL_FROM_NAME)} because of your notification '
            f'preferences. Indicative information only — please verify with the official bank notice. We never ask for your password '
            f'or card details by email.</p></td></tr></table></td></tr></table>')


async def _send_email(doc: dict, to: str, html: str) -> None:
    status, error, provider_id = "sent", None, None
    try:
        if to.endswith(".demo"):
            status, error = "skipped", "Demo address (.demo) — not delivered"
        elif not EMAIL_KEY:
            status, error = "failed", "EMERGENT_EMAIL_KEY not configured"
        else:
            _assert_safe_email(doc["subject"], html)
            async with httpx.AsyncClient(timeout=30) as c:
                r = await c.post(f"{EMAIL_BASE_URL}/api/v1/email/send", headers={"X-Email-Key": EMAIL_KEY},
                                 json={"to": [to], "subject": doc["subject"], "html": html, "from_name": EMAIL_FROM_NAME})
            if r.status_code >= 400:
                status, error = "failed", f"{r.status_code}: {r.text[:200]}"
            else:
                provider_id = r.json().get("id")
    except Exception as e:  # recorded, never raised into the request
        status, error = "failed", str(e)[:300]
    await db.notifications.update_one({"id": doc["id"]}, {"$set": {"status": status, "error": error, "provider_id": provider_id,
                                                                     "attempted_at": now_utc()}, "$inc": {"attempts": 1}})


async def _send_whatsapp(doc: dict, phone: str | None) -> None:
    status, error = "sent", None
    if not (WA_TOKEN and WA_PHONE_ID):
        status, error = "mocked", "WhatsApp Business API not configured (WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID)"
    elif not phone:
        status, error = "failed", "No mobile number on profile"
    else:
        try:
            async with httpx.AsyncClient(timeout=30) as c:
                r = await c.post(f"https://graph.facebook.com/v20.0/{WA_PHONE_ID}/messages",
                                 headers={"Authorization": f"Bearer {WA_TOKEN}"},
                                 json={"messaging_product": "whatsapp", "to": phone, "type": "text", "text": {"body": doc["body"]}})
            if r.status_code >= 400:
                status, error = "failed", f"{r.status_code}: {r.text[:200]}"
        except Exception as e:
            status, error = "failed", str(e)[:300]
    await db.notifications.update_one({"id": doc["id"]}, {"$set": {"status": status, "error": error, "attempted_at": now_utc()},
                                                          "$inc": {"attempts": 1}})


def property_link(p: dict) -> str:
    return f"{APP_URL}/property/{p['id']}"


async def notify(user: dict, ntype: str, subject: str, lines: list[str], prop: dict | None = None, key: str | None = None,
                 link: str | None = None, cta_label: str = "View details on BYDIQ") -> int:
    if key:  # idempotency: the same event never notifies the same user twice
        try:
            await db.notify_keys.insert_one({"_id": key, "at": now_utc()})
        except DuplicateKeyError:
            return 0
    prefs = user.get("prefs") or {}
    if (prefs.get("types") or {}).get(ntype) is False:
        return 0
    link = link or (property_link(prop) if prop else None)
    body = "\n".join([subject.upper(), "", *lines] + ([f"View details: {link}"] if link else []))
    base = {"user_id": user["id"], "user_email": user["email"], "type": ntype, "subject": subject, "body": body,
            "property_id": prop["id"] if prop else None, "created_at": now_utc(), "read": False, "attempts": 0}
    channels = prefs.get("channels", "both")
    instant = prefs.get("frequency", "instant") == "instant"
    docs = [{**base, "id": str(uuid.uuid4()), "channel": "in_app", "status": "delivered"}]
    email_doc = wa_doc = None
    if channels in ("email", "both"):
        st = ("queued" if instant else "scheduled_digest") if prefs.get("email_consent", True) else "skipped_no_consent"
        if user.get("demo_account"):
            st = "skipped_demo_account"
        email_doc = {**base, "id": str(uuid.uuid4()), "channel": "email", "status": st}
        docs.append(email_doc)
    if channels in ("whatsapp", "both"):
        st = ("queued" if instant else "scheduled_digest") if prefs.get("whatsapp_consent") else "skipped_no_consent"
        wa_doc = {**base, "id": str(uuid.uuid4()), "channel": "whatsapp", "status": st}
        docs.append(wa_doc)
    await db.notifications.insert_many([dict(d) for d in docs])
    if email_doc and email_doc["status"] == "queued":
        spawn(_send_email(email_doc, user["email"], email_html(user.get("name") or "Customer", subject, lines, link, cta_label)), name="notify_email")
    if wa_doc and wa_doc["status"] == "queued":
        spawn(_send_whatsapp(wa_doc, user.get("phone")), name="notify_whatsapp")
    return len(docs)


async def retry(doc: dict) -> None:
    user = await db.users.find_one({"id": doc["user_id"]}, {"_id": 0})
    if not user:
        return
    if doc["channel"] == "email":
        await _send_email(doc, user["email"], email_html(user.get("name") or "Customer", doc["subject"], doc["body"].split("\n")[2:], None))
    elif doc["channel"] == "whatsapp":
        await _send_whatsapp(doc, user.get("phone"))


def price_drop_lines(p: dict, prev: float, new: float, revised_date: str | None) -> list[str]:
    red = prev - new
    lines = ["The reserve price of a property in your Favourites has been reduced.", "",
             f"Property: {p['title']} ({p['piq_id']})", f"Location: {p['locality']}, {p['city']}",
             f"Previous reserve price: {inr(prev)}", f"New reserve price: {inr(new)}",
             f"Price reduction: {inr(red)}", f"Reduction percentage: {red / prev * 100:.2f}%"]
    if revised_date:
        lines.append(f"Revised auction date: {revised_date}")
    lines.append("View updated auction details.")
    return lines
