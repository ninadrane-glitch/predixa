# VS Code setup

Open the repository root (the folder with `package.json`), not a subfolder —
the tasks and launch configs are workspace-relative.

1. VS Code will offer the recommended extensions; accept them.
2. `Ctrl+Shift+P` → **Run Task** → **First-time setup (1 → 2 → 3)**.
   Installs dependencies, starts Postgres and Redis in Docker, then migrates
   and seeds the database.
3. **Run Task** → **Dev: API + Web**, then open <http://localhost:3000/login>.

Sign in with `owner@demo-d2c.local` / `DevOnlyPass!2026` (development seed only).

## Debugging

- **Full stack (API + Web)** in the Run and Debug panel starts both with
  breakpoints attached.
- **Attach to API** attaches to an API already started by the dev task. The dev
  runner compiles with `tsc` and runs `dist/main.js` with source maps, so
  breakpoints land on the TypeScript, not the output.
- **Debug current Vitest file** runs whichever test file is open.

## Note on Tailwind IntelliSense

Tailwind v4 keeps its theme in CSS rather than a JS config, so `settings.json`
points the extension at `apps/web/src/app/globals.css` and teaches it the
`cn()` helper used throughout the codebase.
