# Universal Platform: Design and Roadmap

Status: **Phase 1 approved and built (2026-12-31)**. Phases 2 to 8 each need approval. Current state is in [DEVELOPMENT_STATUS.md](../DEVELOPMENT_STATUS.md).
Principle: extend what works. Existing engines stay the only source of numbers.

## Decisions (confirmed 2026-12-31)

| Topic | Spec asks | Proposal | Reason |
|---|---|---|---|
| Forecasting | Python, StatsForecast | Same model families in TypeScript | `AGENTS.md` requires all calculations in backend TypeScript, and Python needs another hosted service. Revisit if backtests show a real accuracy gap |
| Job running | Redis and BullMQ | The database holds the queue and the lock, so runs behave the same with or without Redis. Imports still go through BullMQ when Redis is configured | Live hosting has neither Redis nor a worker |
| Schedules | Scheduled workflows | Due jobs stored in the database, started by an authenticated external trigger | The free API host sleeps, so an in-process timer would silently miss runs |
| Name | "AI Inventory Intelligence" | Keep Predixa | Already live under that name |

## 1. Multi-tenant architecture

Unchanged: `organizationId` comes only from the verified session, and composite foreign keys block cross-tenant links.

Internal staff are a **separate** identity path. `PlatformStaff` is not an `OrgRole`, has its own guard and `/platform-admin` routes, and grants no inventory access by itself. Staff see a client's data only through an active, expiring `ClientAccessGrant`, and every such read is audited.

## 2. Onboarding

Existing steps stay. Step 1 changes from free-text industry to choosing an industry and business model, which applies a template of defaults. Everything remains editable. Existing organizations are assigned the `GENERAL` template, which reproduces today's behaviour exactly.

## 3. Configurable inventory engine

Settings resolve in one function, most specific first:

`SKU at warehouse → SKU → category → organization → industry template → platform default`

The engine receives resolved values and never reads an industry name. Each result records where each setting came from. Missing values stay missing, never zero.

## 4. Agents and orchestration

An agent is a registered wrapper around an existing deterministic engine:

```ts
interface AgentDefinition {
  key: AgentKey;
  dependsOn: AgentKey[];
  triggers: ("IMPORT_COMPLETED" | "SCHEDULE" | "MANUAL")[];
  run(ctx: AgentContext): Promise<AgentRunResult>; // records, findings, warnings
}
```

Order after an import:

`Data → Forecasting → Stockout → (Warehouse, Excess, Supplier) → Procurement → Finance → Recommendations and alerts → Reporting`

- **Duplicates:** unique key on organization, workflow and triggering event; one active workflow per organization.
- **Failure:** dependants are marked `SKIPPED` with the reason; independent agents continue. Three attempts with backoff.
- **Interrupted runs:** a heartbeat marks abandoned steps failed so they can be retried.
- **AI use:** wording only. A language model never produces or changes a number.
- **Safety:** agents recommend and draft. They never place orders, move stock or change budgets.

## 5. Database additions

All tenant tables carry `organizationId`, `@@unique([organizationId, id])` and composite foreign keys.

| Phase | Model | Key fields |
|---|---|---|
| 1 | `WorkflowRun` | trigger, idempotencyKey, status, startedAt, completedAt |
| 1 | `AgentRun` | workflowRunId, agentKey, status, attempt, heartbeatAt, durationMs, recordsProcessed, findingsJson, errorMessage |
| 1 | `AgentSetting` | agentKey, isEnabled, scheduleJson |
| 2 | `SupplierPerformanceSnapshot` | sampleSize, onTimePct, avgLeadDays, leadTimeStdDev, fillRatePct, status, provenance |
| 2 | `FinancialSnapshot` | stockValue, unpricedSkuCount, cogs, turnover, carryingCost, excessValue, provenance |
| 3 | `IndustryTemplate` (platform-wide) | key, version, defaultsJson, attributesJson, modulesJson |
| 3 | `AttributeDefinition`, `AttributeValue` | scope, dataType, isRequired; typed value |
| 3 | `InventoryLot` | skuId, warehouseId, batchNumber, expiryDate, quantity |
| 3 | `UnitConversion` | skuId, fromUnit, toUnit, factor |
| 5 | `ReportSchedule`, `GeneratedReport` | reportType, cadence, format; status, storage reference |
| 6 | `PlatformStaff`, `ClientAccessGrant` | staff role; organizationId, expiresAt |
| 6 | `ServiceClient`, `ServiceSubscription`, `ServiceTask`, `InventoryAudit`, `ClientCommunication`, `ServiceInvoice` | assignment, status, due and renewal dates |
| 7 | `IntegrationConnection`, `SyncRun` | provider, encryptedCredentials, keyVersion; cursor, counts, errors |

