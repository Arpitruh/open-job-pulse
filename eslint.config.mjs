// ESLint 9 flat config for the whole monorepo. `next lint` was removed in
// Next.js 16, so lint runs as plain `eslint .` from the repo root.
//
// The codebase lints clean, so findings are errors and CI keeps it that way.
// Prefer fixing over disabling; where a disable is genuinely needed, say why.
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
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none", ignoreRestSiblings: true },
      ],
    },
  },

  // Formatting is Prettier's job.
  prettier,
);
