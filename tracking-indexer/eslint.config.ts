import eslint from "@eslint/js";
import vitest from "@vitest/eslint-plugin";
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
    { ignores: ["dist/**", "node_modules/**", "coverage/**", ".clinic/**"] },
    {
        files: ["**/*.ts"],
        extends: [eslint.configs.recommended, tseslint.configs.recommended],
        rules: {
            "no-console": "error",
            "@typescript-eslint/no-explicit-any": "error",
        },
    },
    {
        files: ["src/**/__tests__/**/*.test.ts"],
        plugins: { vitest },
        rules: {
            ...vitest.configs.recommended.rules,
        },
    },
);
