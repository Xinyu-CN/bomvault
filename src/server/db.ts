import { Prisma, PrismaClient } from '@prisma/client';

export type Db = PrismaClient;
export type Tx = Prisma.TransactionClient;

const globalForPrisma = globalThis as unknown as { benchstockPrisma?: PrismaClient };

/** Returns the shared PrismaClient. DATABASE_URL is read when the client is first created. */
export function getDb(): PrismaClient {
  if (!globalForPrisma.benchstockPrisma) {
    globalForPrisma.benchstockPrisma = new PrismaClient();
  }
  return globalForPrisma.benchstockPrisma;
}

/** Disconnects and drops the shared client so a new DATABASE_URL can take effect. */
export async function resetDbClient(): Promise<void> {
  const client = globalForPrisma.benchstockPrisma;
  globalForPrisma.benchstockPrisma = undefined;
  if (client) {
    await client.$disconnect();
  }
}
