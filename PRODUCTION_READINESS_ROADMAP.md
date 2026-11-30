# BYDIQ — Production Readiness & Improvement Plan

**Status:** Proposal — Awaiting Approval (No source, DB, config, or deployment changes have been made)  
**Target:** Transform BYDIQ from a Stage-1 AI-generated MVP into a commercially usable, production-grade SaaS platform while preserving 100% of existing features, database collections, and API contracts.

---

## 1. Validation of Audit Findings & Cross-Module Dependency Analysis

Every P0 and P1 finding from the initial audit was re-verified directly against the codebase:

| Issue ID | Audit Finding | Validation Result | Cross-Module Impact & Regression Risks |
|---|---|---|---|
| **ISS-001** | Split inspection subsystems (`db.inspections` vs `db.enquiries`) | **Confirmed Bug** (`admin.py:44,416`; `AuctionLoan.tsx:61-65`; `inspections.py`) | `admin/stats` (`inspection_requests`) and `admin/reminders/run` read `db.enquiries` (`type="inspection"`), while customer UI & `Admin > Inspection Management` use `db.inspections`. Fixing this must **not** break `enquiries/track` for any historical `AIQ-INS-*` enquiries. |
| **ISS-002** | Refunds do not revoke user plan or subscription | **Confirmed Bug** (`admin.py:436-443`; `billing.py:69-74`) | `refund` updates only `db.payments.status`. `effective_plan()` in `lib/auth.py` reads `users.plan` + `users.plan_expires_at`, and `db.subscriptions` remains `active`. Must handle users who have multiple historical subscriptions safely. |
| **ISS-003** | Unhandled `ValueError` (500) in `GET /api/files/{fid}` | **Confirmed Bug** (`admin.py:173`) | `int(exp)` crashes on non-integer `exp` query params. Fixing to 403/400 has zero breaking impact on valid signed links from `/files/{fid}/link`. |
| **ISS-004** | `upload_file` trusts client `Content-Type` without magic-byte check | **Confirmed Security Risk** (`admin.py:139-161`) | Unlike `submit_kyc` (`inspections.py:145`), property uploads accept spoofed MIME headers. Adding magic-byte checks for images/PDFs (and safe header checks for video) must allow valid JPG/PNG/PDF/MP4 uploads used in `Admin > Properties`. |
| **ISS-005** | Unbounded `limit` on `GET /api/properties` | **Confirmed Risk** (`properties.py:52`) | `limit: int = 24` has no upper bound. Capping at `le=100` is compatible with `Explore.tsx` (`limit=60`), `Home.tsx` (`limit=6`), and `AuctionLoan.tsx` (`limit=100`). |
| **ISS-006** | `GET /api/billing/invoices/{pid}` excludes `director` & shows wrong `billed_to` | **Confirmed Bug** (`billing.py:114-119`) | Only `user["role"] == "admin"` can view other users' invoices (`director` gets 404), and `billed_to` uses `user["name"]` (the admin's name) instead of the customer's record. |
| **ISS-007** | Silent fallback to `mock` billing when Razorpay keys are unset | **Confirmed Risk** (`billing.py:19-20`) | **Dependency:** `backend/tests/test_tscheck_inspection_policy.py:23-27` relies on mock checkout in test environments! Fix must gate mock mode behind an explicit `ALLOW_MOCK_BILLING=true` env flag (set in dev/test, `false` in prod) rather than deleting mock mode. |
| **ISS-008** | Native `window.prompt()` / `window.confirm()` in customer & admin UI | **Confirmed UX Defect** (`Inspections.tsx:43,45,65`; `Admin.tsx:59,216,229,256`) | Clicking "Cancel" on `window.prompt` sends `null`/`""` and triggers `422` errors. Replacing with `<Dialog>` modals must preserve existing `data-testid` attributes on trigger buttons so E2E selectors remain intact. |
| **ISS-009** | Incomplete `BYDIQ` rebrand (`AuctionIQ`, `AIQ-*`, `auctioniq.in`, mixed copy) | **Confirmed Defect** (`server.py:35`; `leads.py:26`; `billing.py:67`; `admin.py:397,400`; `Content.tsx:82,91,97`; `Home.tsx:35,80`; `AuctionLoan.tsx:47`) | **Dependency:** Changing `COOKIE = "aiq_session"` (`lib/auth.py:15`) immediately would invalidate active sessions unless dual-read (`bydiq_session` + fallback `aiq_session`) is used. Changing `AIQ-` / `AIQ/` prefixes for *new* records is safe; existing DB records remain readable. |
| **ISS-010** | Missing pagination on `/explore` & single-image-only view on `/property/:id` | **Confirmed Functional/UX Gap** (`Explore.tsx:36`; `PropertyDetail.tsx:44-47`) | Backend `/properties` already supports `page` & `total`. Frontend just needs pagination controls synced to `URLSearchParams`, and `PropertyDetail` needs gallery navigation over `p.images[]`. |
| **ISS-011** | `PermMatrix` initial save sends `null`; `onBlur`-driven admin mutations | **Confirmed Bug / UX Risk** (`Admin.tsx:162,248,264-265`) | Clicking `perm-save` without toggling a checkbox sends `{ perms: null }` → `422`. `onBlur` on `allocate-${i.ref}` and plan price lacks confirmation & error recovery. |
| **ISS-012** | `archive_property` & `verify_source` fail silently on `piq_id`; `editor` `is_demo` out of sync | **Confirmed Bug** (`admin.py:121-135`; `staff.py:96-98`) | Both admin routes filter by `{"id": pid}` instead of `get_property(pid)` and ignore `matched_count`. `staff.py:decide` doesn't sync `is_demo` when approving `editor` edits. |
| **ISS-013** | Missing auth lifecycle & staff provisioning flows | **Confirmed Gap** (`routers/auth.py`; `routers/admin.py`; `Account.tsx`) | No password reset, email verification, password change, or Director staff-invite endpoint. |
| **ISS-014** | Empty `tests/e2e/` & narrow backend test coverage | **Confirmed QA Gap** (`tests/e2e/.gitkeep`; `backend/tests/test_tscheck_*.py`) | Only 4 backend smoke files exist; zero Playwright specs in `tests/e2e/`. |

