import { Injectable, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { createPrismaClient, type PrismaClient } from "@aii/database";

@Injectable()
export class PrismaService implements OnModuleInit, OnModuleDestroy {
  private client: PrismaClient | null = null;

  onModuleInit(): void {
    if (process.env.DATABASE_URL) {
      this.client = createPrismaClient(process.env.DATABASE_URL);
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client) {
      await this.client.$disconnect();
      this.client = null;
    }
  }

  getClient(): PrismaClient {
    if (!this.client) {
      this.client = createPrismaClient();
    }
    return this.client;
  }

  async ping(): Promise<void> {
    const client = this.getClient();
    await client.$queryRaw`SELECT 1`;
  }
}
