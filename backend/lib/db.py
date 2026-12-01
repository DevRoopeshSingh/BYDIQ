"""Shared Mongo handle — import `client`/`db` from here (server.py, routers, seed.py)."""

import logging
import os
from pathlib import Path

from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient
from pymongo import ASCENDING, DESCENDING, IndexModel

load_dotenv(Path(__file__).parent.parent / ".env")

mongo_url = os.environ["MONGO_URL"]
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ["DB_NAME"]]

logger = logging.getLogger(__name__)

# One entry per collection: every field a route filters, sorts, or dedupes on. Applied by ensure_indexes() at startup.
INDEXES: dict[str, list[IndexModel]] = {
    "users": [IndexModel([("id", ASCENDING)], name="id", unique=True), IndexModel([("email", ASCENDING)], name="email", unique=True)],
    "properties": [IndexModel([("id", ASCENDING)], name="id", unique=True), IndexModel([("piq_id", ASCENDING)], name="piq_id", unique=True),
                   IndexModel([("status", ASCENDING), ("city", ASCENDING), ("created_at", DESCENDING)], name="status_city_created"),
                   IndexModel([("lat", ASCENDING), ("lng", ASCENDING)], name="geo")],
    "auction_events": [IndexModel([("property_id", ASCENDING), ("auction_no", ASCENDING)], name="prop_no", unique=True)],
    "favourites": [IndexModel([("user_id", ASCENDING), ("property_id", ASCENDING)], name="user_prop", unique=True),
                   IndexModel([("property_id", ASCENDING)], name="prop")],
    "requirements": [IndexModel([("user_id", ASCENDING), ("created_at", DESCENDING)], name="user_created"),
                     IndexModel([("active", ASCENDING)], name="active")],
    "notifications": [IndexModel([("user_id", ASCENDING), ("created_at", DESCENDING)], name="user_created"),
                      IndexModel([("status", ASCENDING), ("channel", ASCENDING)], name="status_channel")],
    "comparables": [IndexModel([("city", ASCENDING), ("category", ASCENDING)], name="city_cat")],
    "enquiries": [IndexModel([("ref", ASCENDING)], name="ref", unique=True), IndexModel([("user_id", ASCENDING)], name="user")],
    "localities": [IndexModel([("city", ASCENDING), ("name", ASCENDING)], name="city_name", unique=True)],
    "articles": [IndexModel([("slug", ASCENDING)], name="slug", unique=True)],
    "audit_logs": [IndexModel([("created_at", DESCENDING)], name="created")],
    "property_views": [IndexModel([("at", DESCENDING)], name="at")],
    # Stage-2 OS collections (CRM, Tasks, Chat, Community, Knowledge, Webhooks)
    "tasks": [IndexModel([("id", ASCENDING)], name="id", unique=True),
              IndexModel([("assigned_to", ASCENDING), ("status", ASCENDING)], name="assignee_status"),
              IndexModel([("customer_id", ASCENDING)], name="customer"),
              IndexModel([("due_date", ASCENDING)], name="due")],
    "task_comments": [IndexModel([("task_id", ASCENDING), ("created_at", ASCENDING)], name="task_created")],
    "customer_notes": [IndexModel([("customer_id", ASCENDING), ("created_at", DESCENDING)], name="cust_created")],
    "customer_activities": [IndexModel([("customer_id", ASCENDING), ("created_at", DESCENDING)], name="cust_created")],
    "customer_assignments": [IndexModel([("customer_id", ASCENDING), ("created_at", DESCENDING)], name="cust_created")],
    "customer_handovers": [IndexModel([("customer_id", ASCENDING), ("created_at", DESCENDING)], name="cust_created")],
    "inspection_expenses": [IndexModel([("inspection_id", ASCENDING)], name="inspection")],
    "channels": [IndexModel([("id", ASCENDING)], name="id", unique=True),
                 IndexModel([("slug", ASCENDING)], name="slug", unique=True)],
    "messages": [IndexModel([("channel_id", ASCENDING), ("created_at", DESCENDING)], name="chan_created")],
    "community_posts": [IndexModel([("id", ASCENDING)], name="id", unique=True),
                        IndexModel([("category", ASCENDING), ("created_at", DESCENDING)], name="cat_created")],
    "community_comments": [IndexModel([("post_id", ASCENDING), ("created_at", ASCENDING)], name="post_created")],
    "knowledge_articles": [IndexModel([("slug", ASCENDING)], name="slug", unique=True),
                           IndexModel([("category", ASCENDING)], name="cat")],
    "webhook_events": [IndexModel([("event_id", ASCENDING)], name="event_id", unique=True)],
    "rate_limits": [
        IndexModel([("key", ASCENDING)], name="key", unique=True),
        IndexModel([("expires_at", ASCENDING)], name="expires_at_ttl", expireAfterSeconds=0),
    ],
}


async def ensure_indexes() -> None:
    for collection, models in INDEXES.items():
        for model in models:  # one at a time so a bad spec skips only itself
            try:
                await db[collection].create_indexes([model])
            except Exception as exc:  # never block boot on an index; the log line names what to fix
                logger.error("ensure_indexes(%s.%s): %s", collection, model.document["name"], exc)