---

## 2. Phased Improvement Roadmap

### Phase 1 — Critical Fixes (Security, Billing, Data Integrity)
*Goal: Eliminate 500 errors, security holes, billing/entitlement leaks, and silent data bugs without altering API shapes.*
- Fix `/api/files/{fid}` `ValueError` handling and add magic-byte validation to `upload_file`.
- Cap `GET /api/properties` `limit` (`<= 100`) and guard `JWT_SECRET` startup configuration.
- Gate mock billing behind `ALLOW_MOCK_BILLING=true` so production fails closed if Razorpay keys are missing.
- Fix `POST /api/admin/payments/{pid}/refund` to cancel the active subscription and recalculate/downgrade `users.plan` safely.
- Fix `GET /api/billing/invoices/{pid}` to allow `director` and return the billed customer's actual name/email.
- Fix `archive_property` and `verify_source` to resolve via `get_property(pid)` + 404, and sync `is_demo` on `editor` approval in `staff.py`.

### Phase 2 — Core Functionality & Workflow Completion
*Goal: Unify split subsystems, complete auth/staff lifecycles, and fix broken admin/customer workflows.*
- Unify inspections: update `admin/stats` and `admin/reminders/run` to use `db.inspections` + `today_iso()` (`Asia/Kolkata`), and clean up dead `inspection` tab code in `AuctionLoan.tsx`.
- Add password reset (token-based via `notify` email), change password in `Dashboard > Profile`, and email verification status.
- Add Director staff-creation/invite flow (`POST /api/admin/staff`) with temporary password / reset link and audit logging.
- Fix `Admin > PermMatrix` state initialization bug and replace `onBlur`-only mutations (slot allocation, plan pricing) with explicit Save/Allocate actions and coordinator field.
- Add `<Locked>` gate on `/dashboard/matches` for free users and show customer email/name in `Admin > Incidents`.

