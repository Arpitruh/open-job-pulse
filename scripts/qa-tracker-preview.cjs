if (process.env.OJP_QA_TRACKER_SMOKE !== "1") process.exit(0);
if (process.env.VERCEL_ENV !== "preview" || process.env.VERCEL_GIT_COMMIT_REF !== "phase3/worker-operations") {
  console.error("[QA Tracker] Test is not permitted outside the isolated cumulative QA preview");
  process.exit(1);
}
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const root = path.resolve(__dirname, "..");
const result = spawnSync(process.execPath, [
  path.join(root, "node_modules/ts-node/dist/bin.js"), "--transpile-only",
  "--project", path.join(root, "apps/worker/tsconfig.json"),
  path.join(root, "scripts/qa-tracker-smoke.ts"),
], { cwd: root, env: process.env, stdio: "inherit", timeout: 60000, killSignal: "SIGKILL" });
if (result.status !== 0) {
  console.error("[QA Tracker] Smoke did not pass; preview build halted.", result.status ?? result.signal ?? "Unknown");
  process.exit(1);
}
