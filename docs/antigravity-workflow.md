# Antigravity Workflow — Predixa

This guide explains how to develop, review, and verify **Predixa** inside Google Antigravity cleanly across stages.

## 1. Opening the Repository in Local Mode

1. Open `D:\Dont Delete Users\Desktop\ai projects\invt new version` directly in Antigravity using **Local mode** (not a temporary worktree) so `.env`, Docker volumes, and workspace changes stay anchored to your primary repository.
2. Antigravity automatically discovers [AGENTS.md](../AGENTS.md) at the repository root and loads it as an always-on project rule.
3. Keep `AGENTS.md` concise. Detailed specifications live in `docs/`. If modular `.agents/rules/*.md` files are ever added later, place them directly under `.agents/rules/` (never nested subdirectories) and start each file with valid YAML frontmatter and a supported `trigger` value.

## 2. Stage-Based Development & Plan Review

Each feature area runs as an isolated stage:

1. **Inspect State**: Confirm the current repository state, migrations, and failing or passing baseline checks.
2. **Review the Plan**: In Antigravity Plan mode, inspect the proposed implementation plan artifact (scope, database schema changes, API routes, assumptions, and verification plan) before clicking **Proceed**.
3. **Implement One Stage Only**: Avoid building future-stage UI placeholders, fake business metrics, or unrelated features prematurely.
4. **Review Diffs Directly**: Inspect modified files, Prisma migrations (`packages/database/prisma/migrations/`), and test code directly rather than relying solely on summary text.

## 3. Verification Gate Per Stage

Before closing any stage, verify everything in Windows PowerShell:

```powershell
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm build
```

For stages with API, database, or UI changes:
- Confirm Docker services (`docker compose ps`) report PostgreSQL and Redis as `healthy`.
- Probe `/health` and `/ready` on the running API server.
- Verify UI behavior via Playwright (`pnpm test:e2e`) and live browser interaction.

---

## 4. Reusable Recovery & Verification Prompts

Use these copy-paste prompt templates in Antigravity when a stage appears complete but something does not work as expected.

### FIX PROMPT A — Diagnose and fix without redesigning

```text
The previous stage is not working as expected. Do not move to the next stage and do not redesign unrelated areas.

1. Reproduce the issue.
2. Inspect the relevant frontend, API, database and logs.
3. Identify the root cause before editing.
4. Explain the root cause briefly.
5. Implement the smallest correct fix.
6. Add a regression test.
7. Run the relevant tests and build.
8. Report the files changed and test results.

Do not hide the error with mock data, fake success messages or disabled validation.
```

### FIX PROMPT B — Remove mock and hardcoded production data

```text
Audit the current stage for mock data, hardcoded dashboard values, static chart arrays, placeholder API responses and fake success states.

For every occurrence:
- Identify the file and component/service.
- Determine whether it is development-only or mistakenly used in production.
- Replace production usage with real backend/database data.
- Keep clearly labelled fixtures only in automated tests or development seed scripts.
- Add tests proving the production path does not use fixtures.

Do not invent replacement values. If real data does not exist, show a proper empty state.
```

### FIX PROMPT C — Verify an inventory calculation

```text
Independently verify the specified inventory calculation.

1. Locate the backend calculation and its input query.
2. Write down every input and its source.
3. Calculate the expected answer independently from the formula.
4. Compare expected and actual output.
5. Check units, date ranges, timezones, rounding and duplicate/inbound treatment.
6. Add normal, boundary and missing-data tests.
7. Fix the issue and rerun all affected tests.

Do not use an LLM to calculate the expected result. Do not alter the business formula silently. Document any changed assumption in docs/calculation-methodology.md.
```

### FIX PROMPT D — Final browser QA

```text
Use the running application in a browser and test the stage that was just implemented.

Check desktop and mobile layouts, real user journey, all visible controls, API errors, empty states, loading states, validation and navigation.

Do not only inspect screenshots. Interact with the controls and verify database/API effects where appropriate.

List each defect with reproduction steps, severity and affected route. Fix the defects in scope and retest. Do not claim a control works unless you exercised it.
```