### Phase 3 — Professional UI/UX & Brand Polish
*Goal: Remove all AI-prototype shortcuts, enforce accessibility, complete the BYDIQ rebrand, and harden mobile responsiveness.*
- Replace every `window.prompt()` and `window.confirm()` in `Inspections.tsx` and `Admin.tsx` with accessible shadcn `<Dialog>` modals and inline validation.
- Fix `PropertyListCard` nested interactive HTML (`<button>` inside `<Link>`) and add property thumbnails + empty-image placeholders across `PropertyListCard`, `PropertyGridCard`, and `PropertyDetail`.
- Add `/explore` pagination controls and `PropertyDetail` multi-image gallery/lightbox.
- Add horizontal scroll wrappers (`overflow-x-auto`) to `Dashboard.tsx` payment history and `Content.tsx` HNI exit-scenarios tables; refactor `Admin.tsx` 15-tab bar into a grouped sidebar synced with URL (`/admin/:tab`).
- Complete `BYDIQ` rebrand across backend strings, prefixes (`BYD-`/`BYD/` for new records), dual-cookie support (`bydiq_session` + `aiq_session`), and bank-auction-only marketing copy.

### Phase 4 — Performance, Architecture & Observability
*Goal: Eliminate N+1 queries, `O(N²)` scans, and bundle bloat; add structured logging and error monitoring.*
- Batch DB lookups in `fan_out_new_property`, `add_auction_event`, `admin/customers`, and `/compare` (skipping `_report()` when `access_level < 2`).
- Pre-bucket `duplicate_candidates()` by `(city, category, bhk)` before Haversine distance checks.
- Retain `asyncio` background task references in `lib/notify.py` with structured exception logging.
- Fix `Favourites` `useMemo` invalidation and `Simulator.tsx` nested `setState` anti-patterns; remove unused `@fontsource/*` packages from `frontend/package.json`.
- Add structured request/error logging middleware (request ID, duration, status) and React ErrorBoundary.

### Phase 5 — Testing & Production Readiness
*Goal: Build comprehensive automated test suites and pre-launch verification.*
- Expand `backend/tests/` with unit + integration tests for billing/refunds, file security, auth/password-reset, inspections unification, and admin operations.
- Populate `tests/e2e/` with Playwright desktop & mobile (`PW_MOBILE=1`) specs covering all core customer and staff journeys.
- Run security checks (IDOR, RBAC matrix, entitlement redaction, upload spoofing, rate/limit bounds) and validate production `.env` checklist.

---

## 3. Protection of Existing Functionality & Safe Migration Rules

1. **Zero Feature Removal:** All 38 calculators, Auction Simulator, 3-tier matching (`exact`, `nearby` 5 km, `potential`), server-side `redact()` entitlements, KYC + 3-strike inspection policy, and 15-area Director RBAC matrix remain intact.
2. **Reversible, Additive DB Changes:** Existing MongoDB collections and document schemas are preserved. New fields (e.g., `email_verified`, `password_reset_token_hash`, `refunded_subscription_id`) are additive with safe defaults.
3. **API Backward Compatibility:** Existing endpoints keep their paths and response shapes. `admin/stats` keeps `inspection_requests` (sourced from `db.inspections` + legacy count if needed). Existing `AIQ-*` enquiry refs and `AIQ/*` invoices remain queryable.
4. **No Fake Functionality:** Mock billing and mocked WhatsApp remain clearly gated and labelled; no placeholder data is introduced.

---

## 4. Implementation Tracker

