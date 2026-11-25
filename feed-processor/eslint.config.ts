import eslint from "@eslint/js";
import vitest from "@vitest/eslint-plugin";
import tseslint from "typescript-eslint";

export default tseslint.config(
    eslint.configs.recommended,
    tseslint.configs.recommended,
    { ignores: ["dist/**", "node_modules/**"] },
    {
        files: ["**/*.ts"],
        rules: {
            "no-console": "error",
            "@typescript-eslint/no-explicit-any": "error",
        },
    },
    {
        files: ["src/**/__tests__/**/*.test.ts"],
        plugins: {
            vitest,
        },
        rules: {
            ...vitest.configs.recommended.rules,
        },
    },
);
