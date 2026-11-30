import asyncio
from contextlib import asynccontextmanager, suppress
from fastapi import FastAPI, APIRouter
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
import os
import logging
from pathlib import Path


ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
from lib.db import client, db, ensure_indexes
from routers import admin, auth, billing, chat, community, content, crm, inspections, knowledge, leads, me, properties, staff, tasks


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.index_task = asyncio.create_task(ensure_indexes())  # background: a big index build must not block boot
    yield
    app.state.index_task.cancel()
    with suppress(asyncio.CancelledError):
        await app.state.index_task
    client.close()


app = FastAPI(lifespan=lifespan, title="BYDIQ API", version="1.0.0")
api_router = APIRouter(prefix="/api")
v1_router = APIRouter(prefix="/api/v1")


def _register_core(router: APIRouter):
    @router.get("/")
    async def root():
        return {"message": "BYDIQ API", "status": "ok", "version": "v1"}

    @router.get("/health")
    async def health():
        await db.command("ping")
        return {"status": "ok", "db": "up"}

    for r in (
        auth.router, properties.router, me.router, leads.router, billing.router,
        content.router, admin.router, admin.files_router, inspections.router,
        staff.router, crm.router, tasks.router, chat.router, community.router,
        knowledge.router,
    ):
        router.include_router(r)


_register_core(api_router)
_register_core(v1_router)
api_router.include_router(chat.ws_router)
v1_router.include_router(chat.ws_router)

# Mount both /api/v1 (canonical) and /api (backward-compatible)
app.include_router(v1_router)
app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)
