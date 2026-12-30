import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    // Allow `prisma generate` during CI/typecheck without requiring a live DB connection;
    // runtime connections strictly validate DATABASE_URL inside createPrismaClient().
    url:
      process.env.DATABASE_URL ??
      "postgresql://inventory_app:inventory_dev_password@localhost:5432/ai_inventory_intelligence?schema=public",
  },
});
