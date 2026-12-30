import js from "@eslint/js";
import tseslint from "typescript-eslint";

export function createBaseConfig(ignores = []) {
  return tseslint.config(
    {
      ignores: ["dist/**", "build/**", ".next/**", "coverage/**", "src/generated/**", ...ignores],
    },
    js.configs.recommended,
    ...tseslint.configs.recommended,
    {
      // Plain .js/.mjs/.cjs files (build scripts, tool configs) run on Node.
      // typescript-eslint turns `no-undef` off for .ts files, but not for these,
      // so without declaring Node's globals every `process`/`console` reference
      // in a script is reported as an undefined variable.
      files: ["**/*.js", "**/*.mjs", "**/*.cjs"],
      languageOptions: {
        ecmaVersion: 2023,
        sourceType: "module",
        globals: {
          console: "readonly",
          process: "readonly",
          Buffer: "readonly",
          URL: "readonly",
          URLSearchParams: "readonly",
          TextEncoder: "readonly",
          TextDecoder: "readonly",
          fetch: "readonly",
          setTimeout: "readonly",
          clearTimeout: "readonly",
          setInterval: "readonly",
          clearInterval: "readonly",
          setImmediate: "readonly",
          queueMicrotask: "readonly",
          structuredClone: "readonly",
          __dirname: "readonly",
          __filename: "readonly",
          module: "writable",
          require: "readonly",
          exports: "writable",
          global: "readonly",
        },
      },
    },
    {
      rules: {
        "@typescript-eslint/no-unused-vars": [
          "error",
          { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }
        ],
        "@typescript-eslint/consistent-type-imports": [
          "warn",
          { prefer: "type-imports" }
        ]
      }
    }
  );
}
