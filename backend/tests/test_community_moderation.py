"""AUD-008 regression tests: community moderation queue, hide/lock/publish, RBAC, and audit logs."""

import uuid


def test_community_moderation_queue_actions_and_audit(admin_client, customer_client, client):
    title = f"AUD-008 Moderation Test {uuid.uuid4().hex[:6]}"
    body = "Original post body that must remain preserved after moderation."
    created = customer_client.post(
        "/community/posts",
        json={"title": title, "category": "General Questions", "body": body},
    )
    assert created.status_code == 200, created.text
    pid = created.json()["id"]

    # Report the post
    assert customer_client.post(f"/community/posts/{pid}/report").status_code == 200

    # Unauthorized customer cannot view moderation queue or moderate posts -> 403
    assert customer_client.get("/community/moderation/posts").status_code == 403
    assert customer_client.patch(f"/community/posts/{pid}/moderate", json={"status": "hidden", "reason": "nope"}).status_code == 403

    # Staff can retrieve reported posts with pagination & search
    queue = admin_client.get("/community/moderation/posts", params={"status": "reported", "q": title, "page": 1, "limit": 10})
    assert queue.status_code == 200, queue.text
    assert queue.json()["total"] >= 1
    row = next((p for p in queue.json()["items"] if p["id"] == pid), None)
    assert row is not None and row["reports"] >= 1

    # Invalid moderation status -> 422
    assert admin_client.patch(f"/community/posts/{pid}/moderate", json={"status": "deleted"}).status_code == 422

    # Hide post -> hidden from public /community/posts, visible in moderation hidden filter
    hide = admin_client.patch(f"/community/posts/{pid}/moderate", json={"status": "hidden", "reason": "Spam"})
    assert hide.status_code == 200, hide.text
    assert client.get(f"/community/posts/{pid}").status_code == 404
    hidden_q = admin_client.get("/community/moderation/posts", params={"status": "hidden", "q": title}).json()
    assert any(p["id"] == pid and p["body"] == body and p["reports"] >= 1 for p in hidden_q["items"])

    # Lock post -> visible in locked filter, replies rejected
    lock = admin_client.patch(f"/community/posts/{pid}/moderate", json={"status": "locked", "reason": "Off-topic"})
    assert lock.status_code == 200, lock.text
    assert customer_client.post(f"/community/posts/{pid}/comments", json={"body": "Locked reply"}).status_code == 404

    # Publish/unhide post -> restored publicly, content and reports preserved
    pub = admin_client.patch(f"/community/posts/{pid}/moderate", json={"status": "published", "reason": "Cleared"})
    assert pub.status_code == 200, pub.text
    restored = client.get(f"/community/posts/{pid}")
    assert restored.status_code == 200, restored.text
    assert restored.json()["body"] == body
    assert restored.json()["reports"] >= 1
    assert len(restored.json()["moderation_history"]) == 3

    # Verify audit logs recorded moderation actions
    logs = admin_client.get("/admin/audit").json()
    assert any(l["action"] == "moderate" and l["entity"] == "community_post" and l["entity_id"] == pid for l in logs)
