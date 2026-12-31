# Development Status

Last audited: 2026-12-31, by reading the code. Target spec: universal inventory intelligence platform.
Design and roadmap: [docs/universal-platform-plan.md](docs/universal-platform-plan.md).

**Built** = implemented and wired to API and UI. **Partial** = usable, with the listed gap. **Missing** = no implementation.

## Tests (run 2026-12-31, after phase 1)

| Suite | Result |
|---|---|
| `@aii/shared` unit | 141 passed |
| `@aii/api` unit | 39 passed |
| `@aii/database` unit | 36 passed |
| `@aii/worker` unit | 2 passed |
| API integration (17 files) | 28 passed. Seven files failed before phase 1 |
| Playwright e2e | Not run |

## Platform

| Spec | Area | Status | Gap |
|---|---|---|---|
| 2 | Organizations, roles, invitations, data isolation | Built | |
| 2 | Onboarding, multiple warehouses and channels | Built | |
| 3 | Industry configuration | Missing | `Organization.industry` is free text and changes nothing |
| 3 | Optional attributes (batch, serial, raw material, WIP) | Partial | Variant, unit and expiry exist; no batch, serial, item type or custom fields |
| 5 | Orchestrator | Built | Starts on upload, by hand, on retry or on schedule. Running imports through Redis is not tested |
| 5 | Scheduled workflows | Partial | Daily run works; needs `AGENT_CRON_SECRET` and an external scheduler, neither set up in hosting |
| 6 | AI Operations Centre | Built | |
| 7 | Inventory engine: buckets, velocity, cover, reorder point, safety stock | Built | Thresholds configurable per organization |
| 7 | Unit conversion | Missing | Unit is stored, never converted |
| 8 | Internal service management | Missing | No platform staff role either |
| 9 | Client dashboard | Built | Not adapted by industry |
| 10 | Excel and CSV import | Built | |
| 10 | Shopify, Unicommerce | Missing | Names exist as source labels only; no live connection |
| 12 | Audit log, rate limits, CSRF, upload checks | Built | |
| 12 | Encrypted integration credentials | Missing | Needed before any connector |
| 12 | Backups, retention | Partial | Backup steps documented, never drilled; no retention policy |
| 13 | Admin configuration of business types | Missing | |

## Agents

| # | Agent | Status | Gap |
|---|---|---|---|
| 1 | Data Intelligence | Built | |
| 2 | Demand Forecasting | Partial | Moving averages with WAPE accuracy. No seasonality, trend or anomaly models; no 7/15/30/60-day view |
| 3 | Procurement | Built | |
| 4 | Warehouse Optimization | Built | |
| 5 | Stockout Prevention | Built | |
| 6 | Dead and Excess Stock | Built | |
| 7 | Supplier Intelligence | Partial | Late orders and a supplier report; no computed reliability, lead-time variance or comparison |
| 8 | Financial Intelligence | Partial | Stock value and blocked capital; no turnover, carrying cost or trend |
| 9 | Reporting | Partial | 11 reports in CSV and Excel; no PDF, schedule or management summary |
| 10 | AI Assistant | Built | Nine question types plus a general summary |

Agents 1 to 6 run through the orchestrator with shared history, status and retry, plus one more that turns findings into alerts and recommendations. Agents 7 to 9 are screens only.

## Fixed during phase 1

- Demand was counted twice when only some sales named a warehouse: the full demand was also shared out to the other warehouses. Only sales without a warehouse are shared out now.
- Declining demand was missed when sales history was shorter than the analysis window.
- "Reprocess import" did nothing for an import that had finished with errors.
- Stock and sales files created a duplicate SKU or warehouse for a code already confirmed as an alias.
- Re-running an engine overwrote quantities a person had edited or approved.
- Approving or rejecting a purchase or transfer did not create its outcome record.

## Known gaps

- The import check lists an unknown SKU as an error, but importing a stock or sales file creates that SKU.
- When only some sales name a warehouse, the shared-out part is not added to warehouses that have their own sales, so their forecasts can be low.

## Hardcoding check

`packages/shared/src/warehouse-grouping.ts` holds a fixed list of logistics operator names used to group warehouses in the Stock Matrix. Names outside the list are still shown, but not grouped by city. Move it to organization settings in phase 3.
Customer product names and stock figures were removed from docs, tests and fixtures; they remain in git history.