`InventoryLot` describes how on-hand stock is split. It is never added to on-hand.

## 6. API contracts

Under `/api/v1`, tenant from session.

| Phase | Endpoint | Minimum role |
|---|---|---|
| 1 | `GET /agents`, `GET /agents/runs`, `GET /agents/runs/:id` | VIEWER |
| 1 | `POST /agents/workflows` → `202`, or `409` if one is active | MANAGER |
| 1 | `POST /agents/runs/:id/retry` | MANAGER |
| 1 | `PATCH /agents/:key/settings` | ADMIN |
| 2 | `GET /suppliers/performance`, `GET /finance/summary`, `GET /finance/trend` | VIEWER |
| 3 | `GET /industry-templates`, `PUT /organizations/current/configuration` | VIEWER, ADMIN |
| 5 | `GET/POST /reports/schedules`, `GET /reports/generated/:id` | VIEWER, MANAGER |
| 6 | `/platform-admin/*` | Platform staff only |
| 7 | `POST /integrations/:provider/connect`, `POST /integrations/:id/sync` | ADMIN, MANAGER |

## 7. Industry templates

Shipped as data: General, D2C and e-commerce, Manufacturing, Wholesale and distribution, FMCG, Retail, Electronics, Healthcare products.

| Template | Turns on |
|---|---|
| Manufacturing | Item type: raw material, work in progress, finished goods |
| FMCG, Healthcare | Batch and expiry, first-expiry-first-out warnings |
| Electronics | Serial number |
| D2C, Retail | Variants and sales channels |
| Wholesale | Pack sizes and unit conversion |

Threshold values are starting points labelled as defaults, not industry benchmarks.

## 8. Service management

A separate `/platform-admin` area: clients, onboarding, audits, tasks, analyst assignment, report approval, communication history, renewals and invoices. Staff roles: Platform Admin, Service Manager, Analyst, Billing. Invoices are records and documents only; no payment collection.

## 9. Roadmap

Each phase is approved separately and ships with migrations, tenant-isolation tests, calculation tests and a checked UI.

| Phase | Delivers | Needs from the owner |
|---|---|---|
| **1. Orchestrator and AI Operations Centre** | All existing engines run in order after every upload, with status, history, errors, retry and approvals on one screen | Nothing |
| **2. Supplier and Financial agents** | Supplier scoring and comparison; turnover, carrying cost, trends | Annual carrying-cost percentage |
| **3. Industry configuration** | Templates, custom fields, batch, serial, units, admin settings | Nothing |
| **4. Stronger forecasting** | Trend, seasonal and intermittent-demand models chosen by backtest; 7/15/30/60 days; unusual-demand detection | Longer sales history gives better results |
| **5. Reporting** | PDF, daily/weekly/monthly schedules, management summary | An email service, if reports should be emailed |
| **6. Service management** | Internal client panel | GST and invoice details |
| **7. Shopify, then Unicommerce** | Encrypted credentials, official APIs, sync history | Developer app and test accounts for each |
| **8. Hardening** | Retention rules, restore drill, load test | Paid database and hosting |

Amazon, Flipkart, ERP and accounting connectors follow the phase 7 interface later.

### Phase 1 acceptance

Items 1 to 5 are covered by `apps/api/test/agents.integration.spec.ts`. For item 6, only running without Redis has been tested.

1. One upload refreshes stock, forecasts, stockout risk, transfers, excess, purchasing, recommendations and alerts with no button presses.
2. The same event twice creates one workflow.
3. A failing agent shows its error, skips only its dependants, and can be retried.
4. One organization cannot see or trigger another's runs.
5. Figures equal those from running each engine directly.
6. It works with and without Redis.
