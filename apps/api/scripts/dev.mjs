/**
 * Development runner for the NestJS API.
 *
 * Why this exists instead of `tsx watch src/main.ts`:
 * NestJS resolves DTO types for `ValidationPipe` from the `design:paramtypes`
 * metadata emitted by `emitDecoratorMetadata`. tsx (and esbuild) cannot emit
 * that metadata, so under tsx every controller handler starts with
 * "has no decorator metadata" and `ValidationPipe` silently passes request
 * bodies through UNVALIDATED. That made dev behaviour diverge from the
 * tsc-compiled production build and defeated the project's server-side
 * validation rule.
 *
 * This runner compiles with tsc (which does emit the metadata) in watch mode
 * and restarts `node` on each successful emit. It is dependency-free and works
 * the same on Windows PowerShell, macOS and Linux.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const apiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const entry = path.join(apiRoot, "dist", "main.js");

/**
 * Resolve a tool's JavaScript entry point rather than its `.bin` shim.
 *
 * The shim on Windows is a `.cmd`, which `spawn` can only run through a shell —
 * and `shell: true` both re-splits paths at spaces (this project lives under
 * "D:\Dont Delete Users\...") and triggers Node's DEP0190 warning, since the
 * shell receives an unescaped, concatenated command line. Running the tool's
 * own JS file with the current `node` binary needs no shell, so neither problem
 * can arise, and it behaves identically on Windows, macOS and Linux.
 */
const requireFromApi = createRequire(path.join(apiRoot, "package.json"));
function toolEntry(specifier) {
  return requireFromApi.resolve(specifier);
}

const children = new Set();

function run(command, args, options = {}) {
  const child = spawn(command, args, {
    cwd: apiRoot,
    stdio: "inherit",
    ...options,
  });
  children.add(child);
  child.on("exit", () => children.delete(child));
  return child;
}

/** Run a Node-based CLI (tsc, etc.) with this process's own node binary. */
function runNodeTool(specifier, args) {
  return run(process.execPath, [toolEntry(specifier), ...args]);
}

function shutdown(code = 0) {
  for (const child of children) {
    child.kill("SIGTERM");
  }
  process.exit(code);
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => shutdown(0));
}

// 1. One blocking build, so `node --watch` has an entry point to start from.
console.log("[dev] Building API with tsc (emitDecoratorMetadata enabled)...");
const firstBuild = runNodeTool("typescript/bin/tsc", [
  "-p",
  "tsconfig.build.json",
]);
const [firstBuildCode] = await once(firstBuild, "exit");

if (firstBuildCode !== 0) {
  console.error(`[dev] Initial build failed (exit ${String(firstBuildCode)}).`);
  shutdown(firstBuildCode ?? 1);
}

// 2. Recompile on change. --preserveWatchOutput keeps earlier errors on screen.
runNodeTool("typescript/bin/tsc", [
  "-p",
  "tsconfig.build.json",
  "--watch",
  "--preserveWatchOutput",
]);

// 3. Restart the server whenever the compiled output changes.
console.log("[dev] Starting API with restart-on-rebuild...");
const server = run(process.execPath, [
  "--watch",
  "--watch-path",
  path.join(apiRoot, "dist"),
  "--enable-source-maps",
  entry,
]);

server.on("exit", (code) => {
  console.error(`[dev] API process exited (code ${String(code)}).`);
  shutdown(code ?? 1);
});
