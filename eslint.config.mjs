// ESLint 9 flat config for the whole monorepo. `next lint` was removed in
// Next.js 16, so lint runs as plain `eslint .` from the repo root.
//
// Errors are reserved for likely bugs. Style-level findings that the existing
// code has many of (explicit `any`, unused variables) are warnings for now, so
// CI can enforce zero errors today and the warnings can be paid down over time.
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import nextVitals from "eslint-config-next/core-web-vitals";
import prettier from "eslint-config-prettier";
import globals from "globals";

const WEB = "apps/web/**/*.{js,jsx,ts,tsx,mjs,mts}";

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/.next/**",
      "**/dist/**",
      "**/coverage/**",
      "**/.turbo/**",
      "**/.model_cache/**",
      "**/next-env.d.ts",
      "packages/db/prisma/migrations/**",
    ],
  },

  js.configs.recommended,
  ...tseslint.configs.recommended,

  // Node code: worker, shared packages, scripts and config files.
  {
    files: ["**/*.{js,mjs,cjs,ts,mts,cts}"],
    languageOptions: { globals: { ...globals.node } },
  },

  // Next.js rules (React, hooks, a11y, next plugin) for the web app only.
  // Its blocks match every JS/TS file by default, so pin them to apps/web
  // (global-ignore blocks are left as they are).
  ...nextVitals.map((config) =>
    Object.keys(config).length === 1 && config.ignores ? config : { ...config, files: [WEB] }
  ),
  {
    files: [WEB],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    settings: { next: { rootDir: "apps/web" } },
    rules: {
      // App Router only: there is no pages/ directory for this rule to check.
      "@next/next/no-html-link-for-pages": "off",
      // React-compiler rules. `purity` flags Date.now() in async Server
      // Components, which render once per request; `set-state-in-effect`
      // flags existing reset-on-prop-change effects. Warnings until reviewed.
      "react-hooks/purity": "warn",
      "react-hooks/set-state-in-effect": "warn",
    },
  },

  // Plain CommonJS scripts.
  {
    files: ["**/*.cjs", "scripts/**/*.js"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },

  // Project-wide rule levels.
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none", ignoreRestSiblings: true },
      ],
    },
  },

  // Formatting is Prettier's job.
  prettier,
);
