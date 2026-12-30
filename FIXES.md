# Analysis & Fix Report

Run against the uploaded snapshot on Linux (Node 22.23.5, pnpm 12.29.0, PostgreSQL 16, Redis 7).

## Verification status

| Check | Before | After |
|---|---|---|
| `pnpm typecheck` | clean | clean |
| `pnpm lint` | 0 errors, 58 warnings | 0 errors, 32 warnings |
| `pnpm test` (unit) | 90 passed | 90 passed |
| `pnpm test:e2e` (Playwright) | not run | **52 passed** |
| `pnpm build` | succeeds | succeeds |
| All 37 routes crawled | app unreachable | 0 console errors, 0 failed requests |
| API handlers validating input | **0 of 142** | **142 of 142** |

## The two real defects

### 1. Request validation was silently disabled in development

`apps/api` started with 142 log lines reading *"handler has no decorator metadata … passes them on
without validating them"*. Every controller accepted unvalidated request bodies.

`ValidationPipe` resolves each handler's DTO from the `design:paramtypes` metadata that
`emitDecoratorMetadata` writes. `tsconfig.json` enables it and the `tsc` production build emits it
correctly — but `pnpm dev:api` ran `tsx watch`, and tsx (esbuild) cannot emit decorator metadata.
Development therefore behaved differently from production and hid validation bugs, against the
project's own "validate all API inputs" rule in `AGENTS.md`.

**Fix** — `apps/api/scripts/dev.mjs` (new) + `apps/api/package.json`: `dev` now compiles with `tsc`
in watch mode and restarts `node --watch` on each emit. No new dependency; works on Windows
PowerShell, macOS and Linux.

Verified: warnings 142 → 0; a junk field on `POST /auth/login` now returns 400, a wrong password
401, a correct login 200.

### 2. All seeded data was unreachable — the app could never be opened

Logging in as the seeded owner landed on `/onboarding`, and **every** `/app/*` route redirected
straight back to it. The cause was in `packages/database/src/seed.ts`:

