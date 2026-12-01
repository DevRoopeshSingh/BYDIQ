"""AUD-015 regression tests: single-worker safeguard, start.py, _Hub cleanup, and chat_ws exception handling."""

import asyncio
import logging
import sys
from unittest.mock import AsyncMock, MagicMock

import pytest


def test_single_worker_safeguard_blocks_multiworker_in_production(monkeypatch):
    import server

    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("WEB_CONCURRENCY", "4")
    with pytest.raises(RuntimeError):
        server._validate_single_worker()

    monkeypatch.setenv("WEB_CONCURRENCY", "1")
    monkeypatch.setattr(sys, "argv", ["uvicorn", "server:app", "--workers", "4"])
    with pytest.raises(RuntimeError):
        server._validate_single_worker()

    monkeypatch.setattr(sys, "argv", ["uvicorn", "server:app", "--workers", "1"])
    server._validate_single_worker()


def test_start_py_rejects_multiworker_env_and_cli(monkeypatch):
    import start

    monkeypatch.setenv("WEB_CONCURRENCY", "2")
    with pytest.raises(SystemExit):
        start.main()

    monkeypatch.delenv("WEB_CONCURRENCY", raising=False)
    monkeypatch.setattr(sys, "argv", ["start.py", "--workers", "4"])
    with pytest.raises(SystemExit):
        start.main()


def test_hub_multi_client_broadcast_dead_cleanup_and_close_all():
    from routers.chat import _Hub

    async def _run():
        hub = _Hub()
        ws1 = MagicMock(accept=AsyncMock(), send_json=AsyncMock(), close=AsyncMock())
        ws2 = MagicMock(accept=AsyncMock(), send_json=AsyncMock(), close=AsyncMock())
        ws_dead = MagicMock(accept=AsyncMock(), send_json=AsyncMock(side_effect=RuntimeError("broken pipe")), close=AsyncMock())

        await hub.join("ch1", ws1)
        await hub.join("ch1", ws2)
        await hub.join("ch1", ws_dead)
        assert len(hub.rooms["ch1"]) == 3

        await hub.broadcast("ch1", {"body": "hello"})
        ws1.send_json.assert_awaited_once_with({"body": "hello"})
        ws2.send_json.assert_awaited_once_with({"body": "hello"})
        assert ws_dead not in hub.rooms["ch1"]
        assert len(hub.rooms["ch1"]) == 2

        await hub.close_all(code=1001)
        ws1.close.assert_awaited_once_with(code=1001)
        ws2.close.assert_awaited_once_with(code=1001)
        assert len(hub.rooms) == 0

    asyncio.run(_run())


def test_chat_ws_disconnect_and_unexpected_exception_cleanup(monkeypatch, caplog):
    from fastapi import WebSocketDisconnect
    from routers import chat

    fake_db = MagicMock()
    fake_db.channels.find_one = AsyncMock(return_value={"id": "ch-open", "member_ids": []})
    monkeypatch.setattr(chat, "db", fake_db)
    monkeypatch.setattr(chat, "authenticate_user_token", AsyncMock(return_value={"id": "u1", "role": "admin"}))
    monkeypatch.setattr(chat, "areas_for", AsyncMock(return_value=["chat"]))

    # 1. Normal WebSocketDisconnect cleans up room without error log
    ws_ok = MagicMock(
        cookies={chat.COOKIE: "tok"},
        accept=AsyncMock(),
        receive_text=AsyncMock(side_effect=WebSocketDisconnect(code=1000)),
    )
    asyncio.run(chat.chat_ws(ws_ok, "ch-open"))
    assert ws_ok not in chat.hub.rooms.get("ch-open", set())

    # 2. Unexpected RuntimeError logs safely, cleans up via finally, and does not swallow exception
    ws_err = MagicMock(
        cookies={chat.COOKIE: "tok"},
        accept=AsyncMock(),
        receive_text=AsyncMock(side_effect=RuntimeError("unexpected socket failure")),
    )
    with caplog.at_level(logging.ERROR, logger="routers.chat"):
        with pytest.raises(RuntimeError, match="unexpected socket failure"):
            asyncio.run(chat.chat_ws(ws_err, "ch-open"))
    assert ws_err not in chat.hub.rooms.get("ch-open", set())
    assert any("unexpected socket failure" in r.getMessage() for r in caplog.records)
