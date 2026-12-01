// One-time smoke and checked migration for the existing isolated QA branch.
if (process.env.OJP_QA_PERFORMANCE_SMOKE !== "1") process.exit(0);
if (process.env.VERCEL_ENV !== "preview" || process.env.VERCEL_GIT_COMMIT_REF !== "phase3/worker-operations") {
  console.error("[QA Performance] Not permitted outside the isolated cumulative preview");
  process.exit(1);
}
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const root = path.resolve(__dirname, "..");
const result = spawnSync(process.execPath, [
  path.join(root, "node_modules/ts-node/dist/bin.js"), "--transpile-only",
  "--project", path.join(root, "apps/worker/tsconfig.json"),
  path.join(root, "scripts/qa-performance-smoke.ts"),
], { cwd: root, env: process.env, stdio: "inherit", timeout: 150000, killSignal: "SIGKILL" });
if (result.status !== 0) { console.error("[QA Performance] Smoke failed; preview halted", result.status ?? result.signal ?? "Unknown"); process.exit(1); }
