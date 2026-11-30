# BYDIQ — Living Spec (Stage 1: core platform)

Bank-auction-ONLY property intelligence + internal operations platform (Mumbai, Navi Mumbai, Thane). Rebranded from AuctionIQ; wordmark "BYD" blue (#1769AA) + "IQ" gold (#C5A059). Design language preserved: cream #FAF8F3, navy #0F2740, gold, Georgia headings.
External / comparable / rental / transaction data = MARKET INTELLIGENCE ONLY, never shown as BYDIQ inventory. Resale/rental demo listings deleted; `/properties` returns bank-auction records only.

## Stack
FastAPI + Mongo (motor). Routers: auth, properties, me, leads, billing, content, admin, inspections, staff (all on api_router /api). Libs: engine, services (matching, entitlements), notify (outbox), auth (roles/perms). React TS frontend, `lib/types.ts` mirrors `models/schemas.py`.

## Roles (backend-enforced, lib/auth.py)
- Director (2 accounts @bydiq.com): full access + edits the role-permission matrix (`/api/staff/role-perms`).
- Admin, Editor, Inspection & Verification (`inspector`), Support (configurable permission profile).
- `/api/admin/my-areas` drives which admin tabs show; every admin endpoint re-checks the area server-side (403 otherwise).
- Editor create/edit of a property → `approvals` record, property hidden publicly until Director/Admin approves.

## Membership entitlements (server-side field stripping, lib/services.py)
- Free / anonymous: photos, bank, reserve price, generic title (type · locality). No building name, exact location/coordinates, areas, specs, dues, documents, history, market. Restricted filters ignored. Map view locked.
- Essential: all factual fields, documents (signed links), acquisition estimate, unlimited inspection requests.
- Premium: + auction history, market intelligence report, investment metrics.
- `access_level` (0/1/2) returned on property payloads; UI shows `plan-lock` panels.

## Inspections & KYC (`/api/inspections`, `/dashboard/inspections`, admin tabs Inspections + KYC)
Customer requests (notes + policy acknowledgement) → staff approves KYC → staff allocates slot + coordinator → customer may request reschedule/cancel → staff marks completed / no_show / late_cancel. Late cancel (<3h) or no-show = incident: 1st Warning 1, 2nd Warning 2, 3rd+ ₹500 fee recorded **pending staff approval** (never auto-charged) + new requests paused (restriction). Customer can appeal; full status history preserved. KYC documents private, masked id shown.

## Other flows (carried from AuctionIQ)
Explore filters, property detail with auction history (events never overwritten), 5 km fixed nearby matching (exact / nearby / potential), favourites (price-drop alerts ONLY for favourited), requirements alerts separate, 38 calculators, auction bidding simulator `/simulator` (practice only), compare, enquiries with refs, content/Learn, admin console (15 areas), audit logs.

## Integrations status
- Razorpay: DEMO/MOCK checkout (no keys yet). Not live.
- Email: Emergent Resend via outbox; seeded demo accounts are skipped.
- WhatsApp: MOCKED (awaiting Meta/Twilio credentials).
- SmartDoor, market data feeds: interfaces only, awaiting agreements — not live.

## Seed (DEMO DATA, labelled)
14 bank-auction properties, 24 auction events, 98 comparables (sources suffixed "(DEMO)"), 20 articles. Accounts in memory/test_credentials.md.

## Stage 1 checklist
Done: rebrand, auction-only inventory, roles+matrix, entitlement stripping, inspections/KYC/incident policy, approvals queue, verification desk, simulator, Director accounts.
Pending (later stages): community, internal staff chat, tasks/workflow engine, RM systems, full reporting suite, live Razorpay/WhatsApp/SmartDoor, private object storage for KYC files.
