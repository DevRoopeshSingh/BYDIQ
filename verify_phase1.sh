#!/usr/bin/env bash
# Phase 1 Automated Verification Script for BYDIQ (Emergent Pod Runtime)
# Usage: bash verify_phase1.sh

set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_URL="${BACKEND_URL:-http://127.0.0.1:8001}"
FAIL=0

pass() { echo "[PASS] $1"; }
fail() { echo "[FAIL] $1"; FAIL=1; }

echo "=== BYDIQ Phase 1 Verification ==="
echo "Workspace: $ROOT"
echo "Backend URL: $BACKEND_URL"
echo ""

# 1. Environment & health check
if [ -f "$ROOT/backend/.env" ]; then
  pass "backend/.env exists"
else
  fail "backend/.env missing"
fi

if curl -sf "$BACKEND_URL/api/health" | grep -q '"status":"ok"'; then
  pass "GET /api/health -> status=ok"
else
  fail "GET /api/health failed (is backend running on $BACKEND_URL?)"
fi

# 2. Production fail-closed billing check (isolated subprocess, does not modify .env)
echo ""
echo "--- Checking ISS-007: Production fail-closed billing ---"
if (
  cd "$ROOT/backend" && \
  env -u RAZORPAY_KEY_ID -u RAZORPAY_KEY_SECRET ALLOW_MOCK_BILLING=false \
  python -c '
import asyncio
from fastapi import HTTPException
from routers import billing
from models.schemas import CheckoutIn

assert billing.MODE == "disabled", f"Expected disabled, got {billing.MODE}"
try:
    asyncio.run(billing.checkout(CheckoutIn(plan="essential"), {"id": "u1", "email": "u1@example.com", "role": "customer"}))
    raise AssertionError("checkout() should have raised HTTPException(503)")
except HTTPException as exc:
    assert exc.status_code == 503, f"Expected 503, got {exc.status_code}"
print("Billing fail-closed verified (MODE=disabled, checkout->503)")
'
); then
  pass "Production fail-closed billing (MODE=disabled -> 503)"
else
  fail "Production fail-closed billing check failed"
fi

# 3. Live billing/config check in test environment
if curl -sf "$BACKEND_URL/api/billing/config" | grep -q '"mode":"mock"'; then
  pass "GET /api/billing/config -> mode=mock (ALLOW_MOCK_BILLING=true active in test env)"
else
  echo "[WARN] GET /api/billing/config is not in mock mode; refund/mock-billing tests in pytest will skip or require ALLOW_MOCK_BILLING=true"
fi

# 4. Full backend pytest suite (existing + Phase 1 regression tests)
echo ""
echo "--- Running backend pytest suite ---"
if (cd "$ROOT/backend" && pytest); then
  pass "Backend pytest suite (test_tscheck_* + test_phase1_critical_fixes.py)"
else
  fail "Backend pytest suite failed"
fi

# 5. Frontend typecheck & lint
echo ""
echo "--- Running frontend typecheck & lint ---"
if (cd "$ROOT/frontend" && yarn typecheck); then
  pass "Frontend yarn typecheck"
else
  fail "Frontend yarn typecheck failed"
fi

if (cd "$ROOT/frontend" && yarn lint); then
  pass "Frontend yarn lint"
else
  fail "Frontend yarn lint failed"
fi

echo ""
echo "=================================="
if [ "$FAIL" -eq 0 ]; then
  echo "PHASE 1 VERIFICATION: ALL CHECKS PASSED"
  exit 0
else
  echo "PHASE 1 VERIFICATION: ONE OR MORE CHECKS FAILED"
  exit 1
fi
