# Deploying Predixa

Predixa is **not a single frontend** — it is a monorepo with four moving parts. Vercel
can host one of them (the Next.js web app). The rest need a Node host plus managed
Postgres and Redis. Read this before clicking anything.

## What runs where

| Part | Folder | Host | Why |
| --- | --- | --- | --- |
| Web app (Next.js) | `apps/web` | **Vercel** | Vercel's home turf. This is the only part Vercel runs. |
| API (NestJS) | `apps/api` | **Railway / Render / Fly** | A long-running Node server. Vercel's serverless model does not fit it. |
| Worker (BullMQ) | `apps/worker` | Same host as the API | Background import/calc jobs; needs Redis. |
| Database | `packages/database` | **Managed PostgreSQL** | Railway/Render/Neon/Supabase all provide one. |
| Queue | — | **Managed Redis** | Railway/Render/Upstash. Required in production. |

The web app talks to the API for **everything** (login and all data), via
`NEXT_PUBLIC_API_URL`. If you deploy only the web app to Vercel without a reachable
API + database, it will build successfully but every screen will fail at runtime. Deploy
the backend first.

---

## 1. Push the code to GitHub

`.env` is gitignored, so your secrets stay local. From the repo root:

```bash
git init
git add -A
git commit -m "Predixa initial"

# with the GitHub CLI (after: gh auth login)
gh repo create predixa --private --source=. --push

# …or create an empty repo on github.com, then:
git remote add origin https://github.com/<you>/predixa.git
git branch -M main
git push -u origin main
```

---

## 2. Deploy the backend (API + worker + Postgres + Redis)

Using **Railway** (Render is equivalent):

1. New Project → Deploy from the GitHub repo.
2. Add a **PostgreSQL** plugin and a **Redis** plugin. Copy their connection strings.
3. Create a service for the **API**:
   - Root directory: `apps/api`
   - Build: `pnpm install --frozen-lockfile && pnpm --filter @aii/shared build && pnpm --filter @aii/database build && pnpm --filter @aii/api build`
   - Start: `pnpm --filter @aii/api start:prod`  *(check the real script name in `apps/api/package.json`)*
   - Run the Prisma migration once on first deploy: `pnpm --filter @aii/database exec prisma migrate deploy`
4. Create a second service for the **worker** (same repo, root `apps/worker`, its own start script).
5. Set the backend env vars (see `.env.production.example` for the full list):

   ```
   NODE_ENV=production
   DATABASE_URL=postgresql://…           # from the Postgres plugin, add ?sslmode=require
   REDIS_URL=redis://…                   # from the Redis plugin
   AUTH_SECRET=<64+ random chars>        # generate a fresh one
   CORS_ORIGIN=https://<your-vercel-domain>.vercel.app
   TRUST_PROXY=true
   DEFAULT_CURRENCY=INR
   DEFAULT_TIMEZONE=Asia/Kolkata
   ENABLE_DEMO_SEED=false                # never seed demo data in production

   # AI assistant (optional). Leave as deterministic to run without an AI key.
   LLM_PROVIDER=deterministic
   # To enable Gemini narration instead:
   # LLM_PROVIDER=gemini
   # LLM_API_KEY=<a NEW, rotated key — never the one shared in chat>
   # LLM_MODEL=gemini-3.1-flash-lite
   ```

6. Note the API's public URL. Its base path is `/api/v1` (e.g.
   `https://predixa-api.up.railway.app/api/v1`).

---

## 3. Deploy the web app to Vercel

1. vercel.com → Add New → Project → import the GitHub repo.
2. **Root Directory: leave it at the repository root** (do *not* set it to `apps/web`).
   The root `vercel.json` already sets the framework, install command, and the build
   command that compiles `@aii/shared` before the web app.
3. Environment variable:

   ```
   NEXT_PUBLIC_API_URL=https://<your-api-domain>/api/v1
   ```

4. Deploy. Your link is the `*.vercel.app` URL Vercel assigns.
5. Go back to the API's `CORS_ORIGIN` and set it to that exact Vercel URL, then redeploy
   the API — otherwise the browser blocks every API call.

---

## 4. First login

There is no public sign-up wired for production. Create the first organization and owner
by running the project's seed/bootstrap against the production `DATABASE_URL`, or add a
one-time admin bootstrap. The dev demo login (`owner@demo-d2c.local`) only exists when
`ENABLE_DEMO_SEED=true`, which must stay **false** in production.

---

## Security checklist before you go live

- [ ] `.env` was never committed (it is gitignored — confirm with `git status`).
- [ ] A **fresh** `AUTH_SECRET` (64+ random chars), not any value from an example file.
- [ ] If using Gemini, a **rotated** `LLM_API_KEY` — the one pasted in chat is compromised.
- [ ] `ENABLE_DEMO_SEED=false` and `NODE_ENV=production` on every backend service.
- [ ] `CORS_ORIGIN` is the exact Vercel origin, never `*`.
- [ ] Postgres connection uses `sslmode=require`.