| Issue ID | Priority | Phase | Affected File / Module | Root Cause | Recommended Solution | Dependencies | Testing Requirements | Complexity | Acceptance Criteria |
|---|---|---|---|---|---|---|---|---|---|
| **ISS-003** | **P0** | 1 | `backend/routers/admin.py` (`get_file`) | `int(exp)` called without error handling on query param | Wrap `int(exp)` in `try/except ValueError`; return `403` invalid link | None | Backend integration test with `?exp=abc&sig=x` | Low | Non-numeric `exp` returns `403` (never `500`); valid signed links still serve files |
| **ISS-004** | **P0** | 1 | `backend/routers/admin.py` (`upload_file`) | Relies solely on client `file.content_type` header | Verify magic bytes for JPG/PNG/PDF (mirroring `inspections.py`) and container header for video | None | Backend test uploading `.exe` spoofed as `image/png` → `422` | Low | Spoofed uploads rejected with `422`; valid JPG/PNG/PDF/MP4 succeed |
| **ISS-005** | **P0** | 1 | `backend/routers/properties.py` (`list_properties`) | `limit: int = 24` has no FastAPI `Query` upper bound | Change to `limit: int = Query(24, ge=1, le=100)` and `page: int = Query(1, ge=1)` | None | Backend test `?limit=500` → `422`; `?limit=100` → `200` | Low | Requests with `limit > 100` or `page < 1` return `422`; `Explore`/`Home` unaffected |
| **ISS-007** | **P0** | 1 | `backend/routers/billing.py` (`MODE`) | Silently defaults to `"mock"` when Razorpay keys are absent | Default to `"disabled"` (HTTP `503` on checkout) unless `ALLOW_MOCK_BILLING=true` or Razorpay keys set | Update test `.env` to set `ALLOW_MOCK_BILLING=true` | Backend test with keys unset & `ALLOW_MOCK_BILLING=false` → `503`; with `true` → mock works | Low | Production without keys cannot grant free Premium; `test_tscheck_inspection_policy.py` passes |
| **ISS-002** | **P0** | 1 | `backend/routers/admin.py` (`refund`), `billing.py` | `refund` updates `db.payments` only; ignores `db.subscriptions` and `users.plan` | On refund, mark linked subscription `refunded`/`cancelled` (`auto_renew=False`) and downgrade `users.plan` to `"free"` (or prior active sub) | None | Backend test: buy Essential → refund → `/auth/me` shows `free`, `/properties/{id}` `access_level=0` | Medium | Refunded user immediately loses paid entitlements; audit log records downgrade |
| **ISS-006** | **P0** | 1 | `backend/routers/billing.py` (`invoice`) | Checks `user["role"] == "admin"` (omits `director`) and sets `billed_to` to `user["name"]` | Allow `user["role"] in ("admin", "director")` or `perm("commercial")`; load customer doc for `billed_to` | None | Backend test: Director fetches customer invoice → `200` with customer's name | Low | Both Admin & Director see customer's actual name on invoice; other customers still `403/404` |
| **ISS-012** | **P0** | 1 | `backend/routers/admin.py` (`archive_property`, `verify_source`), `staff.py` (`decide`) | Queries `{"id": pid}` instead of `get_property(pid)` with no 404 check; `decide` omits `is_demo` sync | Use `get_property(pid)` + `404` if missing; in `staff.py:decide`, set `is_demo = (new.get("verification", p["verification"]) == "demo")` | None | Backend test archiving by `piq_id` and non-existent ID → `404`; editor verification edit syncs `is_demo` | Low | Valid `id` or `piq_id` updates; invalid ID returns `404`; `is_demo` stays consistent |
| **ISS-001** | **P0** | 2 | `backend/routers/admin.py` (`stats`, `run_reminders`), `AuctionLoan.tsx` | `stats` & `reminders` query `db.enquiries` (`type="inspection"`) instead of `db.inspections`; uses UTC date | Query `db.inspections` for `inspection_requests` & tomorrow's reminders using `today_iso()`; remove dead `inspection` tab branch in `AuctionLoan.tsx` | `lib/dates.py` (`today_iso`) | Backend test: create `db.inspections` record → `stats.inspection_requests` increments; `reminders/run` notifies tomorrow's `scheduled` inspection | Medium | `Admin > Command Centre` & scheduled reminders accurately reflect Stage-1 `db.inspections` |
| **ISS-013a** | **P1** | 2 | `backend/routers/auth.py`, `Account.tsx`, `Dashboard.tsx` | No forgot/reset password, change password, or email verification | Add `/auth/forgot-password`, `/auth/reset-password`, `/me/password` endpoints using hashed time-limited tokens via `notify`; add UI forms | `lib/notify.py` | Backend + Playwright tests for reset token flow and invalid/expired token rejection | Medium | Users can reset forgotten passwords via email and change password in Profile |
| **ISS-013b** | **P1** | 2 | `backend/routers/admin.py`, `Admin.tsx` (`Staff`) | No endpoint/UI to create/invite staff; Directors can only promote existing customers | Add `POST /api/admin/staff` (Director-only, `perm("staff")`) creating staff user + audit log; add Invite Staff dialog in `Admin > Team` | ISS-013a (optional reset link) | Backend test: Director invites editor → `200`; non-Director → `403` | Medium | Director can onboard new staff directly from `Admin > Team & Permissions` |
| **ISS-011** | **P1** | 2 | `frontend/src/pages/Admin.tsx` (`PermMatrix`, `InspectionsAdmin`, `Commercial`) | `PermMatrix` `m` state starts `null`; slot allocation & plan price mutate on `onBlur` | Initialize `m` from `q.data.perms` (disable Save when unchanged); add explicit "Allocate" modal/button with coordinator field & "Save price" button | None | Playwright test: click `perm-save` immediately; allocate inspection slot with coordinator | Medium | Zero accidental `onBlur` mutations; `PermMatrix` saves cleanly on first load |
| **ISS-015** | **P1** | 2 | `frontend/src/pages/Dashboard.tsx` | Free users on `/dashboard/matches` see `"No matches yet"` instead of `<Locked>` | Render `<Locked plan="Essential" ... />` when `!hasPlan(user, "essential")` | None | Playwright test as `free@bydiq.com` on `/dashboard/matches` | Low | Free users see consistent upgrade prompt on both Requirements and Matches tabs |
| **ISS-008** | **P1** | 3 | `frontend/src/pages/Inspections.tsx`, `Admin.tsx` | Native `window.prompt()` / `window.confirm()` used for reasons & confirmations | Build reusable `<ReasonDialog>` / `<ConfirmDialog>` using shadcn `<Dialog>` with required-text validation | None | Playwright tests for inspection cancel/reschedule/appeal & admin reject/approval flows | Medium | Zero `window.prompt`/`window.confirm` calls remain in `frontend/src/` |
| **ISS-009** | **P1** | 3 | `server.py`, `auth.py`, `leads.py`, `billing.py`, `admin.py`, `Content.tsx`, `Home.tsx`, `AuctionLoan.tsx` | Leftover `AuctionIQ` / `AIQ-*` / `auctioniq.in` strings and "conventional" copy | Update brand strings to `BYDIQ` / `BYD-*` / `support@bydiq.com`; dual-read `bydiq_session` + `aiq_session` cookie; align copy to bank-auction-only | None | `rg -i "auctioniq"` clean on user-facing copy; existing `AIQ-*` tracking still works | Low | Consistent BYDIQ branding across all pages, emails, and new refs/invoices |
| **ISS-010** | **P1** | 3 | `frontend/src/pages/Explore.tsx`, `PropertyDetail.tsx`, `PropertyCard.tsx` | No pagination UI on `/explore`; only `images[0]` shown on `/property/:id`; missing empty-image fallback | Add pagination bar synced to `page` search param; add image gallery/thumbnails on `PropertyDetail`; add clean placeholder when `images` is empty | ISS-005 (`limit` cap) | Playwright test paging `/explore` and switching gallery images on `/property/:id` | Medium | Users can browse >60 listings and view all uploaded property photos |
| **ISS-016** | **P2** | 3 | `frontend/src/components/PropertyCard.tsx` | `PropertyListCard` nests `<button>` and clickable `<span>` inside `<Link>` | Convert outer wrapper to `<article>`, link only title/image, keep Fav/Compare/action buttons as valid siblings | None | Accessibility & keyboard-tab check (`yarn lint`, Playwright) | Low | Valid semantic HTML; keyboard/screen-reader navigation works without nested interactive tags |
| **ISS-017** | **P2** | 3 | `Dashboard.tsx`, `Content.tsx`, `Admin.tsx` | Missing `overflow-x-auto` on 2 tables; 15-tab wrap bar in `Admin.tsx`; `user_id.slice(0,8)` in Incidents | Add `overflow-x-auto` wrappers; group Admin nav into sidebar synced to `/admin/:tab`; display customer name/email in Incidents | None | Playwright mobile (`375px`) overflow check (`scrollWidth <= innerWidth`) | Medium | Zero horizontal page overflow on mobile; Admin navigation persists on refresh |
| **ISS-018** | **P2** | 4 | `lib/services.py`, `routers/properties.py`, `routers/admin.py`, `lib/notify.py` | N+1 DB queries, `O(N²)` duplicate scan, unnecessary `_report()` in `/compare`, unbound `create_task` | Batch user/locality queries; pre-bucket duplicates by `(city, category, bhk)`; skip `_report` for `lvl < 2`; track background tasks + add structured logging | None | Backend performance/unit tests for `/compare`, `fan_out_new_property`, `duplicate_candidates` | Medium | Significant reduction in DB round-trips per request; background email errors logged |
| **ISS-019** | **P3** | 4 | `frontend/package.json`, `Dashboard.tsx`, `Simulator.tsx`, `Admin.tsx` (`ContentAdmin`) | Unused `@fontsource/*` deps; `today = Date.now()` in `useMemo`; nested `setState` in `Simulator`; missing checklist editor | Prune unused font packages; fix `useMemo` & `Simulator` timer effect; add `checklist` & `read_min` inputs to `ContentAdmin` | None | `yarn typecheck`, `yarn lint`, `yarn build`, Playwright simulator & content tests | Low | Clean React StrictMode console, smaller bundle, full article checklist editing |
| **ISS-014** | **P1** | 5 | `backend/tests/`, `tests/e2e/` | `tests/e2e/` is empty; only 4 narrow backend test files exist | Write unit + API integration tests for all Phase 1–4 fixes; author full Playwright desktop + mobile E2E suite in `tests/e2e/` | Phases 1–4 | `pytest`, `npx playwright test`, `PW_MOBILE=1 npx playwright test`, `yarn typecheck && yarn lint` | High | 100% pass rate across backend pytest, Playwright desktop + mobile, and frontend static checks |

