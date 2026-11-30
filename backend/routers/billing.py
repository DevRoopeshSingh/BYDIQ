"""Membership billing. Razorpay Orders API when RAZORPAY_KEY_ID/SECRET are set; otherwise a clearly-labelled MOCK checkout."""

import hashlib
import hmac
import os
import uuid
from datetime import timedelta

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request

from lib.auth import areas_for, current_user
from lib.db import db
from lib.engine import now_utc
from lib.services import P
from models.schemas import CheckoutIn, VerifyIn

router = APIRouter(prefix="/billing", tags=["billing"])
KEY_ID, KEY_SECRET = os.environ.get("RAZORPAY_KEY_ID"), os.environ.get("RAZORPAY_KEY_SECRET")
ALLOW_MOCK = os.environ.get("ALLOW_MOCK_BILLING", "").strip().lower() in ("1", "true", "yes")
MODE = "razorpay" if KEY_ID and KEY_SECRET else ("mock" if ALLOW_MOCK else "disabled")


@router.get("/plans")
async def plans():
    return await db.plans.find({}, P).sort("price", 1).to_list(10)


@router.get("/config")
async def config():
    return {"mode": MODE, "key_id": KEY_ID if MODE == "razorpay" else None}


@router.get("/me")
async def my_billing(user: dict = Depends(current_user)):
    sub = await db.subscriptions.find_one({"user_id": user["id"]}, P, sort=[("created_at", -1)])
    pays = await db.payments.find({"user_id": user["id"]}, P).sort("created_at", -1).to_list(200)
    return {"plan": user.get("plan", "free"), "subscription": sub, "payments": pays, "mode": MODE}


@router.post("/checkout")
async def checkout(body: CheckoutIn, user: dict = Depends(current_user)):
    if MODE == "disabled":
        raise HTTPException(503, "Online payments are not configured yet. Please contact support.")
    plan = await db.plans.find_one({"code": body.plan}, P)
    if not plan:
        raise HTTPException(404, "Plan not found")
    amount = plan["price"] * 100
    if MODE == "razorpay":
        async with httpx.AsyncClient(timeout=30, auth=(KEY_ID, KEY_SECRET)) as c:
            r = await c.post("https://api.razorpay.com/v1/orders", json={"amount": amount, "currency": "INR",
                                                                        "receipt": f"aiq_{uuid.uuid4().hex[:20]}"})
        if r.status_code >= 400:
            raise HTTPException(502, "Payment gateway error. Please try again.")
        order_id = r.json()["id"]
    else:
        order_id = f"mock_order_{uuid.uuid4().hex[:14]}"
    await db.orders.insert_one({"id": order_id, "user_id": user["id"], "plan": body.plan, "amount": plan["price"],
                                "status": "created", "mode": MODE, "created_at": now_utc()})
    return {"order_id": order_id, "amount": amount, "currency": "INR", "mode": MODE, "key_id": KEY_ID if MODE == "razorpay" else None,
            "plan": plan}


async def _activate(user: dict, order: dict, payment_id: str) -> dict:
    now = now_utc()
    n = await db.counters.find_one_and_update({"id": "inv"}, {"$inc": {"seq": 1}}, upsert=True, return_document=True)
    pay = {"id": str(uuid.uuid4()), "user_id": user["id"], "user_email": user["email"], "plan": order["plan"],
           "amount": order["amount"], "gst_included": round(order["amount"] * 18 / 118, 2), "status": "paid",
           "mode": order["mode"], "order_id": order["id"], "payment_id": payment_id,
           "invoice_no": f"BYD/{now.year}/{10000 + n['seq']}", "created_at": now}
    await db.payments.insert_one(dict(pay))
    await db.subscriptions.update_many({"user_id": user["id"], "status": {"$in": ["active", "cancelling"]}},
                                       {"$set": {"status": "replaced"}})
    sub = {"id": str(uuid.uuid4()), "user_id": user["id"], "user_email": user["email"], "plan": order["plan"], "status": "active",
           "auto_renew": True, "current_period_start": now, "current_period_end": now + timedelta(days=30), "created_at": now}
    await db.subscriptions.insert_one(dict(sub))
    await db.users.update_one({"id": user["id"]}, {"$set": {"plan": order["plan"], "plan_expires_at": sub["current_period_end"]}})
    await db.orders.update_one({"id": order["id"]}, {"$set": {"status": "paid"}})
    pay.pop("_id", None)
    return pay


