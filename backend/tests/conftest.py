"""Pre-scaffolded pytest fixtures for the FastAPI backend.

Tests hit the live uvicorn process managed by supervisor (not an in-process ASGI app), so
the app under test is the same one the frontend and Playwright see. Do NOT re-create this
file — add app-specific fixtures below the marker at the bottom.
"""

import os

import httpx
import pytest
import pytest_asyncio

BACKEND_URL = os.environ.get("BACKEND_URL", "http://localhost:8001")
API_URL = f"{BACKEND_URL}/api"


def api_url(path: str = "") -> str:
    """Absolute URL for an /api route: api_url("/status") -> http://localhost:8001/api/status."""
    return f"{API_URL}{path}"


@pytest.fixture(scope="session")
def backend_url() -> str:
    return BACKEND_URL


@pytest.fixture
def client():
    """Sync httpx client rooted at /api — the default for endpoint tests.

    Example:
        def test_status(client):
            assert client.get("/status").status_code == 200
    """
    with httpx.Client(base_url=API_URL, timeout=30.0) as c:
        yield c


@pytest_asyncio.fixture
async def aclient():
    """Async variant, for tests that also await motor/backend helpers directly."""
    async with httpx.AsyncClient(base_url=API_URL, timeout=30.0) as c:
        yield c


# --- app-specific fixtures below this line ---

CUSTOMER_EMAIL = "customer@bydiq.com"
CUSTOMER_PASSWORD = "Customer@123"
PREMIUM_EMAIL = "premium@bydiq.com"
PREMIUM_PASSWORD = "Premium@123"
FREE_EMAIL = "free@bydiq.com"
FREE_PASSWORD = "Free@1234"
ADMIN_EMAIL = "admin@bydiq.com"
ADMIN_PASSWORD = "Admin@123"
EDITOR_EMAIL = "editor@bydiq.com"
EDITOR_PASSWORD = "Editor@123"
DIRECTOR_EMAIL = "garvit@bydiq.com"
DIRECTOR_PASSWORD = "Director@123"
SUPPORT_EMAIL = "support@bydiq.com"
SUPPORT_PASSWORD = "Support@123"


def _logged_in_client(email: str, password: str):
    c = httpx.Client(base_url=API_URL, timeout=30.0)
    r = c.post("/auth/login", json={"email": email, "password": password})
    r.raise_for_status()
    yield c
    c.close()


@pytest.fixture
def customer_client():
    yield from _logged_in_client(CUSTOMER_EMAIL, CUSTOMER_PASSWORD)


@pytest.fixture
def admin_client():
    yield from _logged_in_client(ADMIN_EMAIL, ADMIN_PASSWORD)


@pytest.fixture
def support_client():
    yield from _logged_in_client(SUPPORT_EMAIL, SUPPORT_PASSWORD)


@pytest.fixture
def premium_client():
    yield from _logged_in_client(PREMIUM_EMAIL, PREMIUM_PASSWORD)


@pytest.fixture
def free_client():
    yield from _logged_in_client(FREE_EMAIL, FREE_PASSWORD)


@pytest.fixture
def editor_client():
    yield from _logged_in_client(EDITOR_EMAIL, EDITOR_PASSWORD)


@pytest.fixture
def director_client():
    yield from _logged_in_client(DIRECTOR_EMAIL, DIRECTOR_PASSWORD)