---

## 5. Production Quality Standards & Gate Criteria

Before any production deployment, the following exit criteria must be met:
1. **Static & Build Health:** `yarn typecheck`, `yarn lint`, and `yarn build` pass with zero errors.
2. **Backend Verification:** `pytest` passes all existing `test_tscheck_*` tests plus new Phase 1–4 unit and integration tests.
3. **End-to-End & Responsive Verification:** `tests/e2e/` Playwright suite passes on both desktop and mobile (`PW_MOBILE=1`), with zero console/page errors and zero horizontal overflow.
4. **Security & Config Checklist:** `JWT_SECRET` set to a strong random secret, `ALLOW_MOCK_BILLING=false`, live `RAZORPAY_KEY_ID`/`SECRET`, `EMERGENT_EMAIL_KEY`, `PUBLIC_APP_URL` (`https://...`), and `APP_TZ=Asia/Kolkata` verified.

---

## 6. Phase 1 Execution Log (Completed — Awaiting Verification & Phase 2 Approval)

### Completed Issues
- **ISS-003** (`backend/routers/admin.py` — `get_file`): Safe `int(exp)` parsing; malformed `exp` returns `403` instead of `500`, plus `Path.is_file()` check.
- **ISS-004** (`backend/routers/admin.py` — `_valid_file_signature`, `upload_file`): Enforced magic-byte signature validation for images (JPEG/PNG/WEBP/GIF), PDFs, and videos (MP4/MOV/WebM/AVI) and verified property existence via `get_property(pid)`.
- **ISS-005** (`backend/routers/properties.py` — `list_properties`): Added `Query(1, ge=1)` on `page` and `Query(24, ge=1, le=100)` on `limit`.
- **ISS-007** (`backend/routers/billing.py` — `MODE`, `checkout`, `verify`): Gated mock billing behind `ALLOW_MOCK_BILLING=true`; otherwise defaults to `"disabled"` (HTTP `503`) when Razorpay keys are unset.
- **ISS-002** (`backend/routers/admin.py` — `refund`): Refunding a payment now marks the linked active/cancelling subscription `"refunded"` (`auto_renew=False`) and recomputes `users.plan` / `plan_expires_at` (downgrading to `"free"` if no other active subscription remains).
- **ISS-006** (`backend/routers/billing.py` — `invoice`): Allowed `director` and `commercial`-permitted staff to view invoices, and resolved `billed_to.name` from the paying customer's `db.users` record.
- **ISS-012** (`backend/routers/admin.py` — `archive_property`, `verify_source`; `backend/routers/staff.py` — `decide`): Resolved properties via `get_property(pid)` with `404` on missing records, and synced `is_demo` on `verify_source` and `editor` approval updates.
- **Hardening** (`backend/lib/auth.py`): Replaced raw `os.environ["JWT_SECRET"]` `KeyError` with an explicit `RuntimeError` if `JWT_SECRET` is unset.

