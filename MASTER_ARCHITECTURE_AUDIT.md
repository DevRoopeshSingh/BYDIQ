# BYDIQ — Part 1: Source-Code Audit & Restructuring Architecture

## 1. Existing Working Features (Preserved)
- **Authentication & RBAC (`backend/lib/auth.py`, `backend/routers/auth.py`):** Cookie-JWT sessions (`pbkdf2_sha256`), 5 staff roles (`director`, `admin`, `editor`, `inspector`, `support`), and Director-configurable permission matrix (`db.settings.role_permissions`).
- **Bank-Auction Inventory & Entitlement Redaction (`backend/routers/properties.py`, `backend/lib/services.py`):** Server-side `redact(p, level)` stripping restricted fields for anonymous/free users (`access_level=0`), unlocking factual specs & documents for Essential (`access_level=1`), and unlocking auction history & market intelligence for Premium (`access_level=2`).
- **Domain Engine (`backend/lib/engine.py`):** 3-tier requirement matching (`exact`, `nearby` fixed 5 km radius, `potential`), carpet-equivalent normalization (`1.20` built-up, `1.35` super built-up), Maharashtra acquisition estimate, and investment metrics.
- **Append-Only Auction History (`add_auction_event`):** Chronological auction notices with reduction vs. previous and first reserve, alerting only favourited users.
- **Inspections, KYC & 3-Strike Policy (`backend/routers/inspections.py`):** Staff-allocated slots, KYC upload & approval, Warning 1 / Warning 2 / ₹500 pending-approval fee + restriction + appeals.
- **38 Calculators & Auction Simulator (`frontend/src/tools/defs.ts`, `Simulator.tsx`):** Interactive financial calculators with scenario saving/CSV export and educational paper-bidding simulator.

## 2. Partially Implemented Features
- **Employee Operating System:** `Admin.tsx` is a single 15-tab page inside the public layout rather than an independent employee OS (`/console/*`).
- **CRM & Customer Management:** `admin/customers` and `enquiries` lack RM assignment, customer handovers, notes, tags, tasks, follow-ups, activity timelines, and global CRM search.
- **Communications:** Notification outbox + email/mocked WhatsApp exist, but there is no real-time internal employee chat (channels, DMs, threads, WebSockets).
- **Community & Knowledge Base:** Only static `community-guidelines` content exists (no forum); only customer `Learn` articles exist (no internal employee Knowledge Centre SOPs).
- **Storage & Billing:** Local disk uploads (`backend/uploads/`) only; Razorpay checkout exists without webhook verification.

## 3. Missing Features
- **3-App Separation:** Independent Employee OS (`/console/*`) with role-specific dashboards (Director, Admin, Editor, Inspector, RM), Customer Community Forum (`/community`), and Knowledge Centre (`/console/knowledge`).
- **Task Management:** Full task lifecycle with automated idempotent triggers (new property review, verification, inspection coordination, RM assignment, overdue escalation).
- **Field Operations:** Task-based check-in/check-out, visit timestamps, evidence upload, and expense records.
- **API Versioning & Deployment Config:** `/api/v1/` versioned prefix (with `/api/` backward-compatible alias), Vercel SPA routing (`frontend/vercel.json`), and `VITE_API_BASE_URL` support.

## 4. Incorrect Business Logic & Inconsistencies
- **Wordmark & Palette:** `Logo` in `bits.tsx` and `email_html` in `notify.py` use bright blue `#1769AA` / `#5FA8E0` for `BYD` instead of Navy `#0F2740` (with light backing on dark backgrounds).
- **Conventional/Rental Leftovers:** `RequirementIn.listing_pref` (`"conventional"`, `"rent"`), `match_property`, `Home.tsx`, and `Content.tsx` still reference conventional/rental listings.
- **Split Inspection Subsystems:** `admin/stats` & `admin/reminders/run` query `db.enquiries` (`type="inspection"`) instead of `db.inspections`.
- **Frontend UX Gaps:** `window.prompt()`/`confirm()` in `Inspections.tsx` & `Admin.tsx`, nested `<button>` inside `<Link>` in `PropertyListCard`, missing `/explore` pagination, single-image `PropertyDetail`, and mobile table overflows.

## 5. Required Database Changes (Additive & Backward-Compatible)
New collections & indexes added in `backend/lib/db.py`:
- `tasks`, `task_comments`, `customer_notes`, `customer_activities`, `customer_assignments`, `customer_handovers`, `inspection_expenses`, `channels`, `messages`, `community_posts`, `community_comments`, `knowledge_articles`, `webhook_events`.
- Existing collections (`users`, `properties`, `inspections`, `kyc`, `payments`, `subscriptions`, `enquiries`, `articles`, etc.) are **preserved** with additive fields only.
