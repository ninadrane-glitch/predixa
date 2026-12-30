# Testing Strategy — Predixa

## 1. Verification Philosophy

No feature or calculation is considered working until automated tests and runtime checks pass after the final edit.

## 2. Test Layers

| Layer | Runner | Scope & Location |
| :--- | :--- | :--- |
| **Unit Tests (Domain & Math)** | Vitest (`packages/shared`) | Deterministic stock bucket reconciliation, PO open-qty logic, insufficient-history detection, missing-data (`null` vs `0`) handling, transfer-before-purchase, MOQ rounding, excess/tied-up capital, priority scoring |
| **API & Tenant Isolation Tests** | Vitest + Supertest (`apps/api`) | Auth guards, cross-tenant isolation (verifying Org A cannot read/mutate Org B or spoof `organizationId`), DTO validation (`forbidNonWhitelisted`), transactional DB rollback on failure |
| **Worker & Import Tests** | Vitest (`apps/worker` / `apps/api`) | ExcelJS `.xlsx` and `csv-parse` `.csv` parsing, malformed row capture (`ImportRowError`, never silently dropped), duplicate PO prevention, idempotent import/calculation jobs |
| **Frontend Component & E2E Tests** | Playwright (`apps/web`) | Real browser login, file upload, row-error inspection, priority dashboard filtering, TanStack Table sorting, Recharts rendering, recommendation evidence drawer verification |

## 3. Mandatory Regression Scenarios

1. **Tenant Isolation Matrix**:
   - Requests carrying spoofed `organizationId` in JSON body, query string, or headers must never access another tenant's records.
   - Multi-org user tokens only access the verified active membership.
2. **Double-Counting Prevention**:
   - `inTransitQty` is excluded from destination `availableQty`.
   - `PARTIALLY_RECEIVED` POs subtract `receivedQty` and `cancelledQty` from `orderedQty`.
   - `UNCONFIRMED` and `CANCELLED` POs contribute `0` to confirmed inbound supply.
3. **Missing Data & Insufficient History**:
   - `unitCost = null` yields `UNAVAILABLE` tied-up capital, never `0`.
   - `< 7` days of sales history yields `UNAVAILABLE`; `7..13` days yields `INSUFFICIENT_HISTORY` warning.
4. **Non-Silent Import Failures**:
   - Uploading a file with 8 valid rows and 2 invalid rows commits valid rows (or flags atomicity per dataset rule) while persisting all 2 row errors with exact row numbers and messages.
5. **Production Safety**:
   - Demo seed endpoint/script aborts when `NODE_ENV=production`.

## 4. Stage Verification Gate

Before any stage is reported complete:
1. `pnpm typecheck` passes with 0 errors.
2. `pnpm lint` passes with 0 errors.
3. `pnpm test` passes all unit and integration tests without skipped assertions.
4. `pnpm build` compiles `packages/*` and `apps/*`.
5. Stage 4+ UI changes are also verified in a real browser via Playwright and/or Antigravity's browser subagent.
