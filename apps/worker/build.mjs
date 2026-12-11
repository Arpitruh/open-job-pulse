// Bundle the worker for production.
//
// The shared workspace packages (@ojp/db, @ojp/ai, @ojp/queue,
// @ojp/embeddings) publish TypeScript source as their entry point. Plain
// `tsc` only compiled apps/worker/src, so `node dist/index.js` crashed on
// the first `require("@ojp/...")` of a .ts file. esbuild inlines those
// packages into dist/index.js and leaves every npm dependency external, so
// native modules (Prisma, ONNX Runtime, argon2) load from node_modules as usual.
import { build } from "esbuild";

const bundleWorkspacePackages = {
  name: "externalize-npm-deps",
  setup(b) {
    // Any bare import that is not one of our workspace packages stays external.
    b.onResolve({ filter: /^[^./]/ }, (args) => {
      if (args.path.startsWith("@ojp/")) return undefined;
      return { path: args.path, external: true };
    });
  },
};

await build({
  entryPoints: ["src/index.ts"],
  outfile: "dist/index.js",
  bundle: true,
  platform: "node",
  target: "node20",
  format: "cjs",
  sourcemap: true,
  logLevel: "info",
  plugins: [bundleWorkspacePackages],
});
