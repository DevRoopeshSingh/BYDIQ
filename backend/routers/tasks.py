"""Task Management module with idempotent automated task creation."""

import uuid
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from lib.auth import STAFF, audit, current_user, perm
from lib.dates import today_iso
from lib.db import db
from lib.engine import now_utc
from lib.services import P

router = APIRouter(prefix="/tasks", tags=["tasks"])

TaskStatus = Literal["open", "in_progress", "waiting", "pending_review", "completed", "cancelled", "overdue"]
TaskPriority = Literal["low", "medium", "high", "urgent"]


class TaskIn(BaseModel):
    title: str = Field(min_length=2)
    description: str | None = None
    category: str = "general"
    priority: TaskPriority = "medium"
    customer_id: str | None = None
    property_id: str | None = None
    inspection_id: str | None = None
    assigned_to: str | None = None
    due_date: str | None = None
    requires_approval: bool = False


class TaskUpdate(BaseModel):
    status: TaskStatus | None = None
    priority: TaskPriority | None = None
    assigned_to: str | None = None
    due_date: str | None = None
    approval_status: Literal["pending", "approved", "rejected"] | None = None


class CommentIn(BaseModel):
    body: str = Field(min_length=1)


async def create_auto_task(
    *,
    title: str,
    category: str,
    priority: str = "medium",
    idempotency_key: str,
    customer_id: str | None = None,
    property_id: str | None = None,
    inspection_id: str | None = None,
    assigned_to: str | None = None,
    created_by: str = "system",
    due_date: str | None = None,
) -> dict | None:
    """Create a task idempotently so automated workflows never create duplicates."""
    existing = await db.tasks.find_one({"idempotency_key": idempotency_key}, P)
    if existing:
        return None
    n = await db.counters.find_one_and_update({"id": "tsk"}, {"$inc": {"seq": 1}}, upsert=True, return_document=True)
    doc = {
        "id": str(uuid.uuid4()),
        "ref": f"TSK-{1000 + n['seq']}",
        "idempotency_key": idempotency_key,
        "title": title,
        "description": None,
        "category": category,
        "priority": priority,
        "customer_id": customer_id,
        "property_id": property_id,
        "inspection_id": inspection_id,
        "assigned_to": assigned_to,
        "created_by": created_by,
        "due_date": due_date,
        "status": "open",
        "approval_status": None,
        "history": [{"status": "open", "by": created_by, "at": now_utc().isoformat()}],
        "created_at": now_utc(),
        "updated_at": now_utc(),
    }
    await db.tasks.insert_one(dict(doc))
    doc.pop("_id", None)
    return doc


@router.get("")
async def list_tasks(
    view: Literal["my", "team", "unassigned", "overdue", "due_today", "upcoming", "completed", "approval_queue"] = "team",
    status: str | None = None,
    priority: str | None = None,
    user: dict = Depends(perm("tasks")),
):
    today = today_iso()
    q: dict = {}
    if view == "my":
        q["assigned_to"] = user["id"]
    elif view == "unassigned":
        q["assigned_to"] = None
        q["status"] = {"$nin": ["completed", "cancelled"]}
    elif view == "overdue":
        q["due_date"] = {"$lt": today, "$ne": None}
        q["status"] = {"$nin": ["completed", "cancelled"]}
    elif view == "due_today":
        q["due_date"] = today
        q["status"] = {"$nin": ["completed", "cancelled"]}
    elif view == "upcoming":
        q["due_date"] = {"$gt": today}
        q["status"] = {"$nin": ["completed", "cancelled"]}
    elif view == "completed":
        q["status"] = "completed"
    elif view == "approval_queue":
        q["status"] = "pending_review"
    if status:
        q["status"] = status
    if priority:
        q["priority"] = priority
    return await db.tasks.find(q, P).sort("created_at", -1).to_list(500)


@router.post("")
async def create_task(body: TaskIn, user: dict = Depends(perm("tasks"))):
    if body.assigned_to:
        assignee = await db.users.find_one({"id": body.assigned_to, "role": {"$in": list(STAFF)}, "active": {"$ne": False}}, P)
        if not assignee:
            raise HTTPException(404, "Assigned staff member not found")
    if body.customer_id:
        cust = await db.users.find_one({"id": body.customer_id}, P)
        if not cust:
            raise HTTPException(404, "Customer not found")
    n = await db.counters.find_one_and_update({"id": "tsk"}, {"$inc": {"seq": 1}}, upsert=True, return_document=True)
    doc = {
        **body.model_dump(),
        "id": str(uuid.uuid4()),
        "ref": f"TSK-{1000 + n['seq']}",
        "created_by": user["email"],
        "status": "open",
        "approval_status": "pending" if body.requires_approval else None,
        "history": [{"status": "open", "by": user["email"], "at": now_utc().isoformat()}],
        "created_at": now_utc(),
        "updated_at": now_utc(),
    }
    await db.tasks.insert_one(dict(doc))
    doc.pop("_id", None)
    await audit(user, "create", "task", doc["id"], {"ref": doc["ref"], "title": body.title})
    return doc


@router.patch("/{tid}")
async def update_task(tid: str, body: TaskUpdate, user: dict = Depends(perm("tasks"))):
    t = await db.tasks.find_one({"id": tid}, P)
    if not t:
        raise HTTPException(404, "Task not found")
    upd = {k: v for k, v in body.model_dump().items() if v is not None}
    upd["updated_at"] = now_utc()
    await db.tasks.update_one(
        {"id": tid},
        {
            "$set": upd,
            "$push": {"history": {"status": upd.get("status", t["status"]), "by": user["email"], "at": now_utc().isoformat()}},
        },
    )
    await audit(user, "update", "task", tid, {k: v for k, v in upd.items() if k != "updated_at"})
    return await db.tasks.find_one({"id": tid}, P)


@router.get("/{tid}/comments")
async def task_comments(tid: str, user: dict = Depends(perm("tasks"))):
    return await db.task_comments.find({"task_id": tid}, P).sort("created_at", 1).to_list(200)


@router.post("/{tid}/comments")
async def add_comment(tid: str, body: CommentIn, user: dict = Depends(perm("tasks"))):
    t = await db.tasks.find_one({"id": tid}, P)
    if not t:
        raise HTTPException(404, "Task not found")
    doc = {
        "id": str(uuid.uuid4()),
        "task_id": tid,
        "author_id": user["id"],
        "author_email": user["email"],
        "author_name": user["name"],
        "body": body.body,
        "created_at": now_utc(),
    }
    await db.task_comments.insert_one(dict(doc))
    doc.pop("_id", None)
    return doc
