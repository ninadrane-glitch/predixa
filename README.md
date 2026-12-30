# Predixa

Multi-tenant Inventory Decision Intelligence SaaS for Indian D2C and ecommerce brands.

> **Positioning**: Predixa is an intelligence and decision-support layer—not an ERP, WMS, or OMS replacement. It starts with Excel (`.xlsx`) and CSV ingestion and exposes deterministic, evidence-backed inventory recommendations. Live external integrations are not claimed until built and tested.

## Repository Structure

```text
apps/
  web/          Next.js App Router frontend (TypeScript, Tailwind CSS v4)
  api/          NestJS REST API (TypeScript, class-validator, Prisma, Redis readiness)
  worker/       BullMQ + Redis background worker shell for async jobs (Stages 2–3)
packages/
  database/     Prisma v7 schema, PostgreSQL adapter, migrations, client, and safe dev seed
  shared/       Shared TypeScript types, enums, Zod schemas, currency/timezone helpers
  config/       Shared TypeScript and ESLint flat configs
docs/
  architecture.md
  antigravity-workflow.md
  data-dictionary.md
  calculation-methodology.md
  api-contract.md
  testing-strategy.md
```

## Prerequisites (Windows)

- **Node.js**: `>=22.0.0` (Active LTS, includes Corepack)
- **pnpm**: `>=10.0.0` (`pnpm@12.29.0` configured)
- **Git**
- **Docker Desktop** (for local PostgreSQL 16 and Redis 7)

Verify installed tools in **Windows PowerShell**:

```powershell
node -v
corepack enable
corepack prepare pnpm@latest --activate
pnpm -v
git --version
docker --version
docker compose version
```

## Setup & Startup (Windows PowerShell)

1. **Navigate to the repository root**:
   ```powershell
   cd "D:\Dont Delete Users\Desktop\ai projects\invt new version"
   ```

2. **Install workspace dependencies**:
   ```powershell
   pnpm install
   ```

3. **Create `.env` from placeholders** (never commit `.env`):
   ```powershell
   Copy-Item .env.example .env
   ```

4. **Start PostgreSQL and Redis with Docker Compose**:
   ```powershell
   docker compose up -d
   docker compose ps
   ```
   Wait until both `aii-postgres` and `aii-redis` report `healthy`.

5. **Generate Prisma client, apply migrations, and run the safe dev seed**:
   ```powershell
   pnpm db:generate
   pnpm db:migrate:dev
   pnpm db:seed
   ```
   > Note: `pnpm db:seed` refuses to execute if `NODE_ENV=production` and only inserts a clearly marked development organization (`isDemoOrg: true`).

6. **Start the API and Web apps** (independently in separate PowerShell windows, or together):
   ```powershell
   # Terminal 1 — NestJS API (http://localhost:3001)
   pnpm dev:api

   # Terminal 2 — Next.js Web (http://localhost:3000)
   pnpm dev:web
   ```
   Or start both together:
   ```powershell
   pnpm dev
   ```

7. **Verify API liveness, API readiness, and Web startup**:
   ```powershell
   Invoke-RestMethod -Uri "http://localhost:3001/health"
   Invoke-RestMethod -Uri "http://localhost:3001/ready"
   Invoke-WebRequest -Uri "http://localhost:3000" -UseBasicParsing | Select-Object StatusCode
   ```

## Verification & Quality Commands (Windows PowerShell)

```powershell
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm build
```

Optional formatting fix and Playwright end-to-end tests:

```powershell
pnpm format
pnpm test:e2e
```

## Documentation

- [Architecture](docs/architecture.md)
- [Antigravity Workflow](docs/antigravity-workflow.md)
- [Data Dictionary](docs/data-dictionary.md)
- [Calculation Methodology](docs/calculation-methodology.md)
- [API Contract](docs/api-contract.md)
- [Testing Strategy](docs/testing-strategy.md)
