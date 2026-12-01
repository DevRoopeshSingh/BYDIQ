"""AUD-007 regression tests: customer-linked task creation and dedicated CRM tag management."""

import uuid


def test_crm_customer_linked_task_creation_and_validation(admin_client, customer_client):
    cust_list = admin_client.get("/crm/customers").json()["items"]
    cid = cust_list[0]["id"]

    # Unauthorized customer cannot create tasks -> 403
    assert customer_client.post("/tasks", json={"title": "Sneaky task", "customer_id": cid}).status_code == 403

    # Missing required title -> 422
    assert admin_client.post("/tasks", json={"customer_id": cid}).status_code == 422

    # Invalid assigned employee -> 404
    bad_emp = admin_client.post(
        "/tasks",
        json={"title": "Follow up", "customer_id": cid, "assigned_to": f"no-such-staff-{uuid.uuid4().hex[:6]}"},
    )
    assert bad_emp.status_code == 404, bad_emp.text

    # Valid customer-linked task creation -> 200 and appears in workspace
    title = f"AUD-007 Follow up {uuid.uuid4().hex[:6]}"
    created = admin_client.post(
        "/tasks",
        json={"title": title, "customer_id": cid, "priority": "high", "category": "crm_followup"},
    )
    assert created.status_code == 200, created.text
    assert created.json()["customer_id"] == cid

    ws = admin_client.get(f"/crm/customers/{cid}")
    assert ws.status_code == 200
    assert any(t["title"] == title for t in ws.json()["tasks"])


def test_crm_tags_update_dedup_and_preserve_notes(admin_client, customer_client):
    cust_list = admin_client.get("/crm/customers").json()["items"]
    cid = cust_list[0]["id"]

    # Unauthorized customer cannot update tags -> 403
    assert customer_client.patch(f"/crm/customers/{cid}/tags", json={"tags": ["HNI"]}).status_code == 403

    # Add a note first and verify tags update does not overwrite notes
    note_text = f"AUD-007 Note {uuid.uuid4().hex[:6]}"
    assert admin_client.post(f"/crm/customers/{cid}/notes", json={"note": note_text}).status_code == 200

    # Add tags with extra whitespace and case-insensitive duplicates
    upd = admin_client.patch(
        f"/crm/customers/{cid}/tags",
        json={"tags": ["  HNI   Buyer ", "hni buyer", "Mumbai", ""]},
    )
    assert upd.status_code == 200, upd.text
    assert upd.json()["tags"] == ["HNI Buyer", "Mumbai"]

    # Remove one tag
    upd2 = admin_client.patch(f"/crm/customers/{cid}/tags", json={"tags": ["Mumbai"]})
    assert upd2.status_code == 200, upd2.text
    assert upd2.json()["tags"] == ["Mumbai"]

    # Verify workspace reflects updated tags and preserves notes
    ws = admin_client.get(f"/crm/customers/{cid}").json()
    assert ws["customer"]["tags"] == ["Mumbai"]
    assert any(n["note"] == note_text for n in ws["notes"])

    # Verify audit log recorded update_tags
    logs = admin_client.get("/admin/audit").json()
    assert any(l["action"] == "update_tags" and l["entity_id"] == cid for l in logs)
