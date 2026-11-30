# AuctionIQ — Setup, Configuration & Delivery Notes

## Run / seed
- Services run under supervisor (backend :8001, frontend :3000, MongoDB local).
- Seed DEMO data + accounts: `cd /app/backend && python seed.py` (idempotent; drops and re-creates the reference collections).
- Typecheck frontend: `cd /app/frontend && yarn typecheck`. Backend tests: `cd /app/backend && pytest`.

## Environment variables (backend/.env)
| Variable | Purpose | Status |
|---|---|---|
| MONGO_URL, DB_NAME | Database | set |
| JWT_SECRET | Session cookie signing | set (rotate for production) |
| APP_TZ | Server "today" (Asia/Kolkata) | set |
| PUBLIC_APP_URL | Links in emails/WhatsApp | set to preview URL; change to production domain |
| EMERGENT_EMAIL_KEY, EMAIL_FROM_NAME | Email via Emergent-managed Resend | live |
| WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID | Meta WhatsApp Cloud API | **awaiting credentials** — WhatsApp is MOCKED (logged as `mocked`) |
| RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET | Membership payments | **awaiting credentials** — MOCK checkout until set |

## Data model (MongoDB collections)
users, properties (unique `piq_id`, lat/lng, `merged_into` for duplicates), auction_events (append-only, per-property `auction_no`), comparables (price_type: asking / registered / auction_reserve / auction_sale), localities (city/state/name/lat/lng — add cities without code changes), favourites, requirements, match_log, notifications (every channel attempt with status/error), consents, scenarios, saved_reports, enquiries (ref, status history), plans, orders, payments, subscriptions, sources, articles, content, files, property_views, audit_logs, counters. Indexes are declared in `backend/lib/db.py` and applied at startup.

## Roles
admin (everything), editor (properties, auctions, data, content, reports), support (customers, enquiries, communications, reports), customer.

## Awaiting external approval / not fully activated
1. WhatsApp Business API — needs a Meta Business account, phone number ID, access token and approved message templates.
2. Razorpay — needs live/test key ID and secret (checkout code is built, signature verification included).
3. Third-party listing data (99acres, Magicbricks, Housing.com, NoBroker, IGR registered transactions, official e-auction portals) — needs commercial data agreements. No scraping is built; the Admin › Data import accepts authorised JSON feeds.
4. Google Maps — OpenStreetMap is used; a Google Maps key can replace the tiles.
5. Google sign-in — not built yet (email/password only).
6. Scheduled reminders run from Admin › Communications › "Run scheduled reminders"; they can be moved onto a platform cron.
7. Database is MongoDB (template stack) rather than a relational DB; the schema is normalised by ID references.
All seeded properties, auction results and comparables are labelled **DEMO DATA**.
