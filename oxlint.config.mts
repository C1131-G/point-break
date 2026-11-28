import { defineConfig } from "oxlint";
import core from "ultracite/oxlint/core";
import react from "ultracite/oxlint/react";
import tanstack from "ultracite/oxlint/tanstack";

export default defineConfig({
  env: core.env,
  extends: [core, react, tanstack],
  ignorePatterns: core.ignorePatterns,
  rules: {
    "eslint/no-void": "off",
    "eslint/require-await": "off",
    "react/invariant": "off",
    "react/todo": "off",
  },
  overrides: [
    {
      files: ["desktop/**/*.{cjs,mjs,js}"],
      rules: {
        "eslint/no-await-in-loop": "off",
        "eslint/no-promise-executor-return": "off",
        "promise/always-return": "off",
        "promise/avoid-new": "off",
        "promise/prefer-await-to-callbacks": "off",
        "unicorn/prefer-module": "off",
      },
    },
    {
      files: ["apps/web/src/lib/preferences.tsx"],
      rules: {
        "react/jsx-no-constructed-context-values": "off",
        "react/set-state-in-effect": "off",
      },
    },
    {
      files: ["apps/web/src/components/video-review.tsx"],
      rules: { "jsx-a11y/media-has-caption": "off" },
    },
  ],
});
