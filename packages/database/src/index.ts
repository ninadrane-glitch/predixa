import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "./generated/prisma/client.js";

export { Prisma, PrismaClient };

/**
 * Instantiates a PostgreSQL-backed PrismaClient using @prisma/adapter-pg.
 */
export function createPrismaClient(connectionString?: string): PrismaClient {
  const url = connectionString ?? process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL environment variable is required to create PrismaClient.");
  }

  const adapter = new PrismaPg({ connectionString: url });
  return new PrismaClient({
    adapter,
    // Prisma's default of 5s is shorter than one engine run over a few thousand
    // positions, which writes every row inside a single transaction.
    transactionOptions: { maxWait: 15_000, timeout: 120_000 },
  });
}
