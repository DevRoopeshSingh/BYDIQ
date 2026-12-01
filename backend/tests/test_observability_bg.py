"""AUD-013 regression tests: request observability middleware and tracked background asyncio tasks."""

import asyncio
import json
import logging
import uuid
from unittest.mock import MagicMock

import httpx


def test_request_observability_middleware_ids_logging_and_errors(caplog):
    import server

    @server.app.get("/_test_ok")
    async def _test_ok():
        return {"ok": True}

    @server.app.get("/_test_boom")
    async def _test_boom():
        raise RuntimeError("boom")

    async def _run():
        transport = httpx.ASGITransport(app=server.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as ac:
            with caplog.at_level(logging.INFO, logger="server"):
                # 1. Generates UUID when X-Request-ID missing
                r1 = await ac.get("/_test_ok")
                assert r1.status_code == 200
                rid1 = r1.headers["x-request-id"]
                uuid.UUID(rid1)  # valid UUID

                # 2. Echoes valid incoming X-Request-ID
                r2 = await ac.get("/_test_ok", headers={"X-Request-ID": "trace-abc_123.1"})
                assert r2.status_code == 200
                assert r2.headers["x-request-id"] == "trace-abc_123.1"

                # 3. Rejects malformed/oversized incoming X-Request-ID and sensitive headers aren't logged
                r3 = await ac.get(
                    "/_test_ok?token=secret-tok",
                    headers={
                        "X-Request-ID": "bad id! " + ("x" * 100),
                        "Authorization": "Bearer super-secret-jwt",
                        "Cookie": "bydiq_session=super-secret-cookie",
                    },
                )
                assert r3.status_code == 200
                rid3 = r3.headers["x-request-id"]
                assert rid3 != "bad id! " + ("x" * 100)
                uuid.UUID(rid3)

                # 4. Unhandled exception -> 500 with X-Request-ID and error log
                r4 = await ac.get("/_test_boom")
                assert r4.status_code == 500
                assert "x-request-id" in r4.headers

    asyncio.run(_run())

    joined = "\n".join(rec.getMessage() for rec in caplog.records)
    assert "super-secret-jwt" not in joined
    assert "super-secret-cookie" not in joined
    assert "secret-tok" not in joined
    assert '"event": "http_request"' in joined
    assert '"duration_ms":' in joined
    assert '"event": "http_error"' in joined


def test_task_tracker_completion_exception_cancellation_and_shutdown(caplog):
    from lib.bg import TaskTracker

    async def _run():
        tr = TaskTracker()

        # 1. Successful completion cleans up task reference
        async def ok_job():
            await asyncio.sleep(0.01)

        t_ok = tr.spawn(ok_job(), name="ok_job")
        assert tr.active_count == 1
        await t_ok
        await asyncio.sleep(0)
        assert tr.active_count == 0

        # 2. Failed task logs exception and cleans up reference
        async def fail_job():
            raise ValueError("email provider down")

        with caplog.at_level(logging.ERROR, logger="lib.bg"):
            t_fail = tr.spawn(fail_job(), name="fail_job")
            await asyncio.gather(t_fail, return_exceptions=True)
            await asyncio.sleep(0)
        assert tr.active_count == 0
        assert any("fail_job" in r.getMessage() and "email provider down" in r.getMessage() for r in caplog.records)

        # 3. Cancelled task cleans up reference without raising
        async def slow_job():
            await asyncio.sleep(10)

        t_cancel = tr.spawn(slow_job(), name="slow_job")
        assert tr.active_count == 1
        t_cancel.cancel()
        await asyncio.gather(t_cancel, return_exceptions=True)
        await asyncio.sleep(0)
        assert tr.active_count == 0

        # 4. Shutdown cancels all active tasks and clears tracker
        tr.spawn(slow_job(), name="shutdown_job")
        assert tr.active_count == 1
        await tr.shutdown()
        assert tr.active_count == 0

    asyncio.run(_run())
