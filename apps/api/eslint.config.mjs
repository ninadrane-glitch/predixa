import { createBaseConfig } from "@aii/config/eslint/base.mjs";

export default [
  ...createBaseConfig(["vitest.config.ts", "vitest.integration.config.ts"]),
  {
    files: ["src/**/*.ts"],
    rules: {
      /**
       * `consistent-type-imports` is unsafe in this app and must stay off.
       *
       * NestJS resolves each handler's DTO from the `design:paramtypes`
       * metadata that `emitDecoratorMetadata` writes. Rewriting
       * `import { LoginDto }` to `import type { LoginDto }` erases the class
       * at runtime, so the emitted metadata degrades to `Object` and
       * `ValidationPipe` either skips the DTO or validates against the wrong
       * one — the endpoint keeps compiling and silently stops validating.
       * Autofixing this rule across the controllers broke request validation.
       *
       * typescript-eslint documents the same incompatibility:
       * https://typescript-eslint.io/rules/consistent-type-imports/
       */
      "@typescript-eslint/consistent-type-imports": "off",
    },
  },
];
