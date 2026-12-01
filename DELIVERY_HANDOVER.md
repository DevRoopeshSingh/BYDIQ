# BYDIQ Platform — Developer & Deployment Handover

## 1. Three-Application Architecture
1. **Public Website (`/`, `/explore`, `/property/:id`, `/how-it-works`, `/auction-loan`, `/tools`, `/learn`, `/community`, `/hni`, `/about`, `/pricing`):** Uses `Layout.tsx`, strict bank-auction-only inventory, BYDIQ Navy (`#0F2740`) + Gold (`#C5A059`) wordmark.
2. **Customer Application (`/dashboard/*`, `/favourites`, `/compare`, `/invoice/:id`):** Authenticated member workspace with Overview, Requirements, Matches, Favourites, Alerts, Inspections & KYC, Enquiries, Reports, Scenarios, Community, Preferences, Membership, Support, and Profile.
3. **Independent Employee Operating System (`/console/*`, `/admin` redirects to `/console`):** Separate enterprise shell (`ConsoleLayout.tsx`) with Global CRM Search, Role Command Centre, CRM & 11-tab Customer Workspace, RM Portfolios & Handovers, Task Management, Property Operations, Auctions, Approvals, Verification & Field Ops, Inspections & KYC, Real-Time Employee Chat (WebSocket) + Comms Centre, Knowledge Centre, Team & Permissions, and Audit Logs.

## 2. Deployment Configuration
- **Frontend (Vercel):**
  - Root directory: `frontend`
  - Build command: `npm run build` (`tsc -b && vite build`)
  - Output directory: `dist`
  - SPA routing: `frontend/vercel.json`
  - Env var: `VITE_API_BASE_URL=https://api.bydiq.com`
- **Backend (Render / Railway / Fly.io / AWS) + MongoDB Atlas:**
  - Canonical single-worker FastAPI entrypoint: `python backend/start.py` (or `uvicorn server:app --host 0.0.0.0 --port $PORT --workers 1`, `WEB_CONCURRENCY=1`)
  - API mounted on `/api/v1/*` (canonical) and `/api/*` (backward-compatible)
  - WebSocket endpoint: `/api/v1/ws/chat/{channel_id}` (in-memory `_Hub`; `start.py` & `server.py` enforce 1 worker where visible; `ConsoleChat` reconnects with exponential backoff + jitter up to 8 retries after >=10s stability check)

## 3. Production Environment Variable Checklist
| Variable | Required | Purpose |
|---|---|---|
| `MONGO_URL`, `DB_NAME` | Yes | MongoDB Atlas connection string & DB name |
| `JWT_SECRET` | Yes | Strong random secret for session JWTs |
| `CORS_ORIGINS` | Yes | `https://bydiq.com,https://www.bydiq.com` |
| `PUBLIC_APP_URL` | Yes | `https://bydiq.com` (links in emails) |
| `APP_TZ` | Yes | `Asia/Kolkata` |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Yes (Prod) | Live Razorpay payments & webhook verification |
| `ALLOW_MOCK_BILLING` | `false` in Prod | `true` in dev/test only |
| `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Yes (Prod) | Private S3 object storage (`S3_ENDPOINT_URL` optional for R2/MinIO) |
| `EMERGENT_EMAIL_KEY`, `EMAIL_FROM_NAME` | Yes | Transactional email delivery |
| `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | Optional | Official Meta WhatsApp Cloud API |

## 4. Verification Status
- **Verified Locally:** `python3.11 -m py_compile` passed across all backend modules and tests.
- **Requires Live Runtime (`mongod` + `node_modules` + `.env`):** `pytest`, `yarn typecheck`, `yarn lint`, `npm run build`, and Playwright E2E (`npx playwright test`).