### Files Modified / Added
- `backend/lib/auth.py`
- `backend/routers/admin.py`
- `backend/routers/billing.py`
- `backend/routers/properties.py`
- `backend/routers/staff.py`
- `backend/tests/test_phase1_critical_fixes.py` (new regression suite)

### Database Migrations
- None required. All updates (`refunded_by`, `refunded_at`, `is_demo`) are additive on existing documents and backward-compatible with existing records.

### Tests Executed & Results
- **Local Python 3.11 Syntax Compilation (`py_compile`):** `PASS` on all 6 modified/added Python files (`PY_COMPILE_OK`).
- **Local Unit Test (`_valid_file_signature`):** `PASS` on 7 magic-byte cases (`SIGNATURE_UNIT_TESTS_OK`).
- **Emergent Pod Automated Verification Script:** Created `verify_phase1.sh` to execute all remaining runtime checks inside the Emergent pod.

### Unverified Items (Pending Emergent Pod Execution via `verify_phase1.sh`)
The following checks could **not** be executed on the local Mac (no Emergent runtime, `mongod`, Python `pytest`/`fastapi` packages, `backend/.env`, or `frontend/node_modules`) and remain **UNVERIFIED** until run in the Emergent pod:
1. Full backend `pytest` suite (`backend/tests/test_tscheck_*.py` + `backend/tests/test_phase1_critical_fixes.py`).
2. Live `GET /api/health` and `GET /api/billing/config` (`mode=mock` in test env).
3. Isolated `ISS-007` fail-closed billing check (`ALLOW_MOCK_BILLING=false` + unset Razorpay keys -> `MODE=disabled`, `503` on checkout).
4. Live integration verification of refund-to-plan downgrade (`ISS-002`), Director invoice access (`ISS-006`), `GET /api/files/{fid}` malformed `exp` (`ISS-003`), upload magic-byte rejection (`ISS-004`), `limit`/`page` bounds (`ISS-005`), and property archive/verify 404 + `is_demo` sync (`ISS-012`).
5. Frontend `yarn typecheck` and `yarn lint`.

### Remaining Risks & Deviations
- **Environment Requirement (`ALLOW_MOCK_BILLING`):** Dev/test environments running without Razorpay keys must set `ALLOW_MOCK_BILLING=true` in `backend/.env` for mock checkout and `test_tscheck_inspection_policy.py` / `test_refund_revokes_subscription_and_downgrades_customer` to run.
- **Phase 2 Scope Still Open:** `ISS-001` (inspection stats/reminders split between `db.enquiries` and `db.inspections`) remains scheduled for Phase 2.

---

**Next Step:** Awaiting your approval to begin **Phase 2 — Core Functionality & Workflow Completion**.