@router.post("/verify")
async def verify(body: VerifyIn, user: dict = Depends(current_user)):
    order = await db.orders.find_one({"id": body.order_id, "user_id": user["id"]}, P)
    if not order or order["status"] != "created":
        raise HTTPException(404, "Order not found or already processed")
    if order["mode"] == "razorpay":
        expected = hmac.new(KEY_SECRET.encode(), f"{body.order_id}|{body.razorpay_payment_id}".encode(), hashlib.sha256).hexdigest()
        if not body.razorpay_signature or not hmac.compare_digest(expected, body.razorpay_signature):
            raise HTTPException(400, "Payment signature verification failed")
        pid = body.razorpay_payment_id
    else:
        if MODE != "mock":
            raise HTTPException(503, "Mock billing is disabled")
        pid = f"mock_pay_{uuid.uuid4().hex[:12]}"
    return await _activate(user, order, pid)


@router.post("/cancel")
async def cancel(user: dict = Depends(current_user)):
    res = await db.subscriptions.update_one({"user_id": user["id"], "status": "active"},
                                            {"$set": {"status": "cancelling", "auto_renew": False, "cancelled_at": now_utc()}})
    if not res.matched_count:
        raise HTTPException(404, "No active subscription")
    return {"ok": True}


@router.post("/resume")
async def resume(user: dict = Depends(current_user)):
    res = await db.subscriptions.update_one({"user_id": user["id"], "status": "cancelling"},
                                            {"$set": {"status": "active", "auto_renew": True}})
    if not res.matched_count:
        raise HTTPException(404, "No subscription pending cancellation")
    return {"ok": True}


@router.get("/invoices/{pid}")
async def invoice(pid: str, user: dict = Depends(current_user)):
    is_commercial_staff = user["role"] == "director" or (
        user["role"] != "customer" and "commercial" in await areas_for(user)
    )
    q = {"id": pid} if is_commercial_staff else {"id": pid, "user_id": user["id"]}
    p = await db.payments.find_one(q, P)
    if not p:
        raise HTTPException(404, "Invoice not found")
    owner = user if p["user_id"] == user["id"] else await db.users.find_one({"id": p["user_id"]}, P)
    return {**p, "billed_to": {"name": (owner or {}).get("name") or p["user_email"], "email": p["user_email"]}}


@router.post("/webhook")
async def razorpay_webhook(request: Request):
    """Idempotent Razorpay webhook handler (payment.captured, payment.failed, refund.processed)."""
    wh_secret = os.environ.get("RAZORPAY_WEBHOOK_SECRET", "").strip()
    if not wh_secret:
        raise HTTPException(503, "Webhook secret not configured")
    raw = await request.body()
    sig = request.headers.get("x-razorpay-signature", "")
    expected = hmac.new(wh_secret.encode(), raw, hashlib.sha256).hexdigest()
    if not sig or not hmac.compare_digest(expected, sig):
        raise HTTPException(400, "Invalid webhook signature")
    payload = await request.json()
    ev_id = request.headers.get("x-razorpay-event-id") or f"{payload.get('event')}:{payload.get('created_at')}"
    from pymongo.errors import DuplicateKeyError
    try:
        await db.webhook_events.insert_one({"event_id": ev_id, "event": payload.get("event"), "at": now_utc()})
    except DuplicateKeyError:
        return {"ok": True, "duplicate": True}
    ev = payload.get("event")
    if ev == "payment.captured":
        ent = (((payload.get("payload") or {}).get("payment") or {}).get("entity") or {})
        oid, pid = ent.get("order_id"), ent.get("id")
        if oid and pid:
            order = await db.orders.find_one({"id": oid, "status": "created"}, P)
            if order:
                user = await db.users.find_one({"id": order["user_id"]}, P)
                if user:
                    await _activate(user, order, pid)
    elif ev == "payment.failed":
        ent = (((payload.get("payload") or {}).get("payment") or {}).get("entity") or {})
        if ent.get("order_id"):
            await db.orders.update_one({"id": ent["order_id"], "status": "created"}, {"$set": {"status": "failed", "updated_at": now_utc()}})
    elif ev == "refund.processed":
        ent = (((payload.get("payload") or {}).get("refund") or {}).get("entity") or {})
        pid = ent.get("payment_id")
        if pid:
            pay = await db.payments.find_one({"payment_id": pid, "status": "paid"}, P)
            if pay:
                await db.payments.update_one({"id": pay["id"]}, {"$set": {"status": "refunded", "refunded_at": now_utc(), "refund_reason": "Gateway webhook"}})
                await db.subscriptions.update_many({"user_id": pay["user_id"], "plan": pay["plan"], "status": {"$in": ["active", "cancelling"]}}, {"$set": {"status": "refunded", "auto_renew": False}})
                await db.users.update_one({"id": pay["user_id"]}, {"$set": {"plan": "free", "plan_expires_at": None}})
    return {"ok": True}
