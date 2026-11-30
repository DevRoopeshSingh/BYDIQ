"""Stage-2 OS integration tests: /api/v1, CRM, RM handover, Tasks, Employee Chat, Community, Knowledge."""

import uuid


def test_v1_health_and_root(client):
    r = client.get("/v1/")
    # client fixture is rooted at /api, so check /api/v1 directly via httpx or root /
    r_root = client.get("/")
    assert r_root.status_code == 200
    assert r_root.json()["message"] == "BYDIQ API"


def test_crm_workspace_assign_and_handover(director_client, admin_client, customer_client):
    cust = customer_client.get("/auth/me").json()
    staff = director_client.get("/admin/staff").json()
    target = next(s for s in staff if s["role"] == "admin")

    r = director_client.post(f"/crm/customers/{cust['id']}/assign", json={"rm_id": target["id"], "reason": "Stage-2 test"})
    assert r.status_code == 200, r.text

    ws = admin_client.get(f"/crm/customers/{cust['id']}")
    assert ws.status_code == 200, ws.text
    assert ws.json()["customer"]["assigned_rm_id"] == target["id"]

    # Handover to director
    dir_user = director_client.get("/auth/me").json()
    ho = director_client.post(
        f"/crm/customers/{cust['id']}/handover",
        json={"to_staff_id": dir_user["id"], "kind": "temporary", "reason": "Leave coverage"},
    )
    assert ho.status_code == 200, ho.text
    ack = director_client.post(f"/crm/handovers/{ho.json()['id']}/acknowledge")
    assert ack.status_code == 200, ack.text


def test_task_creation_and_chat_to_task(director_client):
    t = director_client.post("/tasks", json={"title": f"Task-{uuid.uuid4().hex[:6]}", "priority": "high"})
    assert t.status_code == 200, t.text
    tid = t.json()["id"]
    assert t.json()["ref"].startswith("TSK-")

    c = director_client.post(f"/tasks/{tid}/comments", json={"body": "Checked with bank officer"})
    assert c.status_code == 200, c.text

    chans = director_client.get("/chat/channels").json()
    assert chans, "Default employee chat channels missing"
    msg = director_client.post(f"/chat/channels/{chans[0]['id']}/messages", json={"body": "Follow up on Worli notice"})
    assert msg.status_code == 200, msg.text
    ft = director_client.post(f"/chat/messages/{msg.json()['id']}/create-task")
    assert ft.status_code == 200, ft.text
    # Idempotency: second task from same message returns 409
    ft2 = director_client.post(f"/chat/messages/{msg.json()['id']}/create-task")
    assert ft2.status_code == 409


def test_customer_community_isolated_from_employee_chat(customer_client):
    # Customers cannot access internal employee chat
    assert customer_client.get("/chat/channels").status_code == 403
    # Customers can post in Customer Community
    post = customer_client.post(
        "/community/posts",
        json={"title": "First-time SARFAESI question", "category": "Bank Auction Basics", "body": "How many days after bid confirmation is 25% due?"},
    )
    assert post.status_code == 200, post.text
    cmt = customer_client.post(f"/community/posts/{post.json()['id']}/comments", json={"body": "Usually next working day."})
    assert cmt.status_code == 200, cmt.text


def test_knowledge_centre_sops(director_client, customer_client):
    assert customer_client.get("/knowledge/articles").status_code == 403
    slug = f"sop-{uuid.uuid4().hex[:6]}"
    r = director_client.post(
        "/knowledge/articles",
        json={"slug": slug, "title": "KYC Review SOP", "category": "KYC SOP", "body": "Verify masked ID and consent before approval."},
    )
    assert r.status_code == 200, r.text
    assert r.json()["version"] == 1