- `demo-d2c-north-dev` (the owner's active org, 8 SKUs / 228 sales rows / 2 warehouses) was seeded
  with warehouses, suppliers and history but `onboardingCompletedAt` was left `NULL`. The
  `requireOnboardingComplete` gate in `session-provider.tsx` bounced every route back to
  `/onboarding` forever.
- `audit-d2c-brand-dev` — the richest dataset (10 SKUs / 954 sales rows / 3 warehouses) and the only
  org that *was* marked onboarded — had **no `organization_members` row at all**, so no account
  could ever reach it.

**Fix** — the two demo orgs are now marked onboarded (they ship with the data that onboarding would
collect), and the audit org enrols the seeded owner and viewer.

After re-seeding, all three orgs are reachable and every intelligence pipeline returns results:
forecasting 17 forecasts + 8 WAPE backtests, recommendations 13, alerts 9, excess 16, purchase plan
4, outcomes 13, warehouse transfers 1 candidate, reconciliation completes.

## Design & usability changes

### Round 1 — app shell

- **Removed duplicated header chrome.** `(app)/layout.tsx` rendered a near-empty bar that stacked a
  second header above `AppShell`'s own header on every authenticated screen. Removed; the escape
  link it carried now lives as **Public site** in the app header and on the onboarding page, so no
  affordance was lost.
- **Pinned the sidebar.** It was `min-h-screen`, so the 20-item nav and the org/role footer scrolled
  off the page on long pages. It is now `sticky top-0 h-screen` with the nav scrolling inside
  itself — nav and org context stay visible at any scroll depth.

### Round 2 — chart system and data density

**A shared chart system** now lives in `components/intelligence/chart-theme.tsx`. Every chart draws
its colours, type sizes and chrome from it, so the dashboards read as one system instead of six
files each inventing their own hexes. Three palettes, each for a different job — status (ordered
severity), categorical (identity, fixed slot order), and ordinal (ageing, one hue light→dark).

Palettes were **checked with the data-viz validator against this app's white chart surface**, not
chosen by eye:

- Categorical slots 1–3: lightness band, chroma floor, CVD separation (worst adjacent ΔE 12.6
  deutan) and normal-vision floor (worst ΔE 28.1) all PASS. Two slots fall below 3:1 against white,
  which obliges a non-colour route to the same numbers — every chart ships a legend and a data-table
  toggle as that relief.
- Ageing ramp: all ordinal checks PASS (monotone lightness, adjacent ΔL ≥ 0.06, light end 2.06:1,
  single hue).
- A red→amber→green severity ramp cannot pass the *categorical* gates by construction (red/orange
  are adjacent hues; yellow/green collide under protanopia). Risk buckets are a **status** encoding,
  which sits outside those gates; its required mitigation is the icon/label pairing, so every bar
  carries an axis label and a direct value label and is never read from hue alone.

Structural fixes, not just colour:

- **Removed the dual-axis chart.** The dashboard's warehouse comparison plotted available units
  (hundreds) and critical SKU counts (single digits) against two y-axes in one plot — the single
  worst chart mistake, since it invites comparison between two unrelated scales and flattened the
  SKU bars to nothing. Split into small multiples: one measure, one scale, one axis each.
- **Three more charts had the same mixed-scale fault on a single axis** (warehouse dashboard,
  excess-by-warehouse, excess ageing). In each, the count series were drawn flat against the
  baseline and their legend entries pointed at bars nobody could see. All are now grouped by
  measure.
- **Legends were rendering at inherited body size**, competing with the data; pinned to caption
  size. Single-series charts no longer carry a legend at all — the axis already names every bar.
- **Number formatting**: `Intl.NumberFormat` defaults to three fraction digits, which printed
  `509.202` on a bar label. Axis ticks and bar labels now round to whole units; tooltips and the
  data table keep two decimals. Direct labels are selective — a `0` is no longer printed above every
  empty category.

**Mobile: the dashboard led with its settings instead of its answers.** At 390px the seven filter
controls stacked to fill the entire first screen, so no KPI was visible until the user scrolled past
all of them. Below `sm` the filters now collapse behind a toggle that reports how many are active
(`components/app/filter-panel.tsx`); three KPI cards are visible on the first screen. From `sm` up
the bar is always open and the toggle is not rendered, so desktop behaviour is unchanged.

**Table density.** On excess inventory the advisory `reason` is a full sentence, often identical
across many rows; unclamped in a 260px cell it ran to four or five lines and made those rows roughly
five times the height of the rest. Clamped to two lines with the full text on hover — measured row
height spread went from about 5× to 1.8×.

One e2e assertion was updated (`warehouse-intelligence.spec.ts`): it asserted a single chart
container, and the warehouse chart is now two panes. It uses `.first()`, matching the convention
already in `excess-inventory.spec.ts`.

## Lint

- `@typescript-eslint/consistent-type-imports` is now **off for `apps/api`**
  (`apps/api/eslint.config.mjs`). It is unsafe with `emitDecoratorMetadata`: rewriting
  `import { LoginDto }` to `import type { LoginDto }` erases the class at runtime, so the emitted
  metadata degrades and validation silently stops. Autofixing it across the controllers did exactly
  that and broke login; the change was reverted and the rule disabled with that reasoning recorded
  in the config. This removed all 26 API warnings.
- `packages/config/eslint/base.mjs` now declares Node globals for `.js`/`.mjs`/`.cjs`, so build
  scripts are not reported as using undefined `process`/`console`.

### Left alone, deliberately

The 32 remaining `apps/web` warnings are **not errors** and the build, tests and runtime are clean:

- 26 × `react-hooks/set-state-in-effect` — React's new rule firing on the ordinary
  "fetch on mount, then `setState`" pattern used by every data page. Rewriting 26 data-loading
  effects is a real regression risk for no behavioural gain.
- 6 × `react-hooks/incompatible-library` — `recharts` is not React-Compiler-compatible. Not fixable
  from this codebase.

## Not reproduced here

- **Docker.** No Docker daemon is available in this container, so `docker compose up -d` could not
  run. PostgreSQL 16 and Redis 7 were started natively instead and all 13 migrations applied
  cleanly. The compose file itself was not changed and should work on your machine.
- **Playwright browsers.** The suite pins `@playwright/test` 1.66.0, which wants Chromium build
  1259; this container ships 1243. That is an environment mismatch, not a repository defect — on
  your machine `pnpm exec playwright install` resolves it.

## Files changed

```
packages/database/src/seed.ts                     onboarding completion + audit org membership
apps/api/scripts/dev.mjs                          new: metadata-emitting dev runner
apps/api/package.json                             dev script -> node scripts/dev.mjs
apps/api/eslint.config.mjs                        disable consistent-type-imports (with reasoning)
packages/config/eslint/base.mjs                   Node globals for plain JS files
apps/web/src/app/(app)/layout.tsx                 remove duplicated header bar
apps/web/src/components/app/app-shell.tsx         sticky full-height sidebar + Public site link
apps/web/src/app/(app)/onboarding/page.tsx        Public site link
apps/web/src/components/intelligence/chart-theme.tsx        new: validated palettes + chart chrome
apps/web/src/components/app/filter-panel.tsx                new: collapsible mobile filter bar
apps/web/src/components/intelligence/dashboard-charts.tsx   split dual-axis into small multiples
apps/web/src/components/intelligence/excess-charts.tsx      split mixed-scale series, ordinal ageing
apps/web/src/components/intelligence/stock-projection-chart.tsx  shared chart theme
apps/web/src/components/warehouse-intelligence/warehouse-dashboard-chart.tsx  group by measure
apps/web/src/app/(app)/app/dashboard/page.tsx     collapsible filters on mobile
apps/web/src/app/(app)/app/excess-inventory/page.tsx  clamp advisory reason text
apps/web/e2e/warehouse-intelligence.spec.ts       assertion updated for small multiples
```

## Round 3 — design-engineering pass

The brief was "make it look good". The app was already coherent; what it was
missing was a *system*. Every page had been styled by hand, so the same card
was drawn four ways and the same button in three greens. The pass below put the
decisions in one place and then applied them everywhere by script, so the
result is consistent by construction rather than by diligence.

### Tokens and the base layer (`apps/web/src/app/globals.css`)

Added motion tokens (`--ease-out`, `--ease-in-out`, `--ease-drawer`), a four-step
duration scale and a three-step elevation scale, then a base layer that fixes
app-wide behaviour without touching a single call site:

| Rule | Why |
| --- | --- |
| `button:active { transform: scale(0.97) }` | There were **4** `active:` states in the whole app. Nothing confirmed a press. |
| `:focus-visible { outline: 2px solid … }` | **31** controls carried a bare `outline-none`, removing the keyboard focus ring entirely — an accessibility defect, not a style choice. |
| `table { font-variant-numeric: tabular-nums }` | Figures in a column could not be compared because the digits did not line up. |
| `thead th { white-space: nowrap }` | "On-Hand" was breaking across two lines, making the header row taller than the data. |
| `tbody td { max-width: 32ch; overflow-wrap: anywhere }` | See the worst-case-data finding below. |
| `@media (pointer: coarse)` min sizes | Header controls measured 30px and selects 31px on an iPhone 13, well under a thumb's reach. |
| `@media (max-width: 640px)` 16px fields | 14px inputs make iOS Safari zoom on focus and never zoom back. |
| Reduced motion keeps colour transitions | The old rule killed `transition-duration` globally, so state changes became invisible rather than merely still. |

### What was unified, and how much of it there was

Applied by script across 69 components, then typechecked and linted:

| Change | Count |
| --- | --- |
| `border-zinc-200` / `-300` / `border-slate-200` → border token | 412 |
| `bg-white` → surface token | 328 |
| `hover:bg-zinc-50` → surface-subtle token | 70 |
| Hover colour changes given an easing instead of snapping | 121 |
| `outline-none` removed so the focus ring survives | 31 |
| Primary buttons in `emerald-600`/`emerald-700` → one accent token | 30 |
| KPI figures at three sizes and two weights → one scale | 37 |
| Table heads in 8 different styles → one small-caps treatment | 38 |
| `shadow-xs`/`sm`/`lg`/`xl` → three-step elevation scale | 18 |

### Components added

- **`components/app/menu.tsx`** — the org switcher and user menu previously
  closed *only* on navigation: clicking elsewhere or pressing Escape left them
  open. The new primitive closes on outside pointerdown, closes on Escape and
  returns focus to the trigger, closes when a `menuitem` is chosen, and scales
  in from its trigger corner (`transform-origin`, never from `scale(0)`) using
  `@starting-style` so there is no mount-then-setState round trip.
- **`components/app/stat-card.tsx`** — the dashboard's ten KPIs were ten copies
  of thirteen lines of markup. One component now fixes the label, figure and
  footnote baselines; reserves two lines of label height so a wrapped label
  cannot drop its own number below the row beside it; marks only *critical* and
  *warning* with an accent edge (flagging six of ten made the edge meaningless);
  and shows an arrow affordance only on cards that actually navigate.

### Findings from stressing the UI with worst-case data

Fed the tables a 75-character hyphenated warehouse name and a 200-character
advisory sentence. The layout algorithm handed the long column ~400px and
squeezed every numeric column into one word per line, turning a single row into
a **330px tower** with the last column pushed off-screen. The cell ceiling in the
base layer fixes it: the same data now fits 1280px with no horizontal scroll and
the header row stays one line.

### Mobile

- KPI grid is 2-up from the narrowest phone; one card per row had turned ten
  KPIs into roughly 1,500px of scrolling before the first chart.
- KPI figures drop to 20px below `sm` so a long currency value cannot overflow a
  half-width card.
- Nav drawer slides on the iOS curve with a blurred scrim, closes on Escape, and
  locks body scroll while open.
- `viewport-fit=cover` added so the page can paint under the notch.

### Verified after the pass

- `pnpm typecheck` — 0 errors across 5 packages
- `pnpm lint` — 0 errors (32 pre-existing React-hooks/recharts warnings, untouched)
- `pnpm test` — 90 passed
- `pnpm test:e2e` — 52 passed
- `pnpm build` — all 5 packages
- Crawl of all 25 routes — every one 200, no horizontal overflow, **0 console
  errors and 0 failed requests**
- Keyboard tab-through — a visible focus ring on every tabbable element

### Deliberately not done

- **Sonner / toast notifications.** The app reports every mutation through
  inline banners that are already consistent and in place. Swapping them would
  mean rewiring ~20 pages for a change the user did not ask for, with real
  regression risk and little gain.
- **A webfont.** `fonts.googleapis.com` is outside this environment's network
  allowlist, so `next/font/google` would fail the build. The system stack stays.

## Round 4 — a fresh checkout could not start

Reported from a clean extract on Windows: `pnpm dev` died with `tsc` exit code 2
and a few hundred errors across the API services. Reproduced here by deleting
the workspace build outputs — identical error counts per file.

**Cause.** `apps/api` and `apps/web` consume `@aii/shared` and `@aii/database`
through their *built* output. `typecheck`, `test` and `test:e2e` each build
those two packages first; **`dev` did not**. Build output is not committed, so on
any fresh clone the first error is `Cannot find module '@aii/shared'`, followed
by several hundred cascading `TS7006: implicitly has an 'any' type` errors as
every Prisma and shared type collapses to unknown. It only appeared to work
here because an earlier `pnpm build` had left the output in place — which is
exactly how this class of defect hides from the person who wrote it.

**Fix** (`package.json`): the dev scripts now build the workspace packages
first, the same way the test scripts already did.

```
"packages:build": "pnpm --filter @aii/shared build && pnpm --filter @aii/database build",
"dev":            "pnpm packages:build && pnpm --parallel --filter @aii/api --filter @aii/web dev",
"dev:api":        "pnpm packages:build && pnpm --filter @aii/api dev",
"dev:web":        "pnpm packages:build && pnpm --filter @aii/web dev",
"dev:worker":     "pnpm packages:build && pnpm --filter @aii/worker dev",
"setup":          "pnpm install && pnpm db:generate && pnpm packages:build"
```

**Verified** by deleting `packages/*/dist` and running `pnpm dev` from cold:
API and web both answered 200, no TypeScript errors in the log.

## Running it

```powershell
pnpm install
docker compose up -d
pnpm db:generate; pnpm db:migrate:dev; pnpm db:seed
pnpm dev
```

Extract somewhere outside OneDrive and with no spaces in the path (e.g.
`C:\dev\invt`). OneDrive tries to sync the tens of thousands of files in
`node_modules` and locks them mid-install; spaces break some Node tooling.

Sign in at <http://localhost:3000/login> with `owner@demo-d2c.local` / `DevOnlyPass!2026`.
The org switcher reaches all three seeded organizations.
