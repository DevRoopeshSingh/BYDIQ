# BYDIQ — Bank-Auction Property Intelligence & Operating Platform

BYDIQ is a full-stack bank-auction property intelligence, buyer workflow, and internal operations platform built with **FastAPI + MongoDB (Motor)** and **React 19 + TypeScript + Vite + Tailwind CSS**.

---

## Architecture Overview

BYDIQ operates three interconnected frontend experiences backed by a single unified API (`/api/v1/*`, with `/api/*` preserved for backward compatibility):

1. **Public Website (`/`, `/explore`, `/property/:id`, `/how-it-works`, `/auction-loan`, `/tools`, `/learn`, `/community`, `/hni`, `/about`, `/pricing`):**
   - Strictly **bank-auction-only** inventory (Residential, Commercial, Industrial, Land & Plots).
   - Server-side entitlement redaction (`Free`, `Essential`, `Premium`), multi-image property galleries, 5 km nearby matching, 38 financial calculators, and an educational paper-bidding Auction Simulator.
2. **Customer Application (`/dashboard/*`, `/favourites`, `/compare`, `/invoice/:id`):**
   - Unified Favourites, Requirements & Matching, Price & Auction Alerts, Inspection Requests & KYC (staff-allocated slots + 3-strike policy), Enquiries, Saved Reports & Calculator Scenarios, Customer Community Forum, Membership & Billing, and Account Settings.
3. **Independent Employee Operating System (`/console/*`, `/admin` redirects to `/console`):**
   - Separate enterprise operations shell (`ConsoleLayout`) with Global CRM Search, Role Command Centre (`Director`, `Admin`, `Editor`, `Inspector`, `Support`), Full CRM & 11-tab Customer Profile Workspace, RM Portfolios & Handovers, Task Management (`TSK-*`), Property Operations & Approvals, Verification & Field Ops, Inspections & KYC Queue, Real-Time Employee Chat (WebSocket), Operational Comms Centre, Knowledge Centre SOPs, Team & Permission Matrix, and Audit Logs.

---

## Repository Structure

```text
auctioniq-platform-main/
  backend/
    server.py              # FastAPI entry point (/api/v1 & /api mounts)
    seed.py                # Idempotent DEMO data & role/plan seeding
    lib/                   # auth.py, db.py, engine.py, services.py, notify.py, storage.py, dates.py
    models/schemas.py      # Pydantic v2 request/response models
    routers/               # auth, properties, me, leads, billing, content, admin, inspections, staff, crm, tasks, chat, community, knowledge
    tests/                 # pytest integration & regression suites
  frontend/
    vercel.json            # Vercel SPA rewrite rules
    src/
      App.tsx              # Public, Customer, and Employee OS (/console/*) routes
      components/          # Layout, PropertyCard, MapView, bits (BYDIQ brand & dialogs)
      console/             # Independent Employee OS (ConsoleLayout, ConsoleCRM, ConsoleChat, ConsoleDashboard)
      pages/               # Public & Customer pages + Community + Admin operational modules
      lib/                 # api.ts (VITE_API_BASE_URL + /api/v1), hooks.ts, types.ts, format.ts, session.ts
      tools/defs.ts        # 38 financial & auction calculators
  tests/
    e2e/                   # Playwright desktop & mobile E2E specs
  verify_phase1.sh         # Automated Phase 1 verification script for Emergent pod
  PRODUCTION_READINESS_ROADMAP.md
  MASTER_ARCHITECTURE_AUDIT.md
  DELIVERY_HANDOVER.md
```

---

## Running Locally / In Pod

### Backend
```bash
cd backend
python seed.py
uvicorn server:app --host 0.0.0.0 --port 8001 --reload
```

### Frontend
```bash
cd frontend
yarn dev
```
By default, Vite proxies `/api/*` to `http://localhost:8001`. For separate-origin deployments (e.g., Vercel frontend + dedicated backend), set `VITE_API_BASE_URL=https://api.bydiq.com`.

---

## Environment Variables

### Backend (`backend/.env`)
| Variable | Purpose | Notes |
|---|---|---|
| `MONGO_URL`, `DB_NAME` | MongoDB connection & database name | Required |
| `JWT_SECRET` | Session JWT signing secret | Required (startup fails if unset) |
| `CORS_ORIGINS` | Allowed frontend origins | e.g. `https://bydiq.com,https://www.bydiq.com` |
| `PUBLIC_APP_URL` | Base URL used in email links | e.g. `https://bydiq.com` |
| `APP_TZ` | Server timezone for dates/reminders | `Asia/Kolkata` |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Live Razorpay checkout & webhook verification | Required in production |
| `ALLOW_MOCK_BILLING` | Enables demo checkout when Razorpay keys are unset | Set `true` in dev/test only; **must be `false` in production** |
| `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_ENDPOINT_URL` | Private S3-compatible object storage | Optional in dev (falls back to `backend/uploads/`) |
| `EMERGENT_EMAIL_KEY`, `EMAIL_FROM_NAME` | Transactional email delivery | `EMAIL_FROM_NAME=BYDIQ` |
| `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | Meta WhatsApp Cloud API | Mocked until configured |

### Frontend (`frontend/.env`)
| Variable | Purpose |
|---|---|
| `VITE_API_BASE_URL` | Backend origin for production Vercel builds (e.g. `https://api.bydiq.com`); omit in local dev |

---

## Testing & Verification

```bash
# Backend integration & regression tests (with MongoDB + uvicorn running)
cd backend && pytest

# Frontend typecheck, lint, and production build
cd frontend && yarn typecheck && yarn lint && npm run build

# Playwright E2E (desktop & mobile)
cd tests && npx playwright test
cd tests && PW_MOBILE=1 npx playwright test

# Automated Phase 1 check script (inside Emergent pod)
bash verify_phase1.sh
```

---

## Deployment Notes
- **Frontend (Vercel):** Set Root Directory to `frontend`, Build Command to `npm run build`, Output Directory to `dist`, and `VITE_API_BASE_URL` to your backend URL. SPA routing is configured in `frontend/vercel.json`.
- **Backend (Render / Railway / Fly.io / AWS):** Deploy FastAPI using the canonical single-worker entrypoint `python backend/start.py` (or `uvicorn server:app --host 0.0.0.0 --port $PORT --workers 1` with `WEB_CONCURRENCY=1`) and persistent WebSocket support (`/api/v1/ws/chat/{channel_id}`). Multi-worker mode is unsupported because the Employee Chat `_Hub` is process-local; `start.py` and `server.py` reject `WEB_CONCURRENCY > 1` / `UVICORN_WORKERS > 1` in `APP_ENV=production` (note: Uvicorn parent CLI `--workers N` is not reliably visible inside spawned child workers, so always use `start.py`). `ConsoleChat` reconnects with exponential backoff + jitter (up to 8 retries, resetting only after 10s of stable connection) and halts on `4401`/`4403`/`4404` closes.
