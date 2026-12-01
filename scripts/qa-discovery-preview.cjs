// Normal builds remain side-effect free. Only the explicitly opted-in, named
// QA preview can execute this bounded integration test.
if (process.env.OJP_QA_DISCOVERY_SMOKE !== "1") process.exit(0);
if (process.env.VERCEL_ENV !== "preview" || process.env.VERCEL_GIT_COMMIT_REF !== "phase3/worker-operations") {
  console.error("[QA Discovery] Test flag is not permitted outside the Phase 3 preview");
  process.exit(1);
}
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const root = path.resolve(__dirname, "..");
const result = spawnSync(process.execPath, [
  path.join(root,"node_modules/ts-node/dist/bin.js"), "--transpile-only",
  "--project", path.join(root,"apps/worker/tsconfig.json"),
  path.join(root,"apps/worker/src/smoke-qa.ts")
], { cwd: root, env: process.env, stdio: "inherit", timeout: 180_000, killSignal: "SIGKILL" });
// An unavailable real source or model shouldn't prevent previewing the UI.
// A smoke result is reported separately from the web application's build result.
if (result.status !== 0) console.warn("[QA Discovery] Smoke did not pass; see logs. Preview build continues.", result.status ?? result.signal ?? "Unknown");
